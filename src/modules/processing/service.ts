import 'server-only';
import { and, count, eq, gte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { measureServerOp } from '@/lib/perf/measure';
import { AssessmentService } from '@/modules/assessment/service';
import {
  compactV2ImportSchema,
  type CompactV2ImportPayload,
} from '@/modules/imports/compact-v2-adapter';
import type { CategoryResolutionItem } from '@/modules/imports/contract';
import { ImportError } from '@/modules/imports/errors';
import { ImportService } from '@/modules/imports/service';
import type { AppDatabase } from '@/server/db';
import {
  processingJobs,
  taxonomySuggestions,
  type AnswerInputMode,
  type OmrCropReferenceJson,
  type ProcessingJobRecord,
  type ProcessingStorageKeysJson,
  type StepKey,
  type StepProgressJson,
} from '@/server/db/schema';
import { loadCanonicalTaxonomyCatalog } from '@/server/db/seeds/canonical-taxonomy';
import { runAfterResponse } from '@/server/runtime/after';
import { UsageTelemetryService } from '@/modules/usage/service';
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
import { recomputeDraftValidation } from './draft-utils';
import {
  type AnswersRecoveryProvider,
  createGeminiAnswersRecoveryProvider,
} from './answers-recovery';
import {
  createGeminiGapRecoveryProvider,
  type GapRecoveryProvider,
  groupGapWindowsIntoBatches,
} from './gap-recovery';
import {
  createGeminiKeyRecoveryProvider,
  type KeyRecoveryProvider,
} from './key-recovery';
import {
  buildCanonicalV2ExportPayload,
  findReusableExamBySha256,
  persistExamSourceToQb,
  sha256Hex,
} from './qb-persistence';
import {
  type BoardHint,
  createExtractorWorkerClient,
  type ExtractionDiagnosticsDto,
  type ExtractorWorkerClient,
  type WorkerExamResponse,
  WorkerExtractionError,
} from './worker-client';

const JOB_QUOTA_MAX_PER_HOUR = 15;

export const createProcessingJobSchema = z.object({
  answerInputMode: z.enum(['OMR', 'TEXT', 'MANUAL']).default('MANUAL'),
  answerKeyVersionType: z.enum(['FINAL', 'PROVISIONAL']).default('FINAL'),
  boardHint: z.enum(['AUTO', 'CEBRASPE', 'FGV', 'FCC', 'VUNESP']).default('AUTO'),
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

export interface CommitBlockingErrorItem {
  questionNumber: number | null;
  field: string;
  code: string;
  message: string;
}

export class CommitBlockedError extends Error {
  readonly blockingErrors: CommitBlockingErrorItem[];

  constructor(message: string, blockingErrors: CommitBlockingErrorItem[]) {
    super(message);
    this.name = 'CommitBlockedError';
    this.blockingErrors = blockingErrors;
  }
}

export const draftPatchSchema = z.object({
  exam: z
    .object({
      title: z.string().trim().nullable().optional(),
      institution: z.string().trim().nullable().optional(),
      contest: z.string().trim().nullable().optional(),
      board: z.string().trim().nullable().optional(),
      year: z.number().int().min(1980).max(2100).nullable().optional(),
      exam_date: z.string().trim().nullable().optional(),
      positions: z.array(z.string().trim()).nullable().optional(),
      scoring: z
        .object({
          correct: z.number().nonnegative().optional(),
          wrong: z.number().optional(),
          blank: z.number().optional(),
          void_policy: z.string().trim().optional(),
          allow_negative: z.boolean().optional(),
          weight_rules: z
            .array(
              z.object({
                from: z.number().int().positive(),
                to: z.number().int().positive(),
                weight: z.number().positive(),
                label: z.string().trim().optional(),
              }),
            )
            .optional(),
        })
        .optional(),
    })
    .optional(),
  bookletCode: z.string().trim().min(1).nullable().optional(),
  answerKeyVersionType: z.enum(['FINAL', 'PROVISIONAL']).optional(),
  questions: z
    .array(
      z.object({
        n: z.number().int().positive(),
        s: z.string().min(1).optional(),
        a: z.array(z.tuple([z.string(), z.string().nullable()])).nullable().optional(),
        w: z.number().positive().nullable().optional(),
        u: z
          .object({
            status: z.string().trim().min(1),
            value: z.unknown().nullable().optional(),
          })
          .optional(),
        g: z
          .object({
            status: z.string().trim().min(1),
            value: z.unknown().nullable().optional(),
          })
          .optional(),
        c: z.array(z.string()).optional(),
      }),
    )
    .optional(),
  newTaxonomies: z
    .array(
      z.object({
        id: z.string().trim().min(1),
        subject: z.string().trim().min(1),
        path: z.array(z.string().trim().min(1)).default([]),
        confidence: z.enum(['HIGH', 'MEDIUM', 'LOW']).default('HIGH'),
      }),
    )
    .optional(),
  resolveSuggestions: z
    .array(
      z.object({
        id: z.string().uuid(),
        status: z.enum(['APPROVED', 'MERGED', 'REJECTED']),
      }),
    )
    .optional(),
});

export const updateAnswersSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('TEXT'),
    rawText: z.string().max(20_000),
  }),
  z.object({
    mode: z.literal('MANUAL'),
    answers: z
      .array(
        z.object({
          n: z.number().int().positive(),
          status: z.enum(['ANSWERED', 'BLANK', 'NOT_PROVIDED']),
          value: z.string().nullable().optional(),
        }),
      )
      .min(1)
      .max(300),
  }),
]);

export type CreateProcessingJobInput = z.input<typeof createProcessingJobSchema>;
export type DraftPatchInput = z.infer<typeof draftPatchSchema>;
export type UpdateAnswersInput = z.infer<typeof updateAnswersSchema>;

export class ProcessingJobService {
  private readonly storage: StorageProvider;
  private readonly worker: ExtractorWorkerClient;
  private readonly classifier?: TaxonomyClassifier;
  private readonly gapRecoveryProvider: GapRecoveryProvider | null;
  private readonly keyRecoveryProvider: KeyRecoveryProvider | null;
  private readonly answersRecoveryProvider: AnswersRecoveryProvider | null;
  private readonly usage: UsageTelemetryService;

  constructor(
    private readonly db: AppDatabase,
    deps?: {
      storage?: StorageProvider;
      worker?: ExtractorWorkerClient;
      classifier?: TaxonomyClassifier;
      gapRecoveryProvider?: GapRecoveryProvider | null;
      keyRecoveryProvider?: KeyRecoveryProvider | null;
      answersRecoveryProvider?: AnswersRecoveryProvider | null;
    },
  ) {
    this.storage = deps?.storage ?? getStorageProvider();
    this.worker = deps?.worker ?? createExtractorWorkerClient();
    this.classifier = deps?.classifier;
    this.gapRecoveryProvider =
      deps && 'gapRecoveryProvider' in deps
        ? (deps.gapRecoveryProvider ?? null)
        : createGeminiGapRecoveryProvider();
    this.keyRecoveryProvider =
      deps && 'keyRecoveryProvider' in deps
        ? (deps.keyRecoveryProvider ?? null)
        : createGeminiKeyRecoveryProvider();
    this.answersRecoveryProvider =
      deps && 'answersRecoveryProvider' in deps
        ? (deps.answersRecoveryProvider ?? null)
        : createGeminiAnswersRecoveryProvider();
    this.usage = new UsageTelemetryService(db);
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
      answerKeyVersionType: input.answerKeyVersionType,
      boardHint: input.boardHint,
      evaluationMode:
        input.boardHint === 'FGV' || input.boardHint === 'FCC' || input.boardHint === 'VUNESP'
          ? 'SINGLE_CHOICE'
          : input.boardHint === 'CEBRASPE'
            ? 'TRUE_FALSE'
            : null,
    };

    const uploadUrls: Record<string, unknown> = {
      exam: await this.storage.createPresignedUploadUrl({
        key: storageKeys.examPdfKey!,
        contentType: input.examFile.mimeType,
      }),
    };
    await this.usage.recordEvent({
      provider: 'R2',
      operation: 'PUT_OBJECT',
      bytesDelta: input.examFile.sizeBytes ?? null,
      metadata: { jobId, slot: 'exam', storageProvider: this.storage.providerName },
    });

    if (input.answerKeyFile) {
      storageKeys.answerKeyFileName = input.answerKeyFile.fileName;
      storageKeys.answerKeyMimeType = input.answerKeyFile.mimeType;
      storageKeys.answerKeyPdfKey = buildJobStorageKey(jobId, 'key', input.answerKeyFile.fileName);
      uploadUrls.answerKey = await this.storage.createPresignedUploadUrl({
        key: storageKeys.answerKeyPdfKey,
        contentType: input.answerKeyFile.mimeType,
      });
      await this.usage.recordEvent({
        provider: 'R2',
        operation: 'PUT_OBJECT',
        bytesDelta: input.answerKeyFile.sizeBytes ?? null,
        metadata: { jobId, slot: 'key', storageProvider: this.storage.providerName },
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
      await this.usage.recordEvent({
        provider: 'R2',
        operation: 'PUT_OBJECT',
        bytesDelta: input.answerSheetFile.sizeBytes ?? null,
        metadata: { jobId, slot: 'omr', storageProvider: this.storage.providerName },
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

  /**
   * Projecao leve para polling de status: omite draftPayloadJson e omrCropsJson (JSONB pesados),
   * mas sinaliza hasDraft para liberar a Grade Manual paralela assim que a extracao concluir.
   */
  async getJobStatusForUser(
    userId: string,
    jobId: string,
  ): Promise<(ProcessingJobRecord & { hasDraft: boolean }) | null> {
    const rows = await this.db
      .select({
        id: processingJobs.id,
        userId: processingJobs.userId,
        examId: processingJobs.examId,
        status: processingJobs.status,
        answerInputMode: processingJobs.answerInputMode,
        examFileSha256: processingJobs.examFileSha256,
        keyFileSha256: processingJobs.keyFileSha256,
        reusedExamSource: processingJobs.reusedExamSource,
        storageKeysJson: processingJobs.storageKeysJson,
        progressJson: processingJobs.progressJson,
        warningsJson: processingJobs.warningsJson,
        errorLog: processingJobs.errorLog,
        retryCount: processingJobs.retryCount,
        createdAt: processingJobs.createdAt,
        updatedAt: processingJobs.updatedAt,
        hasDraft: sql<boolean>`${processingJobs.draftPayloadJson} IS NOT NULL`,
      })
      .from(processingJobs)
      .where(and(eq(processingJobs.id, jobId), eq(processingJobs.userId, userId)))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    return {
      ...row,
      hasDraft: Boolean(row.hasDraft),
      draftPayloadJson: null,
      omrCropsJson: [],
    };
  }

  async startJob(userId: string, jobId: string): Promise<ProcessingJobRecord> {
    const job = await this.getJobForUser(userId, jobId);
    if (!job) {
      throw new Error('Job de processamento não encontrado.');
    }

    const keys = job.storageKeysJson ?? {};
    const warnings: string[] = [...(job.warningsJson ?? [])];
    const completedSteps: string[] = [];
    const stepsState: Record<StepKey, StepProgressJson> = {
      EXTRACT_EXAM: { status: 'PENDING', summary: null, current_detail: null, substeps: [] },
      EXTRACT_KEY: { status: 'PENDING', summary: null, current_detail: null, substeps: [] },
      EXTRACT_ANSWERS: { status: 'PENDING', summary: null, current_detail: null, substeps: [] },
      CLASSIFY: { status: 'PENDING', summary: null, current_detail: null, substeps: [] },
    };

    const setStepSubstep = (
      step: StepKey,
      label: string,
      options?: { markPreviousDone?: boolean; replacePrefix?: string },
    ) => {
      const s = stepsState[step];
      const markPreviousDone = options?.markPreviousDone ?? true;
      s.status = 'RUNNING';
      s.current_detail = label;
      if (options?.replacePrefix) {
        const existingIdx = s.substeps.findIndex((sub) =>
          sub.label.startsWith(options.replacePrefix!),
        );
        if (existingIdx !== -1) {
          s.substeps[existingIdx] = { label, status: 'RUNNING' };
          return;
        }
      }
      if (markPreviousDone) {
        for (const sub of s.substeps) {
          if (sub.status === 'RUNNING') sub.status = 'COMPLETED';
        }
      }
      if (!s.substeps.some((sub) => sub.label === label)) {
        s.substeps.push({ label, status: 'RUNNING' });
      }
    };

    const completeStep = (step: StepKey, summary: string) => {
      const s = stepsState[step];
      for (const sub of s.substeps) {
        if (sub.status === 'RUNNING') sub.status = 'COMPLETED';
      }
      s.status = 'COMPLETED';
      s.summary = summary;
      s.current_detail = null;
    };

    const failStep = (step: StepKey, detail: string) => {
      const s = stepsState[step];
      for (const sub of s.substeps) {
        if (sub.status === 'RUNNING') sub.status = 'FAILED';
      }
      s.status = 'FAILED';
      s.current_detail = detail;
      if (!s.substeps.some((sub) => sub.status === 'FAILED')) {
        s.substeps.push({ label: detail, status: 'FAILED' });
      }
    };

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
    const boardHint = (keys.boardHint as BoardHint | undefined) ?? 'AUTO';
    const reused = await findReusableExamBySha256(this.db, examSha256);
    let reusedExamSource = false;
    let detectedBoard: string =
      boardHint !== 'AUTO' ? boardHint : 'CEBRASPE';
    let detectedMode: 'TRUE_FALSE' | 'SINGLE_CHOICE' =
      boardHint === 'FGV' || boardHint === 'FCC' || boardHint === 'VUNESP'
        ? 'SINGLE_CHOICE'
        : 'TRUE_FALSE';
    let extractedMetadata: NonNullable<WorkerExamResponse['metadata']> = {};
    let expectedFromCover: number | null = null;
    let detectedBooklets: Record<string, Array<{ n: number; answer: string }>> | null = null;
    let selectedBooklet: string | null = null;
    let examOcrApplied = false;
    let examOcrProvider: string | null = null;
    let examOcrFallbackUsed: string | null = null;
    let examWorkerDiag: Record<string, unknown> = {};
    let examContextSnippets: Array<{ missing: number; after_question: number; excerpt: string }> =
      [];
    let examGapWindows: Array<{ missing_numbers: number[]; text_window: string }> = [];
    let extractedReviewRequired: number[] = [];
    let extractedQuestions: Array<{
      n: number;
      questionType?: string;
      statement: string;
      alternatives?: Array<[string, string | null]> | null;
      pages: number[];
      materialRefs: string[];
      officialStatus: string;
      officialValue: string | null;
      recoveredByAi?: boolean;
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
      extractedQuestions = reused.questions.map((q) => ({
        ...q,
        questionType: q.questionType || 'TRUE_FALSE',
        ...(q.alternatives ? { alternatives: q.alternatives } : {}),
      }));
      if (reused.questions.some((q) => q.questionType === 'SINGLE_CHOICE')) {
        detectedMode = 'SINGLE_CHOICE';
      }
      if (reused.metadata) {
        extractedMetadata = {
          ...extractedMetadata,
          titulo: reused.metadata.titulo ?? extractedMetadata.titulo,
          orgao: reused.metadata.orgao ?? extractedMetadata.orgao,
          banca: reused.metadata.banca ?? extractedMetadata.banca,
          ano: reused.metadata.ano ?? extractedMetadata.ano,
          cargo: reused.metadata.cargo ?? extractedMetadata.cargo,
          caderno: reused.metadata.caderno ?? extractedMetadata.caderno,
        };
      }
      extractedMaterials = reused.materials;
      completedSteps.push('REUSED_EXAM_SOURCE');
      completeStep('EXTRACT_EXAM', `${extractedQuestions.length} questões reaproveitadas`);
      completeStep('EXTRACT_KEY', 'Gabarito reaproveitado da base');
    } else {
      stepsState.EXTRACT_EXAM.substeps.push({ label: 'Enviando arquivo...', status: 'COMPLETED' });
      setStepSubstep('EXTRACT_EXAM', 'Analisando PDF do caderno...');
      setStepSubstep('EXTRACT_EXAM', 'Verificando camada de texto do PDF...');
      await this.db
        .update(processingJobs)
        .set({
          status: 'EXTRACTING_PDF',
          examFileSha256: examSha256,
          keyFileSha256: keySha256,
          progressJson: {
            stage: 'EXTRACTING_PDF',
            completedSteps,
            steps: stepsState,
            message: 'Verificando camada de texto do PDF...',
          },
          updatedAt: new Date(),
        })
        .where(eq(processingJobs.id, jobId));

      const examStartMs = Date.now();
      const examOcrQuota = await this.usage.checkOcrSpaceQuota();
      let examRes: WorkerExamResponse;
      try {
        examRes = await this.worker.extractExam(
          examBytes,
          keys.examFileName ?? 'exam.pdf',
          {
            boardHint,
            asyncMode: true,
            allowOcr: examOcrQuota.allowed,
            onProgress: async (progress) => {
              const isOcr = progress.status === 'RUNNING_OCR' && progress.totalPages > 0;
              const detail = isOcr
                ? `Aplicando leitura OCR (página ${progress.page} de ${progress.totalPages})...`
                : progress.message || 'Analisando PDF do caderno...';
              if (isOcr) {
                setStepSubstep('EXTRACT_EXAM', detail, {
                  replacePrefix: 'Aplicando leitura OCR',
                });
              }
              await this.db
                .update(processingJobs)
                .set({
                  status: 'EXTRACTING_PDF',
                  progressJson: {
                    stage: 'EXTRACTING_PDF',
                    completedSteps,
                    steps: stepsState,
                    ocrApplied: isOcr,
                    ocrPage: progress.page || undefined,
                    ocrTotalPages: progress.totalPages || undefined,
                    message: detail,
                  },
                  updatedAt: new Date(),
                })
                .where(eq(processingJobs.id, jobId));
            },
          },
        );
        await this.usage.recordEvent({
          provider: 'RENDER',
          operation: 'EXTRACT_EXAM',
          status: 'SUCCESS',
          durationMs: Date.now() - examStartMs,
          metadata: {
            jobId,
            questionsCount: examRes.questions.length,
            board: examRes.board ?? boardHint,
            ocrApplied: Boolean(examRes.ocr_applied),
          },
        });
        if (examRes.ocr_requests_used && examRes.ocr_requests_used > 0) {
          await this.usage.recordEvent({
            provider: 'OCR_SPACE',
            operation: 'OCR_REQUESTS',
            status: 'SUCCESS',
            requestsCount: examRes.ocr_requests_used,
            durationMs: Date.now() - examStartMs,
            metadata: {
              jobId,
              source: 'exam',
              provider: examRes.ocr_provider ?? 'ocr_space',
              pagesProcessed: examRes.ocr_pages_used ?? 0,
            },
          });
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Não foi possível extrair questões legíveis deste PDF.';
        const diagnostics: ExtractionDiagnosticsDto | null =
          err instanceof WorkerExtractionError ? err.diagnostics : null;
        if (!examOcrQuota.allowed && (message.includes('429') || message.includes('trava'))) {
          await this.usage.recordEvent({
            provider: 'OCR_SPACE',
            operation: 'OCR_REQUESTS',
            status: 'BLOCKED_BY_LIMIT',
            metadata: { jobId, source: 'exam', reason: examOcrQuota.reason },
          });
        }
        warnings.push(message);
        await this.db
          .update(processingJobs)
          .set({
            status: 'FAILED',
            examFileSha256: examSha256,
            keyFileSha256: keySha256,
            errorLog: message,
            warningsJson: warnings,
            progressJson: {
              stage: 'FAILED',
              completedSteps,
              diagnostics,
              message,
            },
            updatedAt: new Date(),
          })
          .where(eq(processingJobs.id, jobId));
        throw new WorkerExtractionError(message, {
          diagnostics,
          statusCode: err instanceof WorkerExtractionError ? err.statusCode : 422,
        });
      }

      if (examRes.questions.length === 0) {
        const message =
          'Não foi possível extrair questões legíveis deste PDF mesmo após OCR local. Verifique a qualidade da digitalização ou use a aba "Importar JSON manualmente".';
        warnings.push(...examRes.warnings, message);
        await this.db
          .update(processingJobs)
          .set({
            status: 'FAILED',
            examFileSha256: examSha256,
            keyFileSha256: keySha256,
            errorLog: message,
            warningsJson: warnings,
            progressJson: {
              stage: 'FAILED',
              completedSteps,
              message,
            },
            updatedAt: new Date(),
          })
          .where(eq(processingJobs.id, jobId));
        throw new Error(message);
      }

      if (examRes.board) detectedBoard = examRes.board;
      if (examRes.metadata) extractedMetadata = examRes.metadata;
      if (typeof examRes.expected_questions_from_cover === 'number') {
        expectedFromCover = examRes.expected_questions_from_cover;
      } else if (typeof examRes.metadata?.expected_questions_from_cover === 'number') {
        expectedFromCover = examRes.metadata.expected_questions_from_cover;
      }
      examOcrApplied = Boolean(examRes.ocr_applied);
      examOcrProvider = examRes.ocr_provider ?? (examOcrApplied ? 'ocr_space' : null);
      examOcrFallbackUsed = examRes.ocr_fallback_used ?? null;
      examWorkerDiag = examRes.diagnostics ?? {};
      examContextSnippets = examRes.context_snippets ?? [];
      examGapWindows = examRes.gap_windows ?? [];
      if (examRes.evaluation_mode === 'SINGLE_CHOICE') {
        detectedMode = 'SINGLE_CHOICE';
      } else if (examRes.evaluation_mode === 'TRUE_FALSE') {
        detectedMode = 'TRUE_FALSE';
      }
      extractedMaterials = examRes.materials;
      extractedReviewRequired = examRes.review_required ?? [];
      setStepSubstep('EXTRACT_EXAM', 'Identificando questões e metadados...');
      warnings.push(...examRes.warnings);

      // 1a. Inicializa questoes extraidas do caderno (gabarito sera vinculado ao final da Etapa 2)
      extractedQuestions = examRes.questions.map((q) => ({
        n: q.n,
        questionType: q.t ?? detectedMode,
        statement: q.s,
        alternatives: q.a ?? null,
        pages: q.p,
        materialRefs: q.m,
        officialStatus: 'UNKNOWN',
        officialValue: null,
      }));

      const computeMissing = (minExpected = 0) => {
        const maxExtractedN = extractedQuestions.reduce((acc, q) => Math.max(acc, q.n), 0);
        const expected = Math.max(minExpected, expectedFromCover ?? 0, maxExtractedN);
        const present = new Set(extractedQuestions.map((q) => q.n));
        const missing: number[] = [];
        for (let n = 1; n <= expected; n += 1) {
          if (!present.has(n)) missing.push(n);
        }
        return { expectedTotal: expected, missingNumbers: missing };
      };

      let { expectedTotal, missingNumbers } = computeMissing();
      let recoveredByAiCount = 0;
      let fallbackModelUsed: string | null = null;
      const gapRecoveryWarnings: string[] = [];
      const gapRecoveryWindowDetails: Array<{
        missing_numbers: number[];
        text_window_chars: number;
        recovered_numbers: number[];
        error?: string;
      }> = [];

      const makeRetryHandler =
        (
          step: StepKey,
          dbStatus: 'EXTRACTING_PDF' | 'EXTRACTING_KEY' | 'READING_OMR',
        ) =>
        async (_attempt: number, _max: number, reason: string) => {
          const prefix = reason.startsWith('Alternando para modelo')
            ? 'Alternando para modelo'
            : reason.startsWith('Instabilidade de conexão')
              ? 'Instabilidade de conexão'
              : 'IA temporariamente ocupada';
          setStepSubstep(step, reason, { replacePrefix: prefix });
          await this.db
            .update(processingJobs)
            .set({
              status: dbStatus,
              progressJson: {
                stage: dbStatus,
                completedSteps,
                steps: stepsState,
                message: reason,
              },
              updatedAt: new Date(),
            })
            .where(eq(processingJobs.id, jobId));
        };

      // 1b. RESGATE CIRURGICO POR IA (antes de concluir a Etapa 1 — mantem cascata 100% em ordem!)
      const hasValidMcOptions = (alts: Array<[string, string | null]> | null | undefined) =>
        Array.isArray(alts) &&
        alts.filter((pair) => pair && pair[0] && (pair[1] ?? '').trim().length > 0).length >= 2;

      if (
        expectedTotal > 0 &&
        missingNumbers.length > 0 &&
        examGapWindows.length > 0 &&
        this.gapRecoveryProvider
      ) {
        const recoveryLabel = `Recuperando ${missingNumbers.length} questões faltantes com IA...`;
        setStepSubstep('EXTRACT_EXAM', recoveryLabel);
        await this.db
          .update(processingJobs)
          .set({
            status: 'EXTRACTING_PDF',
            progressJson: {
              stage: 'EXTRACTING_PDF',
              completedSteps,
              steps: stepsState,
              message: recoveryLabel,
            },
            updatedAt: new Date(),
          })
          .where(eq(processingJobs.id, jobId));

        const missingSet = new Set(missingNumbers);
        const filteredWindows = examGapWindows
          .map((w) => ({
            missing_numbers: w.missing_numbers.filter((n) => missingSet.has(n)),
            text_window: w.text_window,
          }))
          .filter((w) => w.missing_numbers.length > 0 && w.text_window.trim().length > 0);

        const batches = groupGapWindowsIntoBatches(filteredWindows, 5);
        const existingNumbers = new Set(extractedQuestions.map((q) => q.n));

        for (const batch of batches) {
          const totalChars = batch.windows.reduce((acc, w) => acc + w.text_window.length, 0);
          const quota = await this.usage.checkGeminiQuota();
          if (!quota.allowed) {
            const reason = quota.reason ?? 'Resgate por IA pausado pela trava do plano gratuito.';
            await this.usage.recordEvent({
              provider: 'GEMINI',
              operation: 'GAP_RECOVERY',
              status: 'BLOCKED_BY_LIMIT',
              metadata: { jobId, missingNumbers: batch.missingNumbers, reason },
            });
            gapRecoveryWarnings.push(reason);
            gapRecoveryWindowDetails.push({
              missing_numbers: batch.missingNumbers,
              text_window_chars: totalChars,
              recovered_numbers: [],
              error: reason,
            });
            break;
          }

          const startMs = Date.now();
          try {
            const recovered = await this.gapRecoveryProvider.recoverGapBatch({
              missingNumbers: batch.missingNumbers,
              windows: batch.windows,
              evaluationMode: detectedMode,
              onRetry: makeRetryHandler('EXTRACT_EXAM', 'EXTRACTING_PDF'),
            });
            if (recovered.fallbackModelUsed) {
              fallbackModelUsed = recovered.fallbackModelUsed;
            }
            const gapEventStatus =
              recovered.warnings.length > 0 && recovered.questions.length === 0
                ? recovered.errorStatus === 'RATE_LIMITED'
                  ? 'RATE_LIMITED'
                  : 'ERROR'
                : 'SUCCESS';
            await this.usage.recordEvent({
              provider: 'GEMINI',
              operation: 'GAP_RECOVERY',
              status: gapEventStatus,
              inputTokens: recovered.inputTokens,
              outputTokens: recovered.outputTokens,
              durationMs: Date.now() - startMs,
              metadata: {
                jobId,
                model_used: recovered.model,
                retries_count: recovered.retriesCount ?? 0,
                fallback_model_used: recovered.fallbackModelUsed ?? null,
                requested: batch.missingNumbers,
                recoveredCount: recovered.questions.length,
              },
            });
            gapRecoveryWarnings.push(...recovered.warnings);

            const recoveredNums: number[] = [];
            for (const rq of recovered.questions) {
              // Se o Gemini devolveu o enunciado limpo da questão anterior (q-1), remove o excesso colado
              if (rq.cleanedPreviousStem && rq.cleanedPreviousStem.trim().length >= 10) {
                const prevIdx = extractedQuestions.findIndex((item) => item.n === rq.n - 1);
                if (prevIdx !== -1) {
                  extractedQuestions[prevIdx] = {
                    ...extractedQuestions[prevIdx]!,
                    statement: rq.cleanedPreviousStem.trim(),
                  };
                }
              }
              if (!existingNumbers.has(rq.n)) {
                let finalAlts = rq.alternatives;
                // Validacao SINGLE_CHOICE: se vier < 2 alternativas, faz 1 tentativa focada naquele numero
                if (rq.questionType === 'SINGLE_CHOICE' && !hasValidMcOptions(finalAlts)) {
                  const focusedWindows = batch.windows.filter((w) =>
                    w.missing_numbers.includes(rq.n),
                  );
                  const retryQuota = await this.usage.checkGeminiQuota();
                  if (retryQuota.allowed && focusedWindows.length > 0) {
                    const retryStart = Date.now();
                    try {
                      const retryRes = await this.gapRecoveryProvider.recoverGapBatch({
                        missingNumbers: [rq.n],
                        windows: focusedWindows,
                        evaluationMode: 'SINGLE_CHOICE',
                      });
                      await this.usage.recordEvent({
                        provider: 'GEMINI',
                        operation: 'GAP_RECOVERY',
                        status: retryRes.questions.length > 0 ? 'SUCCESS' : 'ERROR',
                        inputTokens: retryRes.inputTokens,
                        outputTokens: retryRes.outputTokens,
                        durationMs: Date.now() - retryStart,
                        metadata: { jobId, focusedRetry: true, questionNumber: rq.n },
                      });
                      const retried = retryRes.questions.find((x) => x.n === rq.n);
                      if (retried && hasValidMcOptions(retried.alternatives)) {
                        finalAlts = retried.alternatives;
                      }
                    } catch {
                      // fallback abaixo garante que nao quebre importacao
                    }
                  }
                  if (!hasValidMcOptions(finalAlts)) {
                    finalAlts = [
                      ['A', null],
                      ['B', null],
                      ['C', null],
                      ['D', null],
                    ];
                    if (!extractedReviewRequired.includes(rq.n)) {
                      extractedReviewRequired.push(rq.n);
                    }
                    gapRecoveryWarnings.push(
                      `Questão #${rq.n} recuperada sem alternativas completas; revise e preencha manualmente antes de confirmar.`,
                    );
                  }
                }

                extractedQuestions.push({
                  n: rq.n,
                  questionType: rq.questionType,
                  statement: rq.statement,
                  alternatives: finalAlts,
                  pages: [],
                  materialRefs: [],
                  officialStatus: 'UNKNOWN',
                  officialValue: null,
                  recoveredByAi: true,
                });
                existingNumbers.add(rq.n);
                recoveredByAiCount += 1;
                recoveredNums.push(rq.n);
              }
            }
            gapRecoveryWindowDetails.push({
              missing_numbers: batch.missingNumbers,
              text_window_chars: totalChars,
              recovered_numbers: recoveredNums,
              ...(recovered.error
                ? { error: recovered.error }
                : recovered.warnings.length > 0
                  ? { error: recovered.warnings.join('; ') }
                  : {}),
            });
          } catch (recErr) {
            const msg = recErr instanceof Error ? recErr.message : String(recErr);
            await this.usage.recordEvent({
              provider: 'GEMINI',
              operation: 'GAP_RECOVERY',
              status: 'ERROR',
              durationMs: Date.now() - startMs,
              metadata: { jobId, error: msg.slice(0, 200) },
            });
            gapRecoveryWarnings.push(`Erro no resgate IA: ${msg}`);
            gapRecoveryWindowDetails.push({
              missing_numbers: batch.missingNumbers,
              text_window_chars: totalChars,
              recovered_numbers: [],
              error: msg,
            });
          }
        }

        if (recoveredByAiCount > 0) {
          extractedQuestions.sort((a, b) => a.n - b.n);
          warnings.push(
            `${recoveredByAiCount} questão(ões) faltante(s) recuperada(s) via resgate cirúrgico com IA. Revise os enunciados antes de confirmar.`,
          );
          warnings.push(...gapRecoveryWarnings);
          const recalc = computeMissing();
          expectedTotal = recalc.expectedTotal;
          missingNumbers = recalc.missingNumbers;
        } else if (gapRecoveryWarnings.length > 0) {
          warnings.push(...gapRecoveryWarnings);
        }
      }

      setStepSubstep('EXTRACT_EXAM', 'Conferindo total de questões extraídas...');

      // TRAVA DE COMPLETUDE (Fail-Fast antes do gabarito/classificacao)
      if (expectedTotal > 0 && (missingNumbers.length > 0 || extractedQuestions.length < expectedTotal)) {
        const previewMissing = missingNumbers.slice(0, 20).join(', ');
        const suffix = missingNumbers.length > 20 ? `, ... (+${missingNumbers.length - 20})` : '';
        const recoveryNote =
          recoveredByAiCount > 0
            ? ` (${recoveredByAiCount} foram recuperadas pela IA, mas ainda faltam ${missingNumbers.length}).`
            : '';
        const message = `Extração incompleta: foram capturadas ${extractedQuestions.length} de ${expectedTotal} questões (faltando: ${previewMissing || 'verifique numeração'}${suffix})${recoveryNote} O processamento foi interrompido antes da classificação por IA para evitar consumo desnecessário.`;
        failStep(
          'EXTRACT_EXAM',
          `Faltam ${missingNumbers.length} questões (${extractedQuestions.length}/${expectedTotal})`,
        );
        const incompleteDiagnostics: ExtractionDiagnosticsDto = {
          stage: 'INCOMPLETE_EXTRACTION',
          ocr_applied: examOcrApplied,
          ocr_provider: examOcrProvider,
          ocr_fallback_used: examOcrFallbackUsed,
          pages_total: Number(examWorkerDiag.pages_total ?? 0),
          chars_before_ocr: Number(examWorkerDiag.chars_before_ocr ?? 0),
          chars_after_ocr: Number(examWorkerDiag.chars_after_ocr ?? 0),
          detected_board: detectedBoard || 'UNKNOWN',
          chunks_summary: String(examWorkerDiag.chunks_summary ?? 'N/A'),
          text_sample: String(examWorkerDiag.text_sample ?? ''),
          reason: message,
          extracted_count: extractedQuestions.length,
          expected_total: expectedTotal,
          recovered_by_ai_count: recoveredByAiCount,
          missing_question_numbers: missingNumbers,
          context_snippets: examContextSnippets,
          ...(gapRecoveryWarnings.length > 0 ? { gap_recovery_warnings: gapRecoveryWarnings } : {}),
          gap_recovery_debug: {
            windows_sent: gapRecoveryWindowDetails.length,
            window_details: gapRecoveryWindowDetails,
          },
          ...(fallbackModelUsed ? { fallback_model_used: fallbackModelUsed } : {}),
        };
        warnings.push(message);
        await this.db
          .update(processingJobs)
          .set({
            status: 'FAILED',
            examFileSha256: examSha256,
            keyFileSha256: keySha256,
            errorLog: message,
            warningsJson: warnings,
            progressJson: {
              stage: 'FAILED',
              completedSteps,
              steps: stepsState,
              diagnostics: incompleteDiagnostics,
              message,
            },
            updatedAt: new Date(),
          })
          .where(eq(processingJobs.id, jobId));
        throw new WorkerExtractionError(message, {
          diagnostics: incompleteDiagnostics,
          statusCode: 422,
        });
      }

      // Etapa 1 concluida 100% ANTES de abrir a Etapa 2
      completeStep(
        'EXTRACT_EXAM',
        recoveredByAiCount > 0
          ? `${extractedQuestions.length} questões (${recoveredByAiCount} recuperadas com IA)`
          : `${extractedQuestions.length} questões extraídas`,
      );
      completedSteps.push('EXTRACTING_PDF');

      // ETAPA 2: GABARITO OFICIAL (ordem cronologica estrita + fallback IA KEY_RECOVERY)
      const keyMap = new Map<number, { status: string; value: string | null }>();
      if (keyBytes) {
        setStepSubstep('EXTRACT_KEY', 'Analisando PDF do gabarito...');
        await this.db
          .update(processingJobs)
          .set({
            status: 'EXTRACTING_KEY',
            progressJson: {
              stage: 'EXTRACTING_KEY',
              completedSteps,
              steps: stepsState,
              message: 'Analisando PDF do gabarito...',
            },
            updatedAt: new Date(),
          })
          .where(eq(processingJobs.id, jobId));

        const keyStartMs = Date.now();
        const keyOcrQuota = await this.usage.checkOcrSpaceQuota();
        const keyVersionType = keys.answerKeyVersionType ?? 'FINAL';
        const keyRes = await this.worker.extractKey(
          keyBytes,
          keys.answerKeyFileName ?? 'key.pdf',
          {
            boardHint:
              boardHint !== 'AUTO'
                ? boardHint
                : detectedBoard === 'FGV' ||
                    detectedBoard === 'FCC' ||
                    detectedBoard === 'VUNESP' ||
                    detectedBoard === 'CEBRASPE'
                  ? detectedBoard
                  : 'AUTO',
            versionType: keyVersionType,
            preferredBooklet: extractedMetadata.caderno ?? null,
            asyncMode: true,
            allowOcr: keyOcrQuota.allowed,
            onProgress: async (progress) => {
              const isOcr = progress.status === 'RUNNING_OCR' && progress.totalPages > 0;
              const detail = isOcr
                ? `Aplicando OCR no gabarito (página ${progress.page} de ${progress.totalPages})...`
                : progress.message || 'Analisando PDF do gabarito...';
              if (isOcr) {
                setStepSubstep('EXTRACT_KEY', detail, {
                  replacePrefix: 'Aplicando OCR no gabarito',
                });
              }
              await this.db
                .update(processingJobs)
                .set({
                  status: 'EXTRACTING_KEY',
                  progressJson: {
                    stage: 'EXTRACTING_KEY',
                    completedSteps,
                    steps: stepsState,
                    ocrApplied: isOcr,
                    ocrPage: progress.page || undefined,
                    ocrTotalPages: progress.totalPages || undefined,
                    message: detail,
                  },
                  updatedAt: new Date(),
                })
                .where(eq(processingJobs.id, jobId));
            },
          },
        );
        await this.usage.recordEvent({
          provider: 'RENDER',
          operation: 'EXTRACT_KEY',
          status: 'SUCCESS',
          durationMs: Date.now() - keyStartMs,
          metadata: {
            jobId,
            itemsCount: keyRes.items.length,
            ocrApplied: Boolean(keyRes.ocr_applied),
          },
        });
        if (keyRes.ocr_requests_used && keyRes.ocr_requests_used > 0) {
          await this.usage.recordEvent({
            provider: 'OCR_SPACE',
            operation: 'OCR_REQUESTS',
            status: 'SUCCESS',
            requestsCount: keyRes.ocr_requests_used,
            durationMs: Date.now() - keyStartMs,
            metadata: {
              jobId,
              source: 'key',
              provider: keyRes.ocr_provider ?? 'ocr_space',
              pagesProcessed: keyRes.ocr_pages_used ?? 0,
            },
          });
        }
        setStepSubstep('EXTRACT_KEY', 'Lendo tabela do gabarito oficial...');
        if (keyRes.detected_booklets && Object.keys(keyRes.detected_booklets).length > 0) {
          detectedBooklets = keyRes.detected_booklets;
        }
        if (keyRes.selected_booklet) {
          selectedBooklet = keyRes.selected_booklet;
        }
        for (const item of keyRes.items) {
          if (!keyMap.has(item.n)) {
            keyMap.set(item.n, { status: item.status, value: item.value });
          }
        }

        // Fallback com IA para itens faltantes do gabarito OU gabarito multi-caderno vindo de OCR (leitura visual do PDF)
        const expectedForKey = Math.max(extractedQuestions.length, expectedFromCover ?? 0);
        const missingKeys: number[] = [];
        for (let n = 1; n <= expectedForKey; n += 1) {
          if (!keyMap.has(n)) missingKeys.push(n);
        }
        const isMultiBookletOcr =
          Boolean(keyRes.ocr_applied) &&
          Boolean(detectedBooklets) &&
          Object.keys(detectedBooklets!).length > 1;
        const shouldFullVisualReextract =
          isMultiBookletOcr && expectedForKey > 0 && keyBytes.length <= 3 * 1024 * 1024;
        const targetKeyNumbers = shouldFullVisualReextract
          ? Array.from({ length: expectedForKey }, (_, i) => i + 1)
          : missingKeys;

        let recoveredKeysCount = 0;
        if (
          targetKeyNumbers.length > 0 &&
          this.keyRecoveryProvider &&
          (keyBytes.length > 0 || (keyRes.raw_clean_text && keyRes.raw_clean_text.trim().length > 0))
        ) {
          const keyLabel = shouldFullVisualReextract
            ? `Conferindo gabarito visual (${selectedBooklet ?? extractedMetadata.caderno ?? 'caderno'}) com IA...`
            : `Recuperando ${missingKeys.length} itens faltantes do gabarito com IA...`;
          setStepSubstep('EXTRACT_KEY', keyLabel);
          await this.db
            .update(processingJobs)
            .set({
              status: 'EXTRACTING_KEY',
              progressJson: {
                stage: 'EXTRACTING_KEY',
                completedSteps,
                steps: stepsState,
                message: keyLabel,
              },
              updatedAt: new Date(),
            })
            .where(eq(processingJobs.id, jobId));

          const quota = await this.usage.checkGeminiQuota();
          if (!quota.allowed) {
            const reason =
              quota.reason ?? 'Resgate de gabarito por IA pausado pela trava do plano gratuito.';
            await this.usage.recordEvent({
              provider: 'GEMINI',
              operation: 'KEY_RECOVERY',
              status: 'BLOCKED_BY_LIMIT',
              metadata: { jobId, missingCount: targetKeyNumbers.length, reason },
            });
            warnings.push(reason);
          } else {
            const kStart = Date.now();
            try {
              const recoveredKeyRes = await this.keyRecoveryProvider.recoverMissingKeys({
                rawText: keyRes.raw_clean_text ?? '',
                missingNumbers: targetKeyNumbers,
                evaluationMode: detectedMode,
                versionType: keyVersionType,
                bookletHint: selectedBooklet ?? extractedMetadata.caderno ?? null,
                positionHint: extractedMetadata.cargo ?? null,
                boardHint: detectedBoard || null,
                availableBooklets: detectedBooklets ? Object.keys(detectedBooklets) : undefined,
                pdfBytes: keyBytes,
                mimeType: keys.answerKeyMimeType ?? 'application/pdf',
                fullReextract: shouldFullVisualReextract,
                onRetry: makeRetryHandler('EXTRACT_KEY', 'EXTRACTING_KEY'),
              });
              if (recoveredKeyRes.fallbackModelUsed) {
                fallbackModelUsed = recoveredKeyRes.fallbackModelUsed;
              }
              const keyEventStatus =
                recoveredKeyRes.error && recoveredKeyRes.items.length === 0
                  ? recoveredKeyRes.errorStatus === 'RATE_LIMITED'
                    ? 'RATE_LIMITED'
                    : 'ERROR'
                  : 'SUCCESS';
              await this.usage.recordEvent({
                provider: 'GEMINI',
                operation: 'KEY_RECOVERY',
                status: keyEventStatus,
                inputTokens: recoveredKeyRes.inputTokens,
                outputTokens: recoveredKeyRes.outputTokens,
                durationMs: Date.now() - kStart,
                metadata: {
                  jobId,
                  model_used: recoveredKeyRes.model,
                  retries_count: recoveredKeyRes.retriesCount ?? 0,
                  fallback_model_used: recoveredKeyRes.fallbackModelUsed ?? null,
                  visual_pdf_attached: keyBytes.length <= 3 * 1024 * 1024,
                  full_reextract: shouldFullVisualReextract,
                  requestedCount: targetKeyNumbers.length,
                  recoveredCount: recoveredKeyRes.items.length,
                },
              });
              for (const item of recoveredKeyRes.items) {
                if (shouldFullVisualReextract) {
                  keyMap.set(item.n, { status: item.status, value: item.value });
                  recoveredKeysCount += 1;
                } else if (!keyMap.has(item.n)) {
                  keyMap.set(item.n, { status: item.status, value: item.value });
                  recoveredKeysCount += 1;
                }
              }
              // Mantem detectedBooklets[selectedBooklet] sincronizado com os itens validados (50/50)
              if (recoveredKeysCount > 0 && detectedBooklets && selectedBooklet) {
                detectedBooklets = {
                  ...detectedBooklets,
                  [selectedBooklet]: Array.from(keyMap.entries())
                    .sort(([a], [b]) => a - b)
                    .map(([n, entry]) => ({
                      n,
                      answer: entry.status === 'VOID' ? 'ANULADA' : String(entry.value ?? ''),
                    }))
                    .filter((row) => row.answer.length > 0),
                };
              }
              warnings.push(...recoveredKeyRes.warnings);
            } catch (kErr) {
              const msg = kErr instanceof Error ? kErr.message : String(kErr);
              await this.usage.recordEvent({
                provider: 'GEMINI',
                operation: 'KEY_RECOVERY',
                status: 'ERROR',
                durationMs: Date.now() - kStart,
                metadata: { jobId, error: msg.slice(0, 200) },
              });
              warnings.push(`Erro ao recuperar itens do gabarito com IA: ${msg}`);
            }
          }
        }

        setStepSubstep('EXTRACT_KEY', 'Vinculando respostas oficiais às questões...');
        extractedQuestions = extractedQuestions.map((q) => {
          const k = keyMap.get(q.n);
          return k ? { ...q, officialStatus: k.status, officialValue: k.value } : q;
        });

        completeStep(
          'EXTRACT_KEY',
          recoveredKeysCount > 0
            ? `${keyMap.size} itens (${recoveredKeysCount} recuperados com IA)`
            : `Gabarito lido (${keyMap.size} itens)`,
        );
        completedSteps.push('EXTRACTING_KEY');
        warnings.push(...keyRes.warnings);
      } else {
        completeStep('EXTRACT_KEY', 'Sem arquivo de gabarito');
      }
    }

    // 2. Processa a tentativa conforme answer_input_mode (OMR | TEXT | MANUAL)
    const attemptsByNumber = new Map<number, { status: string; value: string | null }>();
    const omrCrops: OmrCropReferenceJson[] = [];
    let effectiveMode: AnswerInputMode = job.answerInputMode as AnswerInputMode;

    if (effectiveMode === 'OMR' && keys.answerSheetKey) {
      setStepSubstep('EXTRACT_ANSWERS', 'Analisando folha de respostas...');
      await this.db
        .update(processingJobs)
        .set({
          status: 'READING_OMR',
          progressJson: {
            stage: 'READING_OMR',
            completedSteps,
            steps: stepsState,
            message: 'Analisando folha de respostas...',
          },
          updatedAt: new Date(),
        })
        .where(eq(processingJobs.id, jobId));

      const sheetBytes = await this.storage.getObject(keys.answerSheetKey);
      await this.usage.recordEvent({
        provider: 'R2',
        operation: 'GET_OBJECT',
        metadata: { jobId, slot: 'omr' },
      });
      const omrOcrQuota = await this.usage.checkOcrSpaceQuota();
      const omrStartMs = Date.now();
      const omrRes = await this.worker.extractOmr(
        sheetBytes,
        keys.answerSheetFileName ?? 'sheet.jpg',
        keys.answerSheetMimeType ?? 'image/jpeg',
        { boardHint, evaluationMode: detectedMode, allowOcr: omrOcrQuota.allowed },
      );
      await this.usage.recordEvent({
        provider: 'RENDER',
        operation: 'EXTRACT_OMR',
        status: omrRes.omr_failed && !omrRes.ocr_text ? 'ERROR' : 'SUCCESS',
        durationMs: Date.now() - omrStartMs,
        metadata: { jobId, omrFailed: omrRes.omr_failed, ocrApplied: Boolean(omrRes.ocr_applied) },
      });
      if (omrRes.ocr_requests_used && omrRes.ocr_requests_used > 0) {
        await this.usage.recordEvent({
          provider: 'OCR_SPACE',
          operation: 'OCR_REQUESTS',
          status: 'SUCCESS',
          requestsCount: omrRes.ocr_requests_used,
          durationMs: Date.now() - omrStartMs,
          metadata: {
            jobId,
            source: 'omr',
            provider: omrRes.ocr_provider ?? 'ocr_space',
            pagesProcessed: omrRes.ocr_pages_used ?? 1,
          },
        });
      }
      if (omrRes.ocr_applied) {
        setStepSubstep('EXTRACT_ANSWERS', 'Aplicando OCR na folha de respostas...');
      }
      setStepSubstep('EXTRACT_ANSWERS', 'Lendo marcações...');

      for (const item of omrRes.items) {
        if (item.status === 'ANSWERED' || item.status === 'BLANK') {
          attemptsByNumber.set(item.n, { status: item.status, value: item.value });
        }
      }
      omrCrops.push(...omrRes.crops);

      // Se ainda houver respostas faltantes ou ilegiveis, aciona fallback com IA (ANSWERS_RECOVERY)
      const expectedAnswersTotal = extractedQuestions.length;
      const missingAnswers: number[] = [];
      for (let n = 1; n <= expectedAnswersTotal; n += 1) {
        if (!attemptsByNumber.has(n)) missingAnswers.push(n);
      }
      let recoveredAnswersCount = 0;
      if (
        expectedAnswersTotal > 0 &&
        missingAnswers.length > 0 &&
        this.answersRecoveryProvider &&
        (omrRes.ocr_text?.trim() || sheetBytes.length > 0)
      ) {
        setStepSubstep('EXTRACT_ANSWERS', 'Recuperando marcações restantes com IA...');
        await this.db
          .update(processingJobs)
          .set({
            status: 'READING_OMR',
            progressJson: {
              stage: 'READING_OMR',
              completedSteps,
              steps: stepsState,
              message: 'Recuperando marcações restantes com IA...',
            },
            updatedAt: new Date(),
          })
          .where(eq(processingJobs.id, jobId));

        const quota = await this.usage.checkGeminiQuota();
        if (!quota.allowed) {
          const reason =
            quota.reason ?? 'Resgate de respostas por IA pausado pela trava do plano gratuito.';
          await this.usage.recordEvent({
            provider: 'GEMINI',
            operation: 'ANSWERS_RECOVERY',
            status: 'BLOCKED_BY_LIMIT',
            metadata: { jobId, missingCount: missingAnswers.length, reason },
          });
          warnings.push(reason);
        } else {
          const aStart = Date.now();
          try {
            const recoveredAnsRes = await this.answersRecoveryProvider.recoverAnswers({
              expectedTotal: expectedAnswersTotal,
              targetNumbers: missingAnswers,
              evaluationMode: detectedMode,
              ocrText: omrRes.ocr_text ?? null,
              imageBytes: sheetBytes,
              mimeType: keys.answerSheetMimeType ?? 'image/jpeg',
              onRetry: async (_attempt, _max, reason) => {
                const prefix = reason.startsWith('Alternando para modelo')
                  ? 'Alternando para modelo'
                  : reason.startsWith('Instabilidade de conexão')
                    ? 'Instabilidade de conexão'
                    : 'IA temporariamente ocupada';
                setStepSubstep('EXTRACT_ANSWERS', reason, { replacePrefix: prefix });
                await this.db
                  .update(processingJobs)
                  .set({
                    status: 'READING_OMR',
                    progressJson: {
                      stage: 'READING_OMR',
                      completedSteps,
                      steps: stepsState,
                      message: reason,
                    },
                    updatedAt: new Date(),
                  })
                  .where(eq(processingJobs.id, jobId));
              },
            });
            const ansEventStatus =
              recoveredAnsRes.error && recoveredAnsRes.items.length === 0
                ? recoveredAnsRes.errorStatus === 'RATE_LIMITED'
                  ? 'RATE_LIMITED'
                  : 'ERROR'
                : 'SUCCESS';
            await this.usage.recordEvent({
              provider: 'GEMINI',
              operation: 'ANSWERS_RECOVERY',
              status: ansEventStatus,
              inputTokens: recoveredAnsRes.inputTokens,
              outputTokens: recoveredAnsRes.outputTokens,
              durationMs: Date.now() - aStart,
              metadata: {
                jobId,
                model_used: recoveredAnsRes.model,
                retries_count: recoveredAnsRes.retriesCount ?? 0,
                fallback_model_used: recoveredAnsRes.fallbackModelUsed ?? null,
                requestedCount: missingAnswers.length,
                recoveredCount: recoveredAnsRes.items.length,
              },
            });
            for (const item of recoveredAnsRes.items) {
              if (!attemptsByNumber.has(item.n)) {
                attemptsByNumber.set(item.n, { status: item.status, value: item.value });
                recoveredAnswersCount += 1;
              }
            }
            warnings.push(...recoveredAnsRes.warnings);
          } catch (aErr) {
            const msg = aErr instanceof Error ? aErr.message : String(aErr);
            await this.usage.recordEvent({
              provider: 'GEMINI',
              operation: 'ANSWERS_RECOVERY',
              status: 'ERROR',
              durationMs: Date.now() - aStart,
              metadata: { jobId, error: msg.slice(0, 200) },
            });
            warnings.push(`Erro ao recuperar marcações da folha com IA: ${msg}`);
          }
        }
      }

      if (attemptsByNumber.size === 0) {
        // Fallback gracioso: preserva prova e gabarito extraidos
        warnings.push(
          omrRes.reason ||
            'Não foi possível ler a folha automaticamente. Informe suas respostas via texto ou grade manual.',
        );
        effectiveMode = 'MANUAL';
        completeStep('EXTRACT_ANSWERS', 'Grade manual preparada (fallback OMR)');
      } else {
        completedSteps.push('READING_OMR');
        completeStep(
          'EXTRACT_ANSWERS',
          recoveredAnswersCount > 0
            ? `${attemptsByNumber.size} respostas (${recoveredAnswersCount} recuperadas com IA)`
            : `${attemptsByNumber.size} respostas lidas via OMR`,
        );
      }
    } else if (effectiveMode === 'TEXT' && keys.rawAnswersText) {
      setStepSubstep('EXTRACT_ANSWERS', 'Processando respostas informadas em texto...');
      const parsed = parseAnswersText(keys.rawAnswersText, extractedQuestions.length, {
        questionType: detectedMode,
      });
      for (const item of parsed.items) {
        attemptsByNumber.set(item.n, { status: item.status, value: item.value });
      }
      warnings.push(...parsed.errors);
      completedSteps.push('TEXT_ANSWERS_PARSED');
      completeStep('EXTRACT_ANSWERS', `${parsed.items.length} respostas lidas do texto`);
    } else {
      completeStep('EXTRACT_ANSWERS', 'Preparando grade manual de respostas');
    }

    // 3. Monta e valida rascunho canonico v2.0 com metadados deterministicos da capa/cabecalho
    const defaultBoardLabel =
      extractedMetadata.banca ||
      (detectedBoard === 'CEBRASPE'
        ? 'CESPE / CEBRASPE'
        : detectedBoard === 'CESGRANRIO'
          ? 'Fundação Cesgranrio'
          : detectedBoard === 'GENERIC_MC'
            ? null
            : detectedBoard);
    const autoTitle =
      extractedMetadata.titulo ||
      keys.examFileName?.replace(/\.pdf$/i, '') ||
      'Prova processada';
    // Por padrão, todas as provas começam com peso uniforme (1 pt/questão) e anuladas somando ponto para todos.
    // O usuário pode alterar a regra de anuladas ou ativar "Usar pesos por faixa de questões" na revisão.
    const defaultScoring =
      detectedMode === 'SINGLE_CHOICE'
        ? {
            correct: 1,
            wrong: 0,
            blank: 0,
            void_policy: 'AWARD_TO_ALL',
            allow_negative: false,
          }
        : {
            correct: 1,
            wrong: -1,
            blank: 0,
            void_policy: 'AWARD_TO_ALL',
            allow_negative: true,
          };

    const draftPayload = buildCanonicalV2ExportPayload({
      exam: {
        title: autoTitle,
        institution: extractedMetadata.orgao ?? null,
        contest: extractedMetadata.orgao && extractedMetadata.ano
          ? `${extractedMetadata.orgao} ${extractedMetadata.ano}`
          : null,
        board: defaultBoardLabel,
        year: extractedMetadata.ano ?? null,
        exam_date: null,
        positions: extractedMetadata.cargo ? [extractedMetadata.cargo] : [],
        evaluation_mode: detectedMode,
        scoring: defaultScoring,
      },
      bookletCode: extractedMetadata.caderno ?? 'DEFAULT',
      examFileName: keys.examFileName ?? null,
      answerKeyFileName: keys.answerKeyFileName ?? null,
      answerSheetFileName: keys.answerSheetFileName ?? null,
      materials: extractedMaterials,
      questions: extractedQuestions,
      attemptsByNumber,
      reviewRequired: extractedReviewRequired,
    });

    const parsedDraft = compactV2ImportSchema.safeParse(draftPayload);
    if (!parsedDraft.success) {
      const summary = parsedDraft.error.issues
        .map((issue) => `${issue.path.join('.') || 'payload'}: ${issue.message}`)
        .join('; ');
      const message = `Os dados extraídos da prova estão incompletos ou inválidos (${summary}). Revise o PDF ou use a aba "Importar JSON manualmente".`;
      warnings.push(message);
      await this.db
        .update(processingJobs)
        .set({
          status: 'FAILED',
          examFileSha256: examSha256,
          keyFileSha256: keySha256,
          errorLog: message,
          warningsJson: warnings,
          progressJson: {
            stage: 'FAILED',
            completedSteps,
            message,
          },
          updatedAt: new Date(),
        })
        .where(eq(processingJobs.id, jobId));
      throw new Error(message);
    }

    // 4. Classificacao taxonomica em lotes
    // Reaproveitamento inteligente: se reusedExamSource === true, so pula a IA se as questoes ja tiverem taxonomia salva.
    const allReusedClassified =
      reusedExamSource && draftPayload.questions.every((q) => q.c.length > 0);
    let finalStatus: 'READY_FOR_REVIEW' | 'CLASSIFYING' = 'READY_FOR_REVIEW';
    let finalMessage = allReusedClassified
      ? 'Prova reaproveitada automaticamente da base (extração e IA ignoradas).'
      : 'Extração concluída e rascunho v2.0 pronto para revisão.';
    let finalDraft = draftPayload;
    let classifierProvider: string | null = null;
    let classifierModel: string | null = null;
    let classifiedCount: number | null = draftPayload.questions.filter((q) => q.c.length > 0).length;
    let classifierError: string | null = null;
    let batchesDone: number | undefined;
    let batchesTotal: number | undefined;

    if (allReusedClassified) {
      completeStep('CLASSIFY', 'Assuntos reaproveitados da base');
      await this.usage.recordEvent({
        provider: 'GEMINI',
        operation: 'CACHE_HIT',
        status: 'SUCCESS',
        metadata: { jobId, examFileSha256: examSha256 },
      });
    } else {
      setStepSubstep('CLASSIFY', 'Preparando catálogo de matérias...');
      let activeClassifier: TaxonomyClassifier | null = null;
      try {
        activeClassifier = this.classifier ?? getTaxonomyClassifier();
      } catch (err) {
        classifierError =
          err instanceof Error
            ? err.message
            : 'Falha ao inicializar classificador de taxonomia.';
        console.error('[processing-jobs] Erro ao inicializar classificador:', {
          jobId,
          error: classifierError,
        });
        warnings.push(classifierError);
        finalMessage = `Classificação não executada: ${classifierError}`;
        failStep('CLASSIFY', classifierError);
      }

      if (activeClassifier) {
        classifierProvider = activeClassifier.providerName;
        classifierModel = activeClassifier.modelName;
        completedSteps.push('CLASSIFYING');
        await this.db
          .update(processingJobs)
          .set({
            status: 'CLASSIFYING',
            examFileSha256: examSha256,
            keyFileSha256: keySha256,
            reusedExamSource,
            draftPayloadJson: draftPayload as unknown as Record<string, unknown>,
            progressJson: {
              stage: 'CLASSIFYING',
              completedSteps,
              steps: stepsState,
              message: 'Preparando catálogo de matérias...',
            },
            updatedAt: new Date(),
          })
          .where(eq(processingJobs.id, jobId));

        const clsOutcome = await runBatchedClassification(
          this.db,
          jobId,
          draftPayload,
          activeClassifier,
          { batchSize: getClassifierBatchSize() },
        );
        finalDraft = clsOutcome.draft;
        finalStatus = clsOutcome.completed ? 'READY_FOR_REVIEW' : 'CLASSIFYING';
        classifiedCount = clsOutcome.classifiedCount;
        batchesDone = clsOutcome.batchesDoneTotal;
        batchesTotal = clsOutcome.batchesTotal;
        classifierError = clsOutcome.pausedReason;
        if (clsOutcome.suggestionsCreated > 0) {
          setStepSubstep('CLASSIFY', 'Salvando novos assuntos identificados...');
        }
        if (clsOutcome.completed) {
          completeStep(
            'CLASSIFY',
            `${clsOutcome.classifiedCount}/${draftPayload.questions.length} questões classificadas`,
          );
        } else {
          failStep(
            'CLASSIFY',
            clsOutcome.pausedReason ??
              `Pausado no lote ${clsOutcome.batchesDoneTotal}/${clsOutcome.batchesTotal}`,
          );
        }
        finalMessage = clsOutcome.completed
          ? `Classificação concluída via ${classifierProvider} (${clsOutcome.classifiedCount}/${draftPayload.questions.length}).`
          : `Classificação pausada via ${classifierProvider} (${clsOutcome.batchesDoneTotal}/${clsOutcome.batchesTotal}): ${clsOutcome.pausedReason}`;
        if (clsOutcome.pausedReason) {
          warnings.push(clsOutcome.pausedReason);
        }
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
        errorLog: classifierError,
        progressJson: {
          stage: finalStatus,
          completedSteps,
          steps: stepsState,
          ...(batchesDone !== undefined ? { batchesDone } : {}),
          ...(batchesTotal !== undefined ? { batchesTotal } : {}),
          classifierProvider,
          classifierModel,
          classifiedCount,
          classifierError,
          ...(detectedBooklets ? { detectedBooklets } : {}),
          ...(selectedBooklet ? { selectedBooklet } : {}),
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

    if (!job.draftPayloadJson) {
      throw new Error('Este job ainda não possui rascunho extraído para classificar.');
    }

    const parsedDraft = compactV2ImportSchema.parse(job.draftPayloadJson);
    const allAlreadyClassified = parsedDraft.questions.every((q) => q.c.length > 0);
    if (job.reusedExamSource && allAlreadyClassified) {
      return {
        job,
        outcome: null,
        skippedBecauseReused: true,
      };
    }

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

  /**
   * Carrega dados de revisao (sugestoes pendentes + catalogo canonico) sem sobrecarregar polling.
   */
  async getJobReviewBundle(userId: string, jobId: string) {
    const job = await this.getJobForUser(userId, jobId);
    if (!job) return null;

    const [suggestions, canonicalCatalog] = await Promise.all([
      this.db
        .select()
        .from(taxonomySuggestions)
        .where(eq(taxonomySuggestions.jobId, jobId)),
      loadCanonicalTaxonomyCatalog(this.db),
    ]);

    return { job, suggestions, canonicalCatalog };
  }

  /**
   * Atualiza o rascunho v2.0 na tela de revisao, revalida contra compactV2ImportSchema
   * e recalcula validation.* sempre como arrays.
   */
  async updateDraft(
    userId: string,
    jobId: string,
    rawPatch: DraftPatchInput,
  ): Promise<ProcessingJobRecord> {
    const job = await this.getJobForUser(userId, jobId);
    if (!job) {
      throw new Error('Job de processamento não encontrado.');
    }
    if (job.status === 'COMMITTED') {
      throw new Error('Este processamento já foi confirmado e não pode mais ser editado.');
    }
    if (!job.draftPayloadJson) {
      throw new Error('Este job ainda não possui rascunho extraído.');
    }

    const patch = draftPatchSchema.parse(rawPatch);
    const current = compactV2ImportSchema.parse(job.draftPayloadJson);

    const nextExam = patch.exam
      ? {
          ...current.exam,
          ...(patch.exam.title !== undefined ? { title: patch.exam.title } : {}),
          ...(patch.exam.institution !== undefined
            ? { institution: patch.exam.institution }
            : {}),
          ...(patch.exam.contest !== undefined ? { contest: patch.exam.contest } : {}),
          ...(patch.exam.board !== undefined ? { board: patch.exam.board } : {}),
          ...(patch.exam.year !== undefined ? { year: patch.exam.year } : {}),
          ...(patch.exam.exam_date !== undefined ? { exam_date: patch.exam.exam_date } : {}),
          ...(patch.exam.positions !== undefined ? { positions: patch.exam.positions } : {}),
          ...(patch.exam.scoring
            ? {
                scoring: {
                  correct: patch.exam.scoring.correct ?? current.exam.scoring?.correct ?? 1,
                  wrong: patch.exam.scoring.wrong ?? current.exam.scoring?.wrong ?? -1,
                  blank: patch.exam.scoring.blank ?? current.exam.scoring?.blank ?? 0,
                  void_policy:
                    patch.exam.scoring.void_policy ??
                    current.exam.scoring?.void_policy ??
                    'AWARD_TO_ALL',
                  allow_negative:
                    patch.exam.scoring.allow_negative ??
                    current.exam.scoring?.allow_negative ??
                    true,
                  ...(patch.exam.scoring.weight_rules !== undefined
                    ? patch.exam.scoring.weight_rules.length > 0
                      ? { weight_rules: patch.exam.scoring.weight_rules }
                      : {}
                    : current.exam.scoring?.weight_rules !== undefined
                      ? { weight_rules: current.exam.scoring.weight_rules }
                      : {}),
                },
              }
            : {}),
        }
      : current.exam;

    const nextBooklets =
      patch.bookletCode !== undefined && current.booklets.length > 0
        ? [
            { ...current.booklets[0]!, code: patch.bookletCode },
            ...current.booklets.slice(1),
          ]
        : current.booklets;

    const nextTaxonomies = [...current.taxonomies];
    if (patch.newTaxonomies?.length) {
      const existingIds = new Set(nextTaxonomies.map((t) => t.id));
      for (const nt of patch.newTaxonomies) {
        if (!existingIds.has(nt.id)) {
          nextTaxonomies.push(nt);
          existingIds.add(nt.id);
        }
      }
    }

    const qPatchByNumber = new Map((patch.questions ?? []).map((q) => [q.n, q]));
    const nextQuestions = current.questions.map((q) => {
      const qp = qPatchByNumber.get(q.n);
      if (!qp) return q;
      return {
        ...q,
        ...(qp.s !== undefined ? { s: qp.s } : {}),
        ...(qp.a !== undefined ? { a: qp.a } : {}),
        ...(qp.w !== undefined ? { w: qp.w === null ? undefined : qp.w } : {}),
        ...(qp.u !== undefined ? { u: qp.u } : {}),
        ...(qp.g !== undefined ? { g: qp.g } : {}),
        ...(qp.c !== undefined ? { c: qp.c } : {}),
      };
    });

    const recomputed = recomputeDraftValidation(
      compactV2ImportSchema.parse({
        ...current,
        exam: nextExam,
        booklets: nextBooklets,
        taxonomies: nextTaxonomies,
        questions: nextQuestions,
      }),
    );

    if (patch.resolveSuggestions?.length) {
      for (const rs of patch.resolveSuggestions) {
        await this.db
          .update(taxonomySuggestions)
          .set({ status: rs.status, reviewedBy: userId })
          .where(
            and(
              eq(taxonomySuggestions.id, rs.id),
              eq(taxonomySuggestions.jobId, jobId),
            ),
          );
      }
    }

    const nextStorageKeys: ProcessingStorageKeysJson = {
      ...(job.storageKeysJson ?? {}),
      ...(patch.answerKeyVersionType
        ? { answerKeyVersionType: patch.answerKeyVersionType }
        : {}),
    };

    const [updated] = await this.db
      .update(processingJobs)
      .set({
        draftPayloadJson: recomputed as unknown as Record<string, unknown>,
        storageKeysJson: nextStorageKeys,
        status: job.status === 'CLASSIFYING' ? 'READY_FOR_REVIEW' : job.status,
        updatedAt: new Date(),
      })
      .where(eq(processingJobs.id, jobId))
      .returning();

    return updated!;
  }

  /**
   * Alterna ou reenvia respostas do candidato via TEXT ou MANUAL antes do commit.
   */
  async updateAnswers(
    userId: string,
    jobId: string,
    rawInput: UpdateAnswersInput,
  ) {
    const job = await this.getJobForUser(userId, jobId);
    if (!job) {
      throw new Error('Job de processamento não encontrado.');
    }
    if (job.status === 'COMMITTED') {
      throw new Error('Este processamento já foi confirmado e não pode mais ser editado.');
    }
    if (!job.draftPayloadJson) {
      throw new Error('Este job ainda não possui rascunho extraído.');
    }

    const input = updateAnswersSchema.parse(rawInput);
    const current = compactV2ImportSchema.parse(job.draftPayloadJson);
    const answerMap = new Map<number, { status: string; value: string | null }>();
    let parseErrors: string[] = [];
    let formatDetected: 'CONTINUOUS' | 'NUMBERED' | 'EMPTY' | null = null;

    if (input.mode === 'TEXT') {
      const inferredQuestionType =
        current.exam.evaluation_mode?.toUpperCase() === 'SINGLE_CHOICE' ||
        current.questions.some((q) => q.t.toUpperCase() === 'SINGLE_CHOICE')
          ? 'SINGLE_CHOICE'
          : 'TRUE_FALSE';
      const parsed = parseAnswersText(input.rawText, current.questions.length, {
        questionType: inferredQuestionType,
      });
      parseErrors = parsed.errors;
      formatDetected = parsed.formatDetected;
      for (const item of parsed.items) {
        answerMap.set(item.n, { status: item.status, value: item.value });
      }
    } else {
      for (const item of input.answers) {
        answerMap.set(item.n, {
          status: item.status,
          value: item.status === 'ANSWERED' ? (item.value ?? null) : null,
        });
      }
    }

    const nextQuestions = current.questions.map((q) => {
      const upd = answerMap.get(q.n);
      if (!upd) return q;
      return {
        ...q,
        u: {
          status: upd.status,
          value: upd.status === 'ANSWERED' ? upd.value : null,
        },
      };
    });

    const recomputed = recomputeDraftValidation(
      compactV2ImportSchema.parse({
        ...current,
        questions: nextQuestions,
      }),
    );

    const nextStorageKeys: ProcessingStorageKeysJson = {
      ...(job.storageKeysJson ?? {}),
      ...(input.mode === 'TEXT' ? { rawAnswersText: input.rawText } : {}),
    };

    const [updated] = await this.db
      .update(processingJobs)
      .set({
        answerInputMode: input.mode,
        storageKeysJson: nextStorageKeys,
        draftPayloadJson: recomputed as unknown as Record<string, unknown>,
        status: job.status === 'CLASSIFYING' ? 'READY_FOR_REVIEW' : job.status,
        updatedAt: new Date(),
      })
      .where(eq(processingJobs.id, jobId))
      .returning();

    return {
      job: updated!,
      parseResult:
        input.mode === 'TEXT'
          ? { errors: parseErrors, formatDetected, appliedCount: answerMap.size }
          : { errors: [], formatDetected: null, appliedCount: answerMap.size },
    };
  }

  /**
   * Relê o gabarito oficial salvo no storage usando Gemini Key Recovery v2 (lotes + fallback texto).
   */
  async reextractOfficialKey(
    userId: string,
    jobId: string,
    options?: {
      mode?: 'MISSING_ONLY' | 'ALL';
      bookletHint?: string | null;
      positionHint?: string | null;
    },
  ) {
    const job = await this.getJobForUser(userId, jobId);
    if (!job) {
      throw new Error('Job de processamento não encontrado.');
    }
    if (job.status === 'COMMITTED') {
      throw new Error('Este processamento já foi confirmado e não pode mais ser editado.');
    }
    if (!job.draftPayloadJson) {
      throw new Error('Este job ainda não possui rascunho extraído.');
    }

    const keys = (job.storageKeysJson ?? {}) as ProcessingStorageKeysJson;
    if (!keys.answerKeyPdfKey) {
      throw new Error('Nenhum arquivo de gabarito oficial foi enviado neste processamento.');
    }
    if (!this.keyRecoveryProvider) {
      throw new Error(
        'Provedor Gemini não está configurado neste ambiente para reler o gabarito com IA.',
      );
    }

    const quota = await this.usage.checkGeminiQuota();
    if (!quota.allowed) {
      await this.usage.recordEvent({
        provider: 'GEMINI',
        operation: 'KEY_RECOVERY',
        status: 'BLOCKED_BY_LIMIT',
        metadata: { jobId, source: 'manual_reextract', reason: quota.reason },
      });
      throw new Error(
        quota.reason ?? 'Leitura de gabarito por IA pausada pela trava do plano gratuito.',
      );
    }

    const current = compactV2ImportSchema.parse(job.draftPayloadJson);
    const mode = options?.mode ?? 'MISSING_ONLY';
    const targetNumbers =
      mode === 'ALL'
        ? current.questions.map((q) => q.n)
        : current.questions
            .filter((q) => q.g.status.trim().toUpperCase() === 'UNKNOWN')
            .map((q) => q.n);

    if (targetNumbers.length === 0) {
      return {
        job,
        recoveredCount: 0,
        remainingPendingCount: 0,
        warnings: ['Todas as questões já possuem gabarito definido.'],
      };
    }

    const evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE' =
      current.exam.evaluation_mode?.toUpperCase() === 'SINGLE_CHOICE' ||
      current.questions.some((q) => q.t.toUpperCase() === 'SINGLE_CHOICE')
        ? 'SINGLE_CHOICE'
        : 'TRUE_FALSE';
    const versionType: 'FINAL' | 'PROVISIONAL' =
      keys.answerKeyVersionType === 'PROVISIONAL' ? 'PROVISIONAL' : 'FINAL';

    const keyBytes = await this.storage.getObject(keys.answerKeyPdfKey);
    const startedAt = Date.now();
    const res = await this.keyRecoveryProvider.recoverMissingKeys({
      rawText: '',
      missingNumbers: targetNumbers,
      evaluationMode,
      versionType,
      bookletHint: options?.bookletHint ?? current.booklets[0]?.code ?? null,
      positionHint: options?.positionHint ?? current.exam.positions?.[0] ?? null,
      boardHint: current.exam.board ?? null,
      pdfBytes: keyBytes,
      mimeType: keys.answerKeyMimeType ?? 'application/pdf',
      fullReextract: mode === 'ALL',
    });

    await this.usage.recordEvent({
      provider: 'GEMINI',
      operation: 'KEY_RECOVERY',
      status:
        res.error && res.items.length === 0
          ? res.errorStatus === 'RATE_LIMITED'
            ? 'RATE_LIMITED'
            : 'ERROR'
          : 'SUCCESS',
      inputTokens: res.inputTokens,
      outputTokens: res.outputTokens,
      durationMs: Date.now() - startedAt,
      metadata: {
        jobId,
        source: 'manual_reextract',
        mode,
        model_used: res.model,
        mode_used: res.modeUsed ?? 'VISUAL',
        retries_count: res.retriesCount ?? 0,
        fallback_model_used: res.fallbackModelUsed ?? null,
        requestedCount: targetNumbers.length,
        recoveredCount: res.items.length,
      },
    });

    const recoveredMap = new Map(res.items.map((item) => [item.n, item]));
    let recoveredCount = 0;
    const nextQuestions = current.questions.map((q) => {
      const hit = recoveredMap.get(q.n);
      if (!hit) return q;
      if (mode === 'MISSING_ONLY' && q.g.status.trim().toUpperCase() !== 'UNKNOWN') {
        return q;
      }
      recoveredCount += 1;
      return {
        ...q,
        g: {
          ...q.g,
          status: hit.status,
          value: hit.status === 'VOID' ? null : hit.value,
        },
      };
    });

    const recomputed = recomputeDraftValidation(
      compactV2ImportSchema.parse({
        ...current,
        questions: nextQuestions,
      }),
    );
    const remainingPendingCount = nextQuestions.filter(
      (q) => q.g.status.trim().toUpperCase() === 'UNKNOWN',
    ).length;

    const [updated] = await this.db
      .update(processingJobs)
      .set({
        draftPayloadJson: recomputed as unknown as Record<string, unknown>,
        warningsJson:
          res.warnings.length > 0
            ? [...(job.warningsJson ?? []), ...res.warnings].slice(-30)
            : job.warningsJson,
        updatedAt: new Date(),
      })
      .where(eq(processingJobs.id, jobId))
      .returning();

    return {
      job: updated!,
      recoveredCount,
      remainingPendingCount,
      warnings: res.warnings,
    };
  }

  /**
   * Commit transacional e idempotente:
   * 1. ImportService (exams, exam_questions, question_classifications, arvore do usuario)
   * 2. persistExamSourceToQb (qb_*, se nao reutilizado) preservando PROVISIONAL/FINAL
   * 3. AssessmentService.concludeExamEvaluation (snapshot oficial via engine.ts)
   * 4. Marca job COMMITTED e exclui folha temporaria do storage (privacidade)
   */
  async commitJob(
    userId: string,
    jobId: string,
  ): Promise<{ examId: string; alreadyCommitted: boolean; answerSheetDeleted: boolean }> {
    const job = await this.getJobForUser(userId, jobId);
    if (!job) {
      throw new Error('Job de processamento não encontrado.');
    }

    if (job.status === 'COMMITTED' && job.examId) {
      return {
        examId: job.examId,
        alreadyCommitted: true,
        answerSheetDeleted: false,
      };
    }

    if (!job.draftPayloadJson) {
      throw new Error('Este job ainda não possui rascunho pronto para confirmação.');
    }

    const validatedDraft: CompactV2ImportPayload = recomputeDraftValidation(
      compactV2ImportSchema.parse(job.draftPayloadJson),
    );

    const safeDraft: CompactV2ImportPayload = {
      ...validatedDraft,
      exam: {
        ...validatedDraft.exam,
        title:
          validatedDraft.exam.title?.trim() ||
          job.storageKeysJson?.examFileName?.replace(/\.pdf$/i, '') ||
          'Prova processada',
      },
    };

    const importService = new ImportService(this.db);
    const preview = await measureServerOp('commitJob:previewImport', () =>
      importService.previewImport(userId, {
        rawJsonText: JSON.stringify(safeDraft),
        inputMethod: 'FILE_UPLOAD',
        fileName: job.storageKeysJson?.examFileName ?? 'processamento-v2.json',
      }),
    );

    if (!preview.previewBatchId || preview.blockingErrorCount > 0) {
      const blockingErrors: CommitBlockingErrorItem[] = preview.issues
        .filter((i) => i.severity === 'ERROR')
        .map((i) => ({
          questionNumber: i.questionNumber ?? null,
          field: i.fieldPath,
          code: i.code,
          message: i.message,
        }));
      console.error('[ConcursoAnalytics][ConfirmBlocked]', blockingErrors);
      const firstError = blockingErrors[0]?.message;
      const summaryMsg =
        blockingErrors.length > 0
          ? `Não é possível confirmar: existem ${blockingErrors.length} erro(s) impeditivo(s). (${firstError})`
          : 'Foram encontrados erros no rascunho que impedem confirmar a prova.';
      throw new CommitBlockedError(summaryMsg, blockingErrors);
    }

    const categoryResolutions: Record<string, CategoryResolutionItem> = {};
    for (const c of preview.unknownCategories) {
      categoryResolutions[c.pathKey] = { action: 'CREATE_CATEGORY' };
    }

    let commitRes;
    try {
      commitRes = await measureServerOp('commitJob:commitImport', () =>
        importService.commitImport(userId, {
          previewBatchId: preview.previewBatchId!,
          categoryResolutions,
          allowWarnings: true,
          overrideDuplicateHash: true,
        }),
      );
    } catch (err) {
      if (err instanceof ImportError && err.code === 'BLOCKING_ERRORS_PRESENT') {
        const rawList = Array.isArray(err.details?.blockingErrors)
          ? (err.details.blockingErrors as CommitBlockingErrorItem[])
          : [];
        console.error('[ConcursoAnalytics][ConfirmBlocked]', rawList);
        const firstMsg = rawList[0]?.message;
        const enrichedMsg = firstMsg ? `${err.message} (${firstMsg})` : err.message;
        throw new CommitBlockedError(enrichedMsg, rawList);
      }
      throw err;
    }

    const assessmentService = new AssessmentService(this.db);
    const sheetKey = job.storageKeysJson?.answerSheetKey ?? null;

    // Persiste qb_* em lote e conclui avaliacao (independentes entre si -> paralelo!)
    await Promise.all([
      !job.reusedExamSource
        ? measureServerOp('commitJob:persistExamSourceToQb', () => {
            const keyVersionType =
              job.storageKeysJson?.answerKeyVersionType === 'PROVISIONAL'
                ? 'PRELIMINARY'
                : 'FINAL';
            return persistExamSourceToQb(this.db, {
              userId,
              examId: commitRes.examId,
              examTitle: safeDraft.exam.title ?? 'Prova processada',
              board: safeDraft.exam.board ?? null,
              institution: safeDraft.exam.institution ?? null,
              contestName: safeDraft.exam.contest ?? null,
              positionName: safeDraft.exam.positions?.[0] ?? null,
              examYear: safeDraft.exam.year ?? null,
              bookletCode: safeDraft.booklets[0]?.code ?? 'DEFAULT',
              examFileName: job.storageKeysJson?.examFileName ?? null,
              examFileSha256: job.examFileSha256 ?? null,
              answerKeyFileName: job.storageKeysJson?.answerKeyFileName ?? null,
              answerKeyFileSha256: job.keyFileSha256 ?? null,
              keyVersionType,
              materials: safeDraft.materials.map((m) => ({
                materialKey: m.id,
                type: m.type,
                content: m.content,
                pages: Array.isArray(m.pages)
                  ? m.pages.map((p) => Number(p)).filter((n) => Number.isFinite(n) && n > 0)
                  : [],
              })),
              questions: safeDraft.questions.map((q) => {
                const gStatus = q.g.status.toUpperCase();
                const officialStatus: 'FINAL' | 'PROVISIONAL' | 'VOID' | 'UNKNOWN' =
                  gStatus === 'VOID'
                    ? 'VOID'
                    : gStatus === 'PROVISIONAL'
                      ? 'PROVISIONAL'
                      : gStatus === 'UNKNOWN'
                        ? 'UNKNOWN'
                        : 'FINAL';
                return {
                  n: q.n,
                  statement: q.s,
                  questionType: q.t,
                  alternatives: q.a ?? null,
                  materialRefs: q.m,
                  pages: Array.isArray(q.p)
                    ? q.p.map((p) => Number(p)).filter((n) => Number.isFinite(n) && n > 0)
                    : [],
                  officialStatus,
                  officialValue:
                    officialStatus === 'VOID' || q.g.value === null || q.g.value === undefined
                      ? null
                      : String(q.g.value),
                };
              }),
            });
          })
        : Promise.resolve(),
      measureServerOp('commitJob:concludeExamEvaluation', () =>
        assessmentService.concludeExamEvaluation(userId, commitRes.examId),
      ),
    ]);

    await measureServerOp('commitJob:markCommitted', () =>
      this.db
        .update(processingJobs)
        .set({
          status: 'COMMITTED',
          examId: commitRes.examId,
          draftPayloadJson: safeDraft as unknown as Record<string, unknown>,
          progressJson: {
            stage: 'COMMITTED',
            completedSteps: [...(job.progressJson?.completedSteps ?? []), 'COMMITTED'],
            message: 'Prova importada e resultado calculado com sucesso.',
          },
          updatedAt: new Date(),
        })
        .where(eq(processingJobs.id, jobId)),
    );

    // Limpeza da folha OMR no R2 + telemetria rodam fora do caminho critico da resposta HTTP
    const answerSheetDeleted = Boolean(sheetKey);
    if (sheetKey) {
      runAfterResponse(async () => {
        try {
          await this.storage.deleteObject(sheetKey);
          await this.usage.recordEvent({
            provider: 'R2',
            operation: 'DELETE_OBJECT',
            status: 'SUCCESS',
            metadata: { jobId, slot: 'omr' },
          });
        } catch {
          // Limpeza best-effort nao-bloqueante
        }
      });
    }

    return {
      examId: commitRes.examId,
      alreadyCommitted: false,
      answerSheetDeleted,
    };
  }

  /**
   * Exporta JSON compacto v2.0 completo (PROVA + TENTATIVA) validado no schema canonico.
   */
  async exportJobDraft(userId: string, jobId: string): Promise<{
    fileName: string;
    payload: CompactV2ImportPayload;
  }> {
    const job = await this.getJobForUser(userId, jobId);
    if (!job) {
      throw new Error('Job de processamento não encontrado.');
    }
    if (!job.draftPayloadJson) {
      throw new Error('Este job ainda não possui rascunho disponível para exportação.');
    }

    const payload = recomputeDraftValidation(
      compactV2ImportSchema.parse(job.draftPayloadJson),
    );
    const slug = (payload.exam.title ?? job.storageKeysJson?.examFileName ?? 'prova')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60);

    return {
      fileName: `${slug || 'prova'}-v2.json`,
      payload,
    };
  }
}
