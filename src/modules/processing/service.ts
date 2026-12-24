import 'server-only';
import { and, count, eq, gte } from 'drizzle-orm';
import { z } from 'zod';
import { compactV2ImportSchema } from '@/modules/imports/compact-v2-adapter';
import type { AppDatabase } from '@/server/db';
import {
  processingJobs,
  type AnswerInputMode,
  type OmrCropReferenceJson,
  type ProcessingJobRecord,
  type ProcessingStorageKeysJson,
} from '@/server/db/schema';
import {
  buildJobStorageKey,
  getStorageProvider,
  type StorageProvider,
  validateUploadMetadata,
} from '@/server/storage';
import { parseAnswersText } from './answer-text-parser';
import {
  getClassifierBatchSize,
  getTaxonomyClassifier,
  type TaxonomyClassifier,
} from './classifier';
import { runBatchedClassification } from './classifier/batch-runner';
import {
  buildCanonicalV2ExportPayload,
  findReusableExamBySha256,
  sha256Hex,
} from './qb-persistence';
import { createExtractorWorkerClient, type ExtractorWorkerClient } from './worker-client';

const JOB_QUOTA_MAX_PER_HOUR = 15;

export const createProcessingJobSchema = z.object({
  answerInputMode: z.enum(['OMR', 'TEXT', 'MANUAL']).default('MANUAL'),
  examFile: z.object({
    fileName: z.string().trim().min(1),
    mimeType: z.string().trim().min(1),
    sizeBytes: z.number().int().positive().optional(),
  }),
  answerKeyFile: z
    .object({
      fileName: z.string().trim().min(1),
      mimeType: z.string().trim().min(1),
      sizeBytes: z.number().int().positive().optional(),
    })
    .optional(),
  answerSheetFile: z
    .object({
      fileName: z.string().trim().min(1),
      mimeType: z.string().trim().min(1),
      sizeBytes: z.number().int().positive().optional(),
    })
    .optional(),
  rawAnswersText: z.string().max(10_000).optional(),
});

export type CreateProcessingJobInput = z.infer<typeof createProcessingJobSchema>;

export class ProcessingJobService {
  private readonly storage: StorageProvider;
  private readonly worker: ExtractorWorkerClient;
  private readonly classifier?: TaxonomyClassifier;

  constructor(
    private readonly db: AppDatabase,
    deps?: {
      storage?: StorageProvider;
      worker?: ExtractorWorkerClient;
      classifier?: TaxonomyClassifier;
    },
  ) {
    this.storage = deps?.storage ?? getStorageProvider();
    this.worker = deps?.worker ?? createExtractorWorkerClient();
    this.classifier = deps?.classifier;
  }

  /**
   * Verifica quota persistente no banco (evita depender apenas de Map em memoria).
   */
  async assertJobCreationQuota(userId: string): Promise<void> {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const rows = await this.db
      .select({ total: count() })
      .from(processingJobs)
      .where(
        and(eq(processingJobs.userId, userId), gte(processingJobs.createdAt, oneHourAgo)),
      );
    const current = Number(rows[0]?.total ?? 0);
    if (current >= JOB_QUOTA_MAX_PER_HOUR) {
      throw new Error(
        `Limite de ${JOB_QUOTA_MAX_PER_HOUR} processamentos por hora atingido. Aguarde antes de enviar outra prova.`,
      );
    }
  }

  async createJob(userId: string, rawInput: CreateProcessingJobInput) {
    const input = createProcessingJobSchema.parse(rawInput);
    await this.assertJobCreationQuota(userId);

    validateUploadMetadata({ slot: 'exam', ...input.examFile });
    if (input.answerKeyFile) {
      validateUploadMetadata({ slot: 'key', ...input.answerKeyFile });
    }
    if (input.answerSheetFile) {
      validateUploadMetadata({ slot: 'omr', ...input.answerSheetFile });
    }

    const [created] = await this.db
      .insert(processingJobs)
      .values({
        userId,
        status: 'UPLOADED',
        answerInputMode: input.answerInputMode,
        progressJson: { stage: 'UPLOADED', completedSteps: [] },
      })
      .returning();

    const jobId = created!.id;
    const storageKeys: ProcessingStorageKeysJson = {
      examFileName: input.examFile.fileName,
      examMimeType: input.examFile.mimeType,
      examPdfKey: buildJobStorageKey(jobId, 'exam', input.examFile.fileName),
      rawAnswersText: input.rawAnswersText ?? null,
    };

    const uploadUrls: Record<string, unknown> = {
      exam: await this.storage.createPresignedUploadUrl({
        key: storageKeys.examPdfKey!,
        contentType: input.examFile.mimeType,
      }),
    };

    if (input.answerKeyFile) {
      storageKeys.answerKeyFileName = input.answerKeyFile.fileName;
      storageKeys.answerKeyMimeType = input.answerKeyFile.mimeType;
      storageKeys.answerKeyPdfKey = buildJobStorageKey(jobId, 'key', input.answerKeyFile.fileName);
      uploadUrls.answerKey = await this.storage.createPresignedUploadUrl({
        key: storageKeys.answerKeyPdfKey,
        contentType: input.answerKeyFile.mimeType,
      });
    }

    if (input.answerSheetFile) {
      storageKeys.answerSheetFileName = input.answerSheetFile.fileName;
      storageKeys.answerSheetMimeType = input.answerSheetFile.mimeType;
      storageKeys.answerSheetKey = buildJobStorageKey(jobId, 'omr', input.answerSheetFile.fileName);
      uploadUrls.answerSheet = await this.storage.createPresignedUploadUrl({
        key: storageKeys.answerSheetKey,
        contentType: input.answerSheetFile.mimeType,
      });
    }

    const [updated] = await this.db
      .update(processingJobs)
      .set({ storageKeysJson: storageKeys, updatedAt: new Date() })
      .where(eq(processingJobs.id, jobId))
      .returning();

    return {
      job: updated!,
      storageProvider: this.storage.providerName,
      uploadUrls,
    };
  }

  async getJobForUser(userId: string, jobId: string): Promise<ProcessingJobRecord | null> {
    const rows = await this.db
      .select()
      .from(processingJobs)
      .where(and(eq(processingJobs.id, jobId), eq(processingJobs.userId, userId)))
      .limit(1);
    return rows[0] ?? null;
  }

  async startJob(userId: string, jobId: string): Promise<ProcessingJobRecord> {
    const job = await this.getJobForUser(userId, jobId);
    if (!job) {
      throw new Error('Job de processamento não encontrado.');
    }

    const keys = job.storageKeysJson ?? {};
    const warnings: string[] = [...(job.warningsJson ?? [])];
    const completedSteps: string[] = [];

    if (!keys.examPdfKey) {
      throw new Error('Arquivo do caderno de prova não informado.');
    }

    const examBytes = await this.storage.getObject(keys.examPdfKey);
    const examSha256 = sha256Hex(examBytes);

    let keyBytes: Buffer | null = null;
    let keySha256: string | null = null;
    if (keys.answerKeyPdfKey && (await this.storage.exists(keys.answerKeyPdfKey))) {
      keyBytes = await this.storage.getObject(keys.answerKeyPdfKey);
      keySha256 = sha256Hex(keyBytes);
    }

    // 1. Tenta reaproveitar prova/gabarito ja existentes em qb_* via SHA-256
    const reused = await findReusableExamBySha256(this.db, examSha256);
    let reusedExamSource = false;
    let extractedQuestions: Array<{
      n: number;
      statement: string;
      pages: number[];
      materialRefs: string[];
      officialStatus: string;
      officialValue: string | null;
    }> = [];
    let extractedMaterials: Array<{
      id: string;
      type: string;
      content: string;
      document_ref: string;
      pages: number[];
    }> = [];

    if (reused) {
      reusedExamSource = true;
      extractedQuestions = reused.questions;
      extractedMaterials = reused.materials;
      completedSteps.push('REUSED_EXAM_SOURCE');
    } else {
      await this.db
        .update(processingJobs)
        .set({
          status: 'EXTRACTING_PDF',
          examFileSha256: examSha256,
          keyFileSha256: keySha256,
          progressJson: { stage: 'EXTRACTING_PDF', completedSteps },
          updatedAt: new Date(),
        })
        .where(eq(processingJobs.id, jobId));

      const examRes = await this.worker.extractExam(examBytes, keys.examFileName ?? 'exam.pdf');
      extractedMaterials = examRes.materials;
      completedSteps.push('EXTRACTING_PDF');
      warnings.push(...examRes.warnings);

      const keyMap = new Map<number, { status: string; value: string | null }>();
      if (keyBytes) {
        await this.db
          .update(processingJobs)
          .set({
            status: 'EXTRACTING_KEY',
            progressJson: { stage: 'EXTRACTING_KEY', completedSteps },
            updatedAt: new Date(),
          })
          .where(eq(processingJobs.id, jobId));

        const keyRes = await this.worker.extractKey(
          keyBytes,
          keys.answerKeyFileName ?? 'key.pdf',
        );
        for (const item of keyRes.items) {
          keyMap.set(item.n, { status: item.status, value: item.value });
        }
        completedSteps.push('EXTRACTING_KEY');
        warnings.push(...keyRes.warnings);
      }

      extractedQuestions = examRes.questions.map((q) => {
        const k = keyMap.get(q.n);
        return {
          n: q.n,
          statement: q.s,
          pages: q.p,
          materialRefs: q.m,
          officialStatus: k?.status ?? 'UNKNOWN',
          officialValue: k?.value ?? null,
        };
      });
    }

    // 2. Processa a tentativa conforme answer_input_mode (OMR | TEXT | MANUAL)
    const attemptsByNumber = new Map<number, { status: string; value: string | null }>();
    const omrCrops: OmrCropReferenceJson[] = [];
    let effectiveMode: AnswerInputMode = job.answerInputMode as AnswerInputMode;

    if (effectiveMode === 'OMR' && keys.answerSheetKey) {
      await this.db
        .update(processingJobs)
        .set({
          status: 'READING_OMR',
          progressJson: { stage: 'READING_OMR', completedSteps },
          updatedAt: new Date(),
        })
        .where(eq(processingJobs.id, jobId));

      const sheetBytes = await this.storage.getObject(keys.answerSheetKey);
      const omrRes = await this.worker.extractOmr(
        sheetBytes,
        keys.answerSheetFileName ?? 'sheet.jpg',
        keys.answerSheetMimeType ?? 'image/jpeg',
      );

      if (omrRes.omr_failed) {
        // Fallback gracioso: preserva prova e gabarito extraidos
        warnings.push(
          omrRes.reason ||
            'Não foi possível ler a folha automaticamente. Informe suas respostas via texto ou grade manual.',
        );
        effectiveMode = 'MANUAL';
      } else {
        for (const item of omrRes.items) {
          attemptsByNumber.set(item.n, { status: item.status, value: item.value });
        }
        omrCrops.push(...omrRes.crops);
        completedSteps.push('READING_OMR');
      }
    } else if (effectiveMode === 'TEXT' && keys.rawAnswersText) {
      const parsed = parseAnswersText(keys.rawAnswersText, extractedQuestions.length);
      for (const item of parsed.items) {
        attemptsByNumber.set(item.n, { status: item.status, value: item.value });
      }
      warnings.push(...parsed.errors);
      completedSteps.push('TEXT_ANSWERS_PARSED');
    }

    // 3. Monta e valida rascunho canonico v2.0 (sem chamar IA na Fase 1)
    const draftPayload = buildCanonicalV2ExportPayload({
      exam: {
        title: keys.examFileName?.replace(/\.pdf$/i, '') ?? 'Prova processada',
        institution: null,
        contest: null,
        board: 'CESPE / CEBRASPE',
        year: null,
        exam_date: null,
        positions: [],
        evaluation_mode: 'TRUE_FALSE',
        scoring: {
          correct: 1,
          wrong: -1,
          blank: 0,
          void_policy: 'AWARD_TO_ALL',
          allow_negative: true,
        },
      },
      examFileName: keys.examFileName ?? null,
      answerKeyFileName: keys.answerKeyFileName ?? null,
      answerSheetFileName: keys.answerSheetFileName ?? null,
      materials: extractedMaterials,
      questions: extractedQuestions,
      attemptsByNumber,
    });

    compactV2ImportSchema.parse(draftPayload);

    // 4. Classificacao taxonomica em lotes (somente quando NAO houve reaproveitamento por SHA-256)
    let finalStatus: 'READY_FOR_REVIEW' | 'CLASSIFYING' = 'READY_FOR_REVIEW';
    let finalMessage = reusedExamSource
      ? 'Prova reaproveitada automaticamente da base (extração e IA ignoradas).'
      : 'Extração concluída e rascunho v2.0 pronto para revisão.';
    let finalDraft = draftPayload;

    if (!reusedExamSource && this.classifier) {
      completedSteps.push('CLASSIFYING');
      const clsOutcome = await runBatchedClassification(
        this.db,
        jobId,
        draftPayload,
        this.classifier,
        { batchSize: getClassifierBatchSize() },
      );
      finalDraft = clsOutcome.draft;
      finalStatus = clsOutcome.completed ? 'READY_FOR_REVIEW' : 'CLASSIFYING';
      finalMessage = clsOutcome.completed
        ? `Classificação concluída (${clsOutcome.classifiedCount}/${draftPayload.questions.length}).`
        : `Classificação pausada (${clsOutcome.batchesDoneTotal}/${clsOutcome.batchesTotal}).`;
      if (clsOutcome.pausedReason) {
        warnings.push(clsOutcome.pausedReason);
      }
    }

    if (finalStatus === 'READY_FOR_REVIEW') {
      completedSteps.push('READY_FOR_REVIEW');
    }

    const [finalJob] = await this.db
      .update(processingJobs)
      .set({
        status: finalStatus,
        answerInputMode: effectiveMode,
        examFileSha256: examSha256,
        keyFileSha256: keySha256,
        reusedExamSource,
        progressJson: {
          stage: finalStatus,
          completedSteps,
          message: finalMessage,
        },
        draftPayloadJson: finalDraft as unknown as Record<string, unknown>,
        omrCropsJson: omrCrops,
        warningsJson: warnings,
        updatedAt: new Date(),
      })
      .where(eq(processingJobs.id, jobId))
      .returning();

    return finalJob!;
  }

  /**
   * Retoma a classificacao taxonomica a partir do primeiro lote ainda pendente.
   */
  async resumeClassification(
    userId: string,
    jobId: string,
    options?: { batchSize?: number; maxRetriesPerBatch?: number; baseDelayMs?: number },
  ) {
    const job = await this.getJobForUser(userId, jobId);
    if (!job) {
      throw new Error('Job de processamento não encontrado.');
    }

    if (job.reusedExamSource) {
      return {
        job,
        outcome: null,
        skippedBecauseReused: true,
      };
    }

    if (!job.draftPayloadJson) {
      throw new Error('Este job ainda não possui rascunho extraído para classificar.');
    }

    const parsedDraft = compactV2ImportSchema.parse(job.draftPayloadJson);
    const activeClassifier = this.classifier ?? getTaxonomyClassifier();

    const outcome = await runBatchedClassification(
      this.db,
      jobId,
      parsedDraft,
      activeClassifier,
      {
        batchSize: options?.batchSize ?? getClassifierBatchSize(),
        maxRetriesPerBatch: options?.maxRetriesPerBatch,
        baseDelayMs: options?.baseDelayMs,
      },
    );

    const updatedJob = await this.getJobForUser(userId, jobId);
    return {
      job: updatedJob!,
      outcome,
      skippedBecauseReused: false,
    };
  }
}
