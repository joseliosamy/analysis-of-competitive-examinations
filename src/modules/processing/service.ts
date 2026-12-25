import 'server-only';
import { and, count, eq, gte } from 'drizzle-orm';
import { z } from 'zod';
import { AssessmentService } from '@/modules/assessment/service';
import {
  compactV2ImportSchema,
  type CompactV2ImportPayload,
} from '@/modules/imports/compact-v2-adapter';
import type { CategoryResolutionItem } from '@/modules/imports/contract';
import { ImportService } from '@/modules/imports/service';
import type { AppDatabase } from '@/server/db';
import {
  processingJobs,
  taxonomySuggestions,
  type AnswerInputMode,
  type OmrCropReferenceJson,
  type ProcessingJobRecord,
  type ProcessingStorageKeysJson,
} from '@/server/db/schema';
import { loadCanonicalTaxonomyCatalog } from '@/server/db/seeds/canonical-taxonomy';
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
  createGeminiPdfFallbackExtractor,
  type PdfVisionFallbackExtractor,
} from './gemini-pdf-extractor';
import {
  buildCanonicalV2ExportPayload,
  findReusableExamBySha256,
  persistExamSourceToQb,
  sha256Hex,
} from './qb-persistence';
import {
  type BoardHint,
  createExtractorWorkerClient,
  type ExtractorWorkerClient,
  type WorkerExamResponse,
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
  private readonly pdfVisionFallback: PdfVisionFallbackExtractor | null;
  private readonly usage: UsageTelemetryService;

  constructor(
    private readonly db: AppDatabase,
    deps?: {
      storage?: StorageProvider;
      worker?: ExtractorWorkerClient;
      classifier?: TaxonomyClassifier;
      pdfVisionFallback?: PdfVisionFallbackExtractor | null;
    },
  ) {
    this.storage = deps?.storage ?? getStorageProvider();
    this.worker = deps?.worker ?? createExtractorWorkerClient();
    this.classifier = deps?.classifier;
    this.pdfVisionFallback =
      deps && 'pdfVisionFallback' in deps
        ? (deps.pdfVisionFallback ?? null)
        : createGeminiPdfFallbackExtractor();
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
    const boardHint = (keys.boardHint as BoardHint | undefined) ?? 'AUTO';
    const reused = await findReusableExamBySha256(this.db, examSha256);
    let reusedExamSource = false;
    let detectedBoard: string =
      boardHint !== 'AUTO' ? boardHint : 'CEBRASPE';
    let detectedMode: 'TRUE_FALSE' | 'SINGLE_CHOICE' =
      boardHint === 'FGV' || boardHint === 'FCC' || boardHint === 'VUNESP'
        ? 'SINGLE_CHOICE'
        : 'TRUE_FALSE';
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
      }));
      if (reused.questions.some((q) => q.questionType === 'SINGLE_CHOICE')) {
        detectedMode = 'SINGLE_CHOICE';
      }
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

      const examStartMs = Date.now();
      let examRes: WorkerExamResponse;
      let workerExamError: unknown = null;
      try {
        examRes = await this.worker.extractExam(
          examBytes,
          keys.examFileName ?? 'exam.pdf',
          { boardHint },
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
          },
        });
      } catch (err) {
        workerExamError = err;
        examRes = {
          ok: false,
          questions: [],
          materials: [],
          missing_numbers: [],
          duplicated_numbers: [],
          warnings: [],
        };
      }

      if (examRes.questions.length === 0) {
        let fallbackError: string | null = null;
        if (this.pdfVisionFallback) {
          const quota = await this.usage.checkGeminiQuota();
          if (!quota.allowed) {
            await this.usage.recordEvent({
              provider: 'GEMINI',
              operation: 'EXTRACT_EXAM_FALLBACK',
              status: 'BLOCKED_BY_LIMIT',
              metadata: { jobId, reason: quota.reason },
            });
            fallbackError = `Não foi possível extrair texto legível pelo método convencional e o fallback por imagem foi pausado: ${quota.reason ?? 'limite diário atingido.'}`;
          } else {
            const fallbackStartMs = Date.now();
            try {
              const visionRes = await this.pdfVisionFallback.extractExam(
                examBytes,
                keys.examFileName ?? 'exam.pdf',
              );
              await this.usage.recordEvent({
                provider: 'GEMINI',
                operation: 'EXTRACT_EXAM_FALLBACK',
                status: 'SUCCESS',
                inputTokens: visionRes.inputTokens,
                outputTokens: visionRes.outputTokens,
                durationMs: Date.now() - fallbackStartMs,
                metadata: {
                  jobId,
                  model: visionRes.model,
                  questionsCount: visionRes.questions.length,
                  board: visionRes.board,
                },
              });
              examRes = visionRes;
              completedSteps.push('EXTRACTING_PDF_VISION_FALLBACK');
            } catch (visionErr) {
              await this.usage.recordEvent({
                provider: 'GEMINI',
                operation: 'EXTRACT_EXAM_FALLBACK',
                status: 'ERROR',
                durationMs: Date.now() - fallbackStartMs,
                metadata: {
                  jobId,
                  error: visionErr instanceof Error ? visionErr.message : String(visionErr),
                },
              });
              fallbackError =
                visionErr instanceof Error
                  ? `Não foi possível ler o PDF pelo método convencional nem via imagem (Gemini): ${visionErr.message}`
                  : 'Não foi possível ler o PDF pelo método convencional nem via imagem (Gemini).';
            }
          }
        }

        if (examRes.questions.length === 0) {
          const message =
            fallbackError ??
            (workerExamError instanceof Error && workerExamError.message.includes('texto legível')
              ? 'Não foi possível extrair texto legível deste PDF (o arquivo pode estar digitalizado ou com fontes codificadas/protegidas). Envie um PDF com texto selecionável ou use a aba "Importar JSON manualmente".'
              : workerExamError instanceof Error
                ? workerExamError.message
                : 'Não foi possível extrair texto legível deste PDF (o arquivo pode estar digitalizado ou com fontes codificadas/protegidas). Envie um PDF com texto selecionável ou use a aba "Importar JSON manualmente".');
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
      }

      if (examRes.board) detectedBoard = examRes.board;
      if (examRes.evaluation_mode === 'SINGLE_CHOICE') {
        detectedMode = 'SINGLE_CHOICE';
      } else if (examRes.evaluation_mode === 'TRUE_FALSE') {
        detectedMode = 'TRUE_FALSE';
      }
      extractedMaterials = examRes.materials;
      extractedReviewRequired = examRes.review_required ?? [];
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

        const keyStartMs = Date.now();
        const keyVersionType = keys.answerKeyVersionType ?? 'FINAL';
        let keyItems: Array<{ n: number; status: string; value: string | null }> = [];
        let keyWarnings: string[] = [];
        try {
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
            },
          );
          await this.usage.recordEvent({
            provider: 'RENDER',
            operation: 'EXTRACT_KEY',
            status: 'SUCCESS',
            durationMs: Date.now() - keyStartMs,
            metadata: { jobId, itemsCount: keyRes.items.length },
          });
          keyItems = keyRes.items;
          keyWarnings = keyRes.warnings;
        } catch (keyErr) {
          keyWarnings.push(
            keyErr instanceof Error
              ? `Falha ao ler gabarito pelo método convencional: ${keyErr.message}`
              : 'Falha ao ler gabarito pelo método convencional.',
          );
        }

        if (keyItems.length === 0 && this.pdfVisionFallback) {
          const quota = await this.usage.checkGeminiQuota();
          if (!quota.allowed) {
            await this.usage.recordEvent({
              provider: 'GEMINI',
              operation: 'EXTRACT_KEY_FALLBACK',
              status: 'BLOCKED_BY_LIMIT',
              metadata: { jobId, reason: quota.reason },
            });
            keyWarnings.push(
              `Fallback por imagem do gabarito pausado: ${quota.reason ?? 'limite diário atingido.'}`,
            );
          } else {
            const visionKeyStartMs = Date.now();
            try {
              const visionKeyRes = await this.pdfVisionFallback.extractKey(
                keyBytes,
                keys.answerKeyFileName ?? 'key.pdf',
                keyVersionType,
              );
              await this.usage.recordEvent({
                provider: 'GEMINI',
                operation: 'EXTRACT_KEY_FALLBACK',
                status: 'SUCCESS',
                inputTokens: visionKeyRes.inputTokens,
                outputTokens: visionKeyRes.outputTokens,
                durationMs: Date.now() - visionKeyStartMs,
                metadata: {
                  jobId,
                  model: visionKeyRes.model,
                  itemsCount: visionKeyRes.items.length,
                },
              });
              keyItems = visionKeyRes.items;
              keyWarnings = visionKeyRes.warnings;
              completedSteps.push('EXTRACTING_KEY_VISION_FALLBACK');
            } catch (visionKeyErr) {
              await this.usage.recordEvent({
                provider: 'GEMINI',
                operation: 'EXTRACT_KEY_FALLBACK',
                status: 'ERROR',
                durationMs: Date.now() - visionKeyStartMs,
                metadata: {
                  jobId,
                  error:
                    visionKeyErr instanceof Error
                      ? visionKeyErr.message
                      : String(visionKeyErr),
                },
              });
              keyWarnings.push(
                visionKeyErr instanceof Error
                  ? `Não foi possível ler o gabarito via imagem (Gemini): ${visionKeyErr.message}`
                  : 'Não foi possível ler o gabarito via imagem (Gemini).',
              );
            }
          }
        }

        for (const item of keyItems) {
          keyMap.set(item.n, { status: item.status, value: item.value });
        }
        completedSteps.push('EXTRACTING_KEY');
        warnings.push(...keyWarnings);
      }

      extractedQuestions = examRes.questions.map((q) => {
        const k = keyMap.get(q.n);
        return {
          n: q.n,
          questionType: q.t ?? detectedMode,
          statement: q.s,
          alternatives: q.a ?? null,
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
      await this.usage.recordEvent({
        provider: 'R2',
        operation: 'GET_OBJECT',
        metadata: { jobId, slot: 'omr' },
      });
      const omrStartMs = Date.now();
      const omrRes = await this.worker.extractOmr(
        sheetBytes,
        keys.answerSheetFileName ?? 'sheet.jpg',
        keys.answerSheetMimeType ?? 'image/jpeg',
        { boardHint, evaluationMode: detectedMode },
      );
      await this.usage.recordEvent({
        provider: 'RENDER',
        operation: 'EXTRACT_OMR',
        status: omrRes.omr_failed ? 'ERROR' : 'SUCCESS',
        durationMs: Date.now() - omrStartMs,
        metadata: { jobId, omrFailed: omrRes.omr_failed },
      });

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
      const parsed = parseAnswersText(keys.rawAnswersText, extractedQuestions.length, {
        questionType: detectedMode,
      });
      for (const item of parsed.items) {
        attemptsByNumber.set(item.n, { status: item.status, value: item.value });
      }
      warnings.push(...parsed.errors);
      completedSteps.push('TEXT_ANSWERS_PARSED');
    }

    // 3. Monta e valida rascunho canonico v2.0
    const defaultBoardLabel =
      detectedBoard === 'CEBRASPE'
        ? 'CESPE / CEBRASPE'
        : detectedBoard === 'GENERIC_MC'
          ? null
          : detectedBoard;
    const defaultScoring =
      detectedMode === 'SINGLE_CHOICE'
        ? {
            correct: 1,
            wrong: 0,
            blank: 0,
            void_policy: 'EXCLUDE_FROM_TOTAL',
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
        title: keys.examFileName?.replace(/\.pdf$/i, '') ?? 'Prova processada',
        institution: null,
        contest: null,
        board: defaultBoardLabel,
        year: null,
        exam_date: null,
        positions: [],
        evaluation_mode: detectedMode,
        scoring: defaultScoring,
      },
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
      await this.usage.recordEvent({
        provider: 'GEMINI',
        operation: 'CACHE_HIT',
        status: 'SUCCESS',
        metadata: { jobId, examFileSha256: examSha256 },
      });
    } else {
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
      }

      if (activeClassifier) {
        classifierProvider = activeClassifier.providerName;
        classifierModel = activeClassifier.modelName;
        completedSteps.push('CLASSIFYING');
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
          ...(batchesDone !== undefined ? { batchesDone } : {}),
          ...(batchesTotal !== undefined ? { batchesTotal } : {}),
          classifierProvider,
          classifierModel,
          classifiedCount,
          classifierError,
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
    const preview = await importService.previewImport(userId, {
      rawJsonText: JSON.stringify(safeDraft),
      inputMethod: 'FILE_UPLOAD',
      fileName: job.storageKeysJson?.examFileName ?? 'processamento-v2.json',
    });

    if (!preview.previewBatchId || preview.blockingErrorCount > 0) {
      const firstError = preview.issues.find((i) => i.severity === 'ERROR')?.message;
      throw new Error(
        firstError ?? 'Foram encontrados erros no rascunho que impedem confirmar a prova.',
      );
    }

    const categoryResolutions: Record<string, CategoryResolutionItem> = {};
    for (const c of preview.unknownCategories) {
      categoryResolutions[c.pathKey] = { action: 'CREATE_CATEGORY' };
    }

    const commitRes = await importService.commitImport(userId, {
      previewBatchId: preview.previewBatchId,
      categoryResolutions,
      allowWarnings: true,
      overrideDuplicateHash: true,
    });

    if (!job.reusedExamSource) {
      const keyVersionType =
        job.storageKeysJson?.answerKeyVersionType === 'PROVISIONAL' ? 'PRELIMINARY' : 'FINAL';
      await persistExamSourceToQb(this.db, {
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
    }

    const assessmentService = new AssessmentService(this.db);
    await assessmentService.concludeExamEvaluation(userId, commitRes.examId);

    const sheetKey = job.storageKeysJson?.answerSheetKey ?? null;
    await this.db
      .update(processingJobs)
      .set({
        status: 'COMMITTED',
        examId: commitRes.examId,
        draftPayloadJson: safeDraft as unknown as Record<string, unknown>,
        progressJson: {
          stage: 'COMMITTED',
          completedSteps: [
            ...(job.progressJson?.completedSteps ?? []),
            'COMMITTED',
          ],
          message: 'Prova importada e resultado calculado com sucesso.',
        },
        updatedAt: new Date(),
      })
      .where(eq(processingJobs.id, jobId));

    let answerSheetDeleted = false;
    if (sheetKey) {
      try {
        await this.storage.deleteObject(sheetKey);
        answerSheetDeleted = true;
        await this.usage.recordEvent({
          provider: 'R2',
          operation: 'DELETE_OBJECT',
          status: 'SUCCESS',
          metadata: { jobId, slot: 'omr' },
        });
      } catch {
        answerSheetDeleted = false;
      }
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
