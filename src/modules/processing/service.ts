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
import { hasReviewedExamQuestion, inferExamOptionKeys, PENDING_EXAM_STATEMENT } from './exam-gap-review';
import {
  type AnswersRecoveryProvider,
  createGeminiAnswersRecoveryProvider,
} from './answers-recovery';
import {
  createGeminiGapRecoveryProvider,
  findGapExcerpt,
  type GapRecoveryProvider,
  groupGapWindowsIntoBatches,
  verifyGapRecovery,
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
  type BrowserExtractionPayload,
  browserExtractionPayloadSchema,
  validateBrowserExtractionForServerAcceptance,
} from './browser-extraction-contract';
import { loadReusableCatalogExamById } from './catalog-matcher';
import {
  type CorrectionDoubtItem,
  detectCorrectionDoubts,
} from './doubt-detector';
import { LatencyTracker } from './latency-tracker';
import { evaluateDraftWithAssessmentEngine } from './score-evaluator';
import {
  type AiScoringRuleProvider,
  resolveExamScoringRule,
} from './scoring-rules-service';
import { AI_DAILY_QUOTA_EXHAUSTED_MESSAGE } from '@/modules/usage/types';
import {
  type BoardHint,
  createExtractorWorkerClient,
  type ExtractionDiagnosticsDto,
  type ExtractorWorkerClient,
  type WorkerExamResponse,
  type WorkerKeyResponse,
  type WorkerOmrResponse,
  WorkerExtractionError,
} from './worker-client';

const JOB_QUOTA_MAX_PER_HOUR = 15;

// Lock em memoria por jobId para garantir idempotencia em commits concorrentes
const activeCommitLocks = new Map<string, Promise<{ examId: string; alreadyCommitted: boolean; answerSheetDeleted: boolean }>>();

export class AiQuotaExhaustedError extends Error {
  readonly errorCode = 'AI_DAILY_QUOTA_EXHAUSTED' as const;
  readonly statusCode = 429 as const;

  constructor(message: string = AI_DAILY_QUOTA_EXHAUSTED_MESSAGE) {
    super(message);
    this.name = 'AiQuotaExhaustedError';
  }
}

export const createProcessingJobSchema = z
  .object({
    answerInputMode: z.enum(['OMR', 'TEXT', 'MANUAL']).default('MANUAL'),
    answerKeyVersionType: z.enum(['FINAL', 'PROVISIONAL']).default('FINAL'),
    boardHint: z.enum(['AUTO', 'CEBRASPE', 'FGV', 'FCC', 'VUNESP']).default('AUTO'),
    catalogExamId: z.string().uuid().optional(),
    catalogBookletCode: z.string().trim().min(1).max(60).optional(),
    examSha256: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
    earlyMetadata: z
      .object({
        questionCount: z.number().int().min(1).max(300),
        evaluationMode: z.enum(['TRUE_FALSE', 'SINGLE_CHOICE']),
        board: z.string().trim().nullable().optional(),
        title: z.string().trim().nullable().optional(),
        bookletCode: z.string().trim().nullable().optional(),
      })
      .optional(),
    examFile: z
      .object({
        fileName: z.string().trim().min(1),
        mimeType: z.string().trim().min(1),
        sizeBytes: z.number().int().positive().optional(),
      })
      .optional(),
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
  })
  .refine((val) => Boolean(val.examFile || val.catalogExamId), {
    message: 'Informe o PDF do caderno de prova ou selecione uma prova do catálogo.',
    path: ['examFile'],
  });

export const startJobOptionsSchema = z.object({
  fastScoreMode: z.boolean().optional(),
  deferClassification: z.boolean().optional(),
  parallelExtraction: z.boolean().optional(),
  attemptEpoch: z.number().int().positive().optional(),
  handoffReason: z.string().trim().max(300).nullable().optional(),
  browserExtraction: browserExtractionPayloadSchema.optional(),
});

export type StartJobOptions = z.infer<typeof startJobOptionsSchema>;

export const resolveDoubtsSchema = z.object({
  resolutions: z
    .array(
      z.object({
        doubtId: z.string().trim().min(1),
        questionNumber: z.number().int().positive().nullable().optional(),
        target: z.enum(['USER_ANSWER', 'OFFICIAL_KEY', 'BOOKLET', 'SCORING_RULE']),
        status: z.string().trim().min(1).optional(),
        value: z.string().nullable().optional(),
      }),
    )
    .min(1)
    .max(300),
});

export type ResolveDoubtsInput = z.infer<typeof resolveDoubtsSchema>;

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
  private readonly aiScoringRuleProvider: AiScoringRuleProvider | null;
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
      aiScoringRuleProvider?: AiScoringRuleProvider | null;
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
    this.aiScoringRuleProvider =
      deps && 'aiScoringRuleProvider' in deps ? (deps.aiScoringRuleProvider ?? null) : null;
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

    if (input.examFile) {
      validateUploadMetadata({ slot: 'exam', ...input.examFile });
    }
    if (input.answerKeyFile) {
      validateUploadMetadata({ slot: 'key', ...input.answerKeyFile });
    }
    if (input.answerSheetFile) {
      validateUploadMetadata({ slot: 'omr', ...input.answerSheetFile });
    }

    // Se selecionou prova do catalogo, ja extrai metadados iniciais para liberar o cartao imediatamente
    let resolvedEarlyMeta = input.earlyMetadata ?? null;
    if (input.catalogExamId && !resolvedEarlyMeta) {
      const catBundle = await loadReusableCatalogExamById(
        this.db,
        input.catalogExamId,
        input.catalogBookletCode ?? null,
      );
      if (catBundle) {
        const evalMode: 'TRUE_FALSE' | 'SINGLE_CHOICE' = catBundle.questions.some(
          (q) => q.questionType === 'SINGLE_CHOICE',
        )
          ? 'SINGLE_CHOICE'
          : 'TRUE_FALSE';
        resolvedEarlyMeta = {
          questionCount: catBundle.questions.length,
          evaluationMode: evalMode,
          board: catBundle.metadata.banca,
          title: catBundle.metadata.titulo,
          bookletCode: catBundle.metadata.caderno,
        };
      }
    }

    const [created] = await this.db
      .insert(processingJobs)
      .values({
        userId,
        status: 'UPLOADED',
        answerInputMode: input.answerInputMode,
        examFileSha256: input.examSha256 ?? null,
        progressJson: {
          stage: 'UPLOADED',
          completedSteps: [],
          attemptEpoch: 1,
          ...(resolvedEarlyMeta ? { earlyMetadata: resolvedEarlyMeta } : {}),
        },
      })
      .returning();

    const jobId = created!.id;
    const storageKeys: ProcessingStorageKeysJson = {
      examFileName: input.examFile?.fileName ?? (resolvedEarlyMeta?.title ? `${resolvedEarlyMeta.title}.pdf` : null),
      examMimeType: input.examFile?.mimeType ?? null,
      examPdfKey: input.examFile ? buildJobStorageKey(jobId, 'exam', input.examFile.fileName) : null,
      catalogExamId: input.catalogExamId ?? null,
      catalogBookletCode: input.catalogBookletCode ?? null,
      rawAnswersText: input.rawAnswersText ?? null,
      answerKeyVersionType: input.answerKeyVersionType,
      boardHint: input.boardHint,
      evaluationMode:
        resolvedEarlyMeta?.evaluationMode ??
        (input.boardHint === 'FGV' || input.boardHint === 'FCC' || input.boardHint === 'VUNESP'
          ? 'SINGLE_CHOICE'
          : input.boardHint === 'CEBRASPE'
            ? 'TRUE_FALSE'
            : null),
    };

    const uploadUrls: Record<string, unknown> = {};
    if (input.examFile && storageKeys.examPdfKey) {
      uploadUrls.exam = await this.storage.createPresignedUploadUrl({
        key: storageKeys.examPdfKey,
        contentType: input.examFile.mimeType,
      });
      await this.usage.recordEvent({
        provider: 'R2',
        operation: 'PUT_OBJECT',
        bytesDelta: input.examFile.sizeBytes ?? null,
        metadata: { jobId, slot: 'exam', storageProvider: this.storage.providerName },
      });
    }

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

  async startJob(
    userId: string,
    jobId: string,
    rawOptions?: StartJobOptions,
  ): Promise<ProcessingJobRecord> {
    const options = rawOptions ? startJobOptionsSchema.parse(rawOptions) : {};
    const fastScoreMode = Boolean(options.fastScoreMode);
    const deferClassification = options.deferClassification ?? fastScoreMode;
    const parallelExtraction = options.parallelExtraction ?? fastScoreMode;
    const tracker = new LatencyTracker();

    const job = await this.getJobForUser(userId, jobId);
    if (!job) {
      throw new Error('Job de processamento não encontrado.');
    }

    const keys = job.storageKeysJson ?? {};
    if (keys.answersSubmittedAtIso) {
      const parsedTs = Date.parse(keys.answersSubmittedAtIso);
      if (Number.isFinite(parsedTs)) {
        tracker.markAnswersSubmitted(parsedTs);
      }
    }
    const attemptEpoch =
      options.attemptEpoch ?? Number(job.progressJson?.attemptEpoch ?? 0) + 1;
    let handoffReason: string | null = options.handoffReason ?? null;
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
      subOptions?: { markPreviousDone?: boolean; replacePrefix?: string },
    ) => {
      const s = stepsState[step];
      const markPreviousDone = subOptions?.markPreviousDone ?? true;
      s.status = 'RUNNING';
      s.current_detail = label;
      if (subOptions?.replacePrefix) {
        const existingIdx = s.substeps.findIndex((sub) =>
          sub.label.startsWith(subOptions.replacePrefix!),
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

    const hasCatalogId = Boolean(keys.catalogExamId);
    if (!keys.examPdfKey && !hasCatalogId && !options.browserExtraction) {
      throw new Error('Arquivo do caderno de prova não informado.');
    }

    // Leituras de storage em paralelo (zero waterfall)
    const [examBytes, keyBytes, preloadedSheetBytes] = await tracker.measure('receiveMs', () =>
      Promise.all([
        keys.examPdfKey
          ? this.storage.getObject(keys.examPdfKey)
          : Promise.resolve(null as Buffer | null),
        keys.answerKeyPdfKey
          ? this.storage
              .exists(keys.answerKeyPdfKey)
              .then((ex) => (ex ? this.storage.getObject(keys.answerKeyPdfKey!) : null))
          : Promise.resolve(null as Buffer | null),
        job.answerInputMode === 'OMR' && keys.answerSheetKey
          ? this.storage
              .exists(keys.answerSheetKey)
              .then((ex) => (ex ? this.storage.getObject(keys.answerSheetKey!) : null))
          : Promise.resolve(null as Buffer | null),
      ]),
    );

    const examSha256 = examBytes
      ? sha256Hex(examBytes)
      : (options.browserExtraction?.examSha256 ?? job.examFileSha256 ?? null);
    const keySha256 = keyBytes
      ? sha256Hex(keyBytes)
      : (options.browserExtraction?.keySha256 ?? job.keyFileSha256 ?? null);

    // 1. Identificacao segura: selecao direta no catalogo OU correspondencia exata via SHA-256
    const boardHint = (keys.boardHint as BoardHint | undefined) ?? 'AUTO';
    const reused = await tracker.measure('identifyMs', async () => {
      if (keys.catalogExamId) {
        const byCatalog = await loadReusableCatalogExamById(
          this.db,
          keys.catalogExamId,
          keys.catalogBookletCode ?? null,
        );
        if (byCatalog) return byCatalog;
      }
      if (examSha256) {
        return findReusableExamBySha256(this.db, examSha256);
      }
      return null;
    });

    let reusedExamSource = false;
    let detectedBoard: string = boardHint !== 'AUTO' ? boardHint : 'CEBRASPE';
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
    let examGapWindows: NonNullable<WorkerExamResponse['gap_windows']> = [];
    const pendingExamDoubts: CorrectionDoubtItem[] = [];
    let gapDiagnostics: ExtractionDiagnosticsDto | undefined;
    let extractedReviewRequired: number[] = [];
    let coverTextForRules = '';
    let preExtractedOmrRes: WorkerOmrResponse | null = null;
    const omrConfidencesByQuestion = new Map<number, number>();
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

    // Avalia se extracao no navegador pode ser aceita com seguranca pelo servidor (Decisoes 16-18)
    let acceptedBrowserExtraction: BrowserExtractionPayload | null = null;
    if (!reused && options.browserExtraction) {
      const browserCheck = validateBrowserExtractionForServerAcceptance(options.browserExtraction, {
        expectKeyItems: Boolean(keyBytes && !options.browserExtraction.keyItems),
      });
      if (browserCheck.accepted) {
        acceptedBrowserExtraction = options.browserExtraction;
        tracker.setExecutionPath('BROWSER', null);
      } else {
        handoffReason = browserCheck.reason ?? 'Transferido para o extrator do servidor.';
        tracker.setExecutionPath('HYBRID_HANDOFF', handoffReason);
      }
    }

    if (reused) {
      reusedExamSource = true;
      tracker.setExecutionPath('CATALOG_REUSE', null);
      extractedQuestions = reused.questions.map((q) => ({
        ...q,
        questionType: q.questionType || 'TRUE_FALSE',
        ...(q.alternatives ? { alternatives: q.alternatives } : {}),
      }));
      if (reused.questions.some((q) => q.questionType === 'SINGLE_CHOICE')) {
        detectedMode = 'SINGLE_CHOICE';
      }
      if (reused.metadata) {
        if (reused.metadata.banca) detectedBoard = reused.metadata.banca;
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

      // Decisao 10: se o usuario enviou um gabarito diferente do salvo, usa o gabarito enviado nesta correcao!
      if (keyBytes) {
        setStepSubstep('EXTRACT_KEY', 'Lendo gabarito específico enviado pelo usuário...');
        const keyOcrQuota = await this.usage.checkOcrSpaceQuota();
        const keyVersionType = keys.answerKeyVersionType ?? 'FINAL';
        const customKeyRes = await tracker.measure('extractKeyMs', () =>
          this.worker.extractKey(keyBytes, keys.answerKeyFileName ?? 'key.pdf', {
            boardHint,
            versionType: keyVersionType,
            preferredBooklet: extractedMetadata.caderno ?? null,
            asyncMode: !fastScoreMode,
            allowOcr: keyOcrQuota.allowed,
          }),
        );
        if (customKeyRes.ocr_applied) tracker.setOcrApplied(true);
        if (customKeyRes.detected_booklets && Object.keys(customKeyRes.detected_booklets).length > 0) {
          detectedBooklets = customKeyRes.detected_booklets;
        }
        if (customKeyRes.selected_booklet) {
          selectedBooklet = customKeyRes.selected_booklet;
        }
        const customKeyMap = new Map<number, { status: string; value: string | null }>();
        for (const item of customKeyRes.items) {
          if (!customKeyMap.has(item.n)) {
            customKeyMap.set(item.n, { status: item.status, value: item.value });
          }
        }
        extractedQuestions = extractedQuestions.map((q) => {
          const override = customKeyMap.get(q.n);
          return override
            ? { ...q, officialStatus: override.status, officialValue: override.value }
            : q;
        });
        completeStep(
          'EXTRACT_KEY',
          `Gabarito enviado aplicado (${customKeyMap.size} itens)`,
        );
        completedSteps.push('EXTRACTING_KEY');
      } else {
        completeStep('EXTRACT_KEY', 'Gabarito reaproveitado da base');
      }
    } else if (acceptedBrowserExtraction) {
      // Caminho rapido no aparelho do usuario (revalidado pelo servidor)
      if (acceptedBrowserExtraction.board) detectedBoard = acceptedBrowserExtraction.board;
      detectedMode = acceptedBrowserExtraction.evaluationMode;
      coverTextForRules = acceptedBrowserExtraction.coverText ?? '';
      if (acceptedBrowserExtraction.metadata) {
        extractedMetadata = {
          ...extractedMetadata,
          titulo: acceptedBrowserExtraction.metadata.titulo ?? undefined,
          orgao: acceptedBrowserExtraction.metadata.orgao ?? undefined,
          banca: acceptedBrowserExtraction.metadata.banca ?? undefined,
          ano: acceptedBrowserExtraction.metadata.ano ?? undefined,
          cargo: acceptedBrowserExtraction.metadata.cargo ?? undefined,
          caderno: acceptedBrowserExtraction.metadata.caderno ?? undefined,
          expected_questions_from_cover:
            acceptedBrowserExtraction.metadata.expected_questions_from_cover ?? undefined,
        };
      }
      const keyMapFromBrowser = new Map<number, { status: string; value: string | null }>();
      for (const k of acceptedBrowserExtraction.keyItems ?? []) {
        keyMapFromBrowser.set(k.n, { status: k.status, value: k.value });
      }
      // Se o navegador leu o caderno mas o gabarito ainda precisa do extrator, le gabarito no servidor
      if (keyBytes && keyMapFromBrowser.size === 0) {
        const keyOcrQuota = await this.usage.checkOcrSpaceQuota();
        const srvKeyRes = await tracker.measure('extractKeyMs', () =>
          this.worker.extractKey(keyBytes, keys.answerKeyFileName ?? 'key.pdf', {
            boardHint,
            versionType: keys.answerKeyVersionType ?? 'FINAL',
            preferredBooklet: extractedMetadata.caderno ?? null,
            asyncMode: false,
            allowOcr: keyOcrQuota.allowed,
          }),
        );
        for (const item of srvKeyRes.items) {
          keyMapFromBrowser.set(item.n, { status: item.status, value: item.value });
        }
        if (srvKeyRes.detected_booklets && Object.keys(srvKeyRes.detected_booklets).length > 0) {
          detectedBooklets = srvKeyRes.detected_booklets;
        }
        if (srvKeyRes.selected_booklet) selectedBooklet = srvKeyRes.selected_booklet;
      }
      extractedQuestions = acceptedBrowserExtraction.questions.map((q) => {
        const k = keyMapFromBrowser.get(q.n);
        return {
          n: q.n,
          questionType: q.t ?? detectedMode,
          statement: q.s,
          alternatives: q.a ?? null,
          pages: q.p,
          materialRefs: q.m,
          officialStatus: k ? k.status : 'UNKNOWN',
          officialValue: k ? k.value : null,
        };
      });
      if (typeof acceptedBrowserExtraction.durationMs === 'number') {
        tracker.recordDuration('extractExamMs', acceptedBrowserExtraction.durationMs);
      }
      completeStep('EXTRACT_EXAM', `${extractedQuestions.length} questões lidas no navegador`);
      completeStep(
        'EXTRACT_KEY',
        keyMapFromBrowser.size > 0
          ? `Gabarito lido (${keyMapFromBrowser.size} itens)`
          : 'Sem arquivo de gabarito',
      );
      completedSteps.push('EXTRACTING_PDF');
      if (keyMapFromBrowser.size > 0) completedSteps.push('EXTRACTING_KEY');
    } else {
      if (!examBytes) {
        throw new Error('Arquivo do caderno de prova não encontrado no armazenamento.');
      }
      if (!handoffReason) {
        tracker.setExecutionPath('SERVER', null);
      }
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
            attemptEpoch,
            executionPath: handoffReason ? 'HYBRID_HANDOFF' : 'SERVER',
            handoffReason,
            message: handoffReason
              ? `Transferido para o servidor (${handoffReason})`
              : 'Verificando camada de texto do PDF...',
          },
          updatedAt: new Date(),
        })
        .where(eq(processingJobs.id, jobId));

      const examStartMs = Date.now();
      const examOcrQuota = await this.usage.checkOcrSpaceQuota();
      const keyVersionType = keys.answerKeyVersionType ?? 'FINAL';

      // Em fastScoreMode / parallelExtraction, inicia leitura de gabarito e OMR em PARALELO com o caderno!
      let parallelKeyPromise: Promise<WorkerKeyResponse | null> | null = null;
      let parallelOmrPromise: Promise<WorkerOmrResponse | null> | null = null;
      if (parallelExtraction) {
        if (keyBytes) {
          setStepSubstep('EXTRACT_KEY', 'Lendo gabarito em paralelo...');
          parallelKeyPromise = tracker
            .measure('extractKeyMs', () =>
              this.worker.extractKey(keyBytes, keys.answerKeyFileName ?? 'key.pdf', {
                boardHint,
                versionType: keyVersionType,
                asyncMode: false,
                allowOcr: examOcrQuota.allowed,
              }),
            )
            .catch(() => null);
        }
        if (job.answerInputMode === 'OMR' && preloadedSheetBytes) {
          setStepSubstep('EXTRACT_ANSWERS', 'Lendo folha de respostas em paralelo...');
          parallelOmrPromise = tracker
            .measure('extractAnswersMs', () =>
              this.worker.extractOmr(
                preloadedSheetBytes,
                keys.answerSheetFileName ?? 'sheet.jpg',
                keys.answerSheetMimeType ?? 'image/jpeg',
                { boardHint, evaluationMode: detectedMode, allowOcr: examOcrQuota.allowed },
              ),
            )
            .catch(() => null);
        }
      }

      let examRes: WorkerExamResponse;
      try {
        examRes = await tracker.measure('extractExamMs', () =>
          this.worker.extractExam(examBytes, keys.examFileName ?? 'exam.pdf', {
            boardHint,
            asyncMode: !fastScoreMode,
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
                    attemptEpoch,
                    ocrApplied: isOcr,
                    ocrPage: progress.page || undefined,
                    ocrTotalPages: progress.totalPages || undefined,
                    message: detail,
                  },
                  updatedAt: new Date(),
                })
                .where(eq(processingJobs.id, jobId));
            },
          }),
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

      const optionKeys = detectedMode === 'SINGLE_CHOICE'
        ? inferExamOptionKeys(extractedQuestions)
        : [];
      const missingSet = new Set(missingNumbers);
      const filteredWindows = examGapWindows
        .map((w) => ({ ...w, missing_numbers: w.missing_numbers.filter((n) => missingSet.has(n)) }))
        .filter((w) => w.missing_numbers.length > 0 && w.text_window.trim().length > 0);
      let sentWindows = 0;
      let quotaBlocked = false;

      if (
        expectedTotal > 0 &&
        missingNumbers.length > 0 &&
        filteredWindows.length > 0 &&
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

        const batches = groupGapWindowsIntoBatches(filteredWindows, 5);
        const existingNumbers = new Set(extractedQuestions.map((q) => q.n));

        for (const batch of batches) {
          const totalChars = batch.windows.reduce((acc, w) => acc + w.text_window.length, 0);
          const quota = await this.usage.checkGeminiQuota();
          if (!quota.allowed) {
            quotaBlocked = true;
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
          sentWindows += batch.windows.length;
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
              if (!batch.missingNumbers.includes(rq.n) || existingNumbers.has(rq.n)) continue;
              const verified = verifyGapRecovery(rq, batch.windows, detectedMode, optionKeys);
              if (!verified) {
                gapRecoveryWarnings.push(
                  'A questão #' + rq.n + ' precisa ser conferida com o caderno original.',
                );
                continue;
              }
              extractedQuestions.push({
                n: rq.n,
                questionType: rq.questionType,
                statement: rq.statement,
                alternatives: rq.alternatives,
                pages: verified.pages,
                materialRefs: [],
                officialStatus: 'UNKNOWN',
                officialValue: null,
                recoveredByAi: true,
              });
              existingNumbers.add(rq.n);
              recoveredByAiCount += 1;
              recoveredNums.push(rq.n);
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
        const message = `Extração incompleta: foram capturadas ${extractedQuestions.length} de ${expectedTotal} questões (faltando: ${previewMissing || 'verifique numeração'}${suffix})${recoveryNote} Confira as questões pendentes no caderno original.`;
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
            windows_sent: sentWindows,
            status: quotaBlocked
              ? 'QUOTA_BLOCKED'
              : sentWindows > 0
                ? 'ATTEMPTED'
                : filteredWindows.length > 0
                  ? 'NOT_CONFIGURED'
                  : 'NO_SOURCE',
            window_details: gapRecoveryWindowDetails,
          },
          ...(fallbackModelUsed ? { fallback_model_used: fallbackModelUsed } : {}),
        };
        // Preserva um rascunho em cadernos OCR com formato de resposta conhecido.
        // Os campos vazios são revisáveis e bloqueiam nota final, exportação e confirmação.
        if (
          !quotaBlocked &&
          examOcrApplied &&
          expectedTotal <= 300 &&
          (detectedMode === 'TRUE_FALSE' || optionKeys.length > 0)
        ) {
          gapDiagnostics = incompleteDiagnostics;
          warnings.push(message);
          for (const n of missingNumbers) {
            const pages = [...new Set(filteredWindows.flatMap((w) =>
              w.missing_numbers.includes(n) ? w.pages ?? [] : [],
            ))].sort((a, b) => a - b);
            const pageHint = pages.length ? ' Confira nas páginas ' + pages.join(', ') + ' do PDF.' : '';
            extractedQuestions.push({
              n,
              questionType: detectedMode,
              statement: PENDING_EXAM_STATEMENT,
              alternatives: detectedMode === 'SINGLE_CHOICE' ? optionKeys.map((key) => [key, null]) : null,
              pages,
              materialRefs: [],
              officialStatus: 'UNKNOWN',
              officialValue: null,
            });
            pendingExamDoubts.push({
              id: 'missing-exam-' + n,
              questionNumber: n,
              kind: 'MISSING_QUESTION_NUMBER',
              reason: 'A extração não encontrou o texto desta questão.' + pageHint,
              excerpt: findGapExcerpt(n, filteredWindows),
              suggestedValue: null,
              validOptions: optionKeys,
              resolved: false,
              resolvedBy: null,
              requiresHumanReview: true,
              affectsScore: true,
            });
            extractedReviewRequired.push(n);
          }
          extractedQuestions.sort((a, b) => a.n - b.n);
        } else {
          failStep('EXTRACT_EXAM', message);
          warnings.push(message);
          const failureMessage = quotaBlocked ? AI_DAILY_QUOTA_EXHAUSTED_MESSAGE : message;
          await this.db
            .update(processingJobs)
            .set({
              status: 'FAILED',
              examFileSha256: examSha256,
              keyFileSha256: keySha256,
              errorLog: failureMessage,
              warningsJson: warnings,
              progressJson: {
                stage: 'FAILED',
                completedSteps,
                steps: stepsState,
                diagnostics: incompleteDiagnostics,
                message: failureMessage,
                ...(quotaBlocked ? { errorCode: 'AI_DAILY_QUOTA_EXHAUSTED' } : {}),
              },
              updatedAt: new Date(),
            })
            .where(eq(processingJobs.id, jobId));
          if (quotaBlocked) throw new AiQuotaExhaustedError();
          throw new WorkerExtractionError(message, {
            diagnostics: incompleteDiagnostics,
            statusCode: 422,
          });
        }
      }

      // Etapa 1 concluida 100% ANTES de abrir a Etapa 2
      completeStep(
        'EXTRACT_EXAM',
        pendingExamDoubts.length > 0
          ? 'Leitura parcial (' + pendingExamDoubts.length + ' questões para conferir)'
          : recoveredByAiCount > 0
            ? `${extractedQuestions.length} questões (${recoveredByAiCount} recuperadas com IA)`
          : `${extractedQuestions.length} questões extraídas`,
      );
      completedSteps.push('EXTRACTING_PDF');

      if (examRes.ocr_applied) tracker.setOcrApplied(true);
      coverTextForRules = String(examRes.diagnostics?.text_sample ?? '');
      // Publica earlyMetadata imediatamente para liberar o cartao-resposta digital na interface!
      const earlyMetaNow = {
        questionCount: extractedQuestions.length,
        evaluationMode: detectedMode,
        board: detectedBoard,
        title: extractedMetadata.titulo ?? null,
        bookletCode: extractedMetadata.caderno ?? null,
      };
      if (fastScoreMode && earlyMetaNow.questionCount > 0) {
        tracker.markCardOpen();
        await this.db
          .update(processingJobs)
          .set({
            progressJson: {
              stage: 'EXTRACTING_PDF',
              completedSteps,
              steps: stepsState,
              attemptEpoch,
              earlyMetadata: earlyMetaNow,
              message: `${earlyMetaNow.questionCount} questões detectadas — cartão liberado.`,
            },
            updatedAt: new Date(),
          })
          .where(eq(processingJobs.id, jobId));
      }

      if (parallelOmrPromise) {
        preExtractedOmrRes = await parallelOmrPromise;
      }

      // ETAPA 2: GABARITO OFICIAL (reaproveita resultado paralelo quando ativo + fallback IA KEY_RECOVERY)
      const keyMap = new Map<number, { status: string; value: string | null }>();
      if (keyBytes) {
        const keyStartMs = Date.now();
        let keyRes: WorkerKeyResponse | null = parallelKeyPromise ? await parallelKeyPromise : null;
        if (!keyRes) {
          setStepSubstep('EXTRACT_KEY', 'Analisando PDF do gabarito...');
          await this.db
            .update(processingJobs)
            .set({
              status: 'EXTRACTING_KEY',
              progressJson: {
                stage: 'EXTRACTING_KEY',
                completedSteps,
                steps: stepsState,
                attemptEpoch,
                earlyMetadata: earlyMetaNow,
                message: 'Analisando PDF do gabarito...',
              },
              updatedAt: new Date(),
            })
            .where(eq(processingJobs.id, jobId));

          const keyOcrQuota = await this.usage.checkOcrSpaceQuota();
          keyRes = await tracker.measure('extractKeyMs', () =>
            this.worker.extractKey(keyBytes, keys.answerKeyFileName ?? 'key.pdf', {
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
              asyncMode: !fastScoreMode,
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
                      attemptEpoch,
                      ocrApplied: isOcr,
                      ocrPage: progress.page || undefined,
                      ocrTotalPages: progress.totalPages || undefined,
                      message: detail,
                    },
                    updatedAt: new Date(),
                  })
                  .where(eq(processingJobs.id, jobId));
              },
            }),
          );
        }
        if (keyRes.ocr_applied) tracker.setOcrApplied(true);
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
        // Reconciliacao em 0ms: se o gabarito leu em paralelo antes do caderno da capa, seleciona o caderno exato agora
        if (detectedBooklets && extractedMetadata.caderno) {
          const coverNorm = extractedMetadata.caderno.toLowerCase();
          const matchedKey = Object.keys(detectedBooklets).find(
            (b) => b.toLowerCase().includes(coverNorm) || coverNorm.includes(b.toLowerCase()),
          );
          if (matchedKey && matchedKey !== selectedBooklet) {
            selectedBooklet = matchedKey;
            const bookletRows = detectedBooklets[matchedKey] ?? [];
            for (const row of bookletRows) {
              const ans = String(row.answer ?? '').trim().toUpperCase();
              if (!ans) continue;
              if (ans === 'ANULADA' || ans === 'X' || ans === '*' || ans === 'VOID') {
                keyMap.set(row.n, { status: 'VOID', value: null });
              } else {
                keyMap.set(row.n, { status: keyVersionType, value: ans });
              }
            }
          }
        }
        if (keyMap.size === 0) {
          for (const item of keyRes.items) {
            if (!keyMap.has(item.n)) {
              keyMap.set(item.n, { status: item.status, value: item.value });
            }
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

      const sheetBytes =
        preloadedSheetBytes ?? (await this.storage.getObject(keys.answerSheetKey));
      await this.usage.recordEvent({
        provider: 'R2',
        operation: 'GET_OBJECT',
        metadata: { jobId, slot: 'omr' },
      });
      const omrOcrQuota = await this.usage.checkOcrSpaceQuota();
      const omrStartMs = Date.now();
      const omrRes =
        preExtractedOmrRes ??
        (await tracker.measure('extractAnswersMs', () =>
          this.worker.extractOmr(
            sheetBytes,
            keys.answerSheetFileName ?? 'sheet.jpg',
            keys.answerSheetMimeType ?? 'image/jpeg',
            { boardHint, evaluationMode: detectedMode, allowOcr: omrOcrQuota.allowed },
          ),
        ));
      if (omrRes.ocr_applied) tracker.setOcrApplied(true);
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
        if (typeof item.confidence === 'number') {
          omrConfidencesByQuestion.set(item.n, item.confidence);
        }
        if (item.status === 'ANSWERED' || item.status === 'BLANK') {
          attemptsByNumber.set(item.n, { status: item.status, value: item.value });
        } else if (item.status === 'UNREADABLE') {
          // Resposta duvidosa permanece pendente/ilegivel — nunca confundida com BLANK (Decisao 21)
          attemptsByNumber.set(item.n, { status: 'UNREADABLE', value: null });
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

    // Rele eventuais marcacoes antecipadas enviadas pelo usuario no cartao enquanto a leitura ocorria (Decisoes 2, 5, 6)
    const latestJobSnap = await this.getJobForUser(userId, jobId);
    const earlySubmitted = latestJobSnap?.storageKeysJson?.earlySubmittedAnswers ?? null;
    if (latestJobSnap?.storageKeysJson?.answersSubmittedAtIso) {
      const ts = Date.parse(latestJobSnap.storageKeysJson.answersSubmittedAtIso);
      if (Number.isFinite(ts)) tracker.markAnswersSubmitted(ts);
    }
    if (Array.isArray(earlySubmitted) && earlySubmitted.length > 0) {
      for (const item of earlySubmitted) {
        attemptsByNumber.set(item.n, {
          status: item.status,
          value: item.status === 'ANSWERED' ? item.value : null,
        });
      }
      completeStep('EXTRACT_ANSWERS', `${earlySubmitted.length} marcações do cartão aplicadas`);
    }

    // 3. Resolve regra de pontuacao (Decisoes 11 e 12: regra escrita na prova > base de bancas > IA com reserva atomica)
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

    let ruleReservationId: string | null = null;
    const ruleResolution = await tracker.measure('scoringRuleMs', () =>
      resolveExamScoringRule(this.db, {
        board: defaultBoardLabel ?? detectedBoard,
        evaluationMode: detectedMode,
        coverRule: extractedMetadata.scoring_rule ?? null,
        coverTextSnippet: coverTextForRules,
        weightRules: extractedMetadata.weight_rules ?? null,
        aiProvider: this.aiScoringRuleProvider,
        onAiQuotaCheck: async () => {
          const res = await this.usage.reserveGeminiQuota({
            jobId,
            userId,
            operation: 'SCORING_RULE',
            requestedRequests: 1,
            requestedTokens: 1500,
            isInFlightJob: true,
          });
          if (res.allowed) {
            ruleReservationId = res.reservationId;
          }
          return {
            allowed: res.allowed,
            errorCode: res.errorCode,
            reason: res.reason,
          };
        },
        onAiUsed: async (meta) => {
          tracker.incrementAiCalls(1);
          await this.usage.commitQuotaReservation(
            ruleReservationId,
            1,
            (meta.inputTokens ?? 0) + (meta.outputTokens ?? 0),
          );
          await this.usage.recordEvent({
            provider: 'GEMINI',
            operation: 'SCORING_RULE',
            status: 'SUCCESS',
            inputTokens: meta.inputTokens ?? null,
            outputTokens: meta.outputTokens ?? null,
            metadata: { jobId, model_used: meta.modelUsed },
          });
        },
      }),
    );

    if (ruleResolution.aiQuotaBlocked) {
      await this.usage.releaseQuotaReservation(ruleReservationId);
      const exhaustedMsg = ruleResolution.aiQuotaBlocked.reason;
      await this.db
        .update(processingJobs)
        .set({
          status: 'FAILED',
          examFileSha256: examSha256,
          keyFileSha256: keySha256,
          errorLog: exhaustedMsg,
          warningsJson: [...warnings, exhaustedMsg],
          progressJson: {
            stage: 'FAILED',
            completedSteps,
            steps: stepsState,
            attemptEpoch,
            errorCode: ruleResolution.aiQuotaBlocked.errorCode,
            message: exhaustedMsg,
            latency: tracker.snapshot() as unknown as Record<string, unknown>,
          },
          updatedAt: new Date(),
        })
        .where(eq(processingJobs.id, jobId));
      throw new AiQuotaExhaustedError(exhaustedMsg);
    }

    const defaultScoring = ruleResolution.scoring;
    const scoringRuleProvenance = ruleResolution.provenance;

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
            attemptEpoch,
            message,
            latency: tracker.snapshot() as unknown as Record<string, unknown>,
          },
          updatedAt: new Date(),
        })
        .where(eq(processingJobs.id, jobId));
      throw new Error(message);
    }

    // 3b. Verificacoes deterministicas de duvida (Decisao 23) + Calculo imediato da nota pelo Motor de Avaliacao (engine.ts)
    const detectedDoubts: CorrectionDoubtItem[] = await tracker.measure('doubtCheckMs', async () =>
      detectCorrectionDoubts({
        draft: draftPayload,
        hasKeyFile: Boolean(keyBytes),
        omrCrops,
        omrConfidencesByQuestion,
        detectedBooklets,
        selectedBooklet,
        coverBooklet: extractedMetadata.caderno ?? null,
        scoringRuleProvenance,
      }),
    );

    detectedDoubts.push(...pendingExamDoubts);

    const scorePreview = await tracker.measure('evaluateMs', async () =>
      evaluateDraftWithAssessmentEngine(draftPayload, detectedDoubts),
    );
    if (scorePreview.isPartial) {
      tracker.markReviewPrompted();
    } else {
      tracker.markScoreReady();
    }

    const earlyMetadataFinal = {
      questionCount: draftPayload.questions.length,
      evaluationMode: detectedMode,
      board: defaultBoardLabel,
      title: autoTitle,
      bookletCode: selectedBooklet ?? extractedMetadata.caderno ?? null,
    };

    // 4. Classificacao taxonomica: no modo rapido (deferClassification), isola o calculo da nota
    //    e executa a classificacao por assunto em segundo plano via runAfterResponse()!
    const allReusedClassified =
      reusedExamSource && draftPayload.questions.every((q) => q.c.length > 0);
    let finalStatus: 'READY_FOR_REVIEW' | 'CLASSIFYING' = 'READY_FOR_REVIEW';
    let finalMessage = allReusedClassified
      ? 'Prova reaproveitada automaticamente da base (extração e IA ignoradas).'
      : deferClassification
        ? scorePreview.isPartial
          ? 'Nota parcial pronta — existem pendências para conferência. Classificação de assuntos segue em segundo plano.'
          : 'Nota da prova pronta! Classificação por assunto continua em segundo plano.'
        : 'Extração concluída e rascunho v2.0 pronto para revisão.';
    let finalDraft = draftPayload;
    let classifierProvider: string | null = null;
    let classifierModel: string | null = null;
    let classifiedCount: number | null = draftPayload.questions.filter((q) => q.c.length > 0).length;
    let classifierError: string | null = null;
    let batchesDone: number | undefined;
    let batchesTotal: number | undefined;
    let classificationState: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'PAUSED' | 'SKIPPED' =
      allReusedClassified ? 'SKIPPED' : deferClassification ? 'PENDING' : 'RUNNING';

    if (pendingExamDoubts.length > 0) {
      classificationState = 'PAUSED';
      finalMessage = 'Preencha as questões pendentes para concluir a conferência.';
    } else if (allReusedClassified) {
      completeStep('CLASSIFY', 'Assuntos reaproveitados da base');
      await this.usage.recordEvent({
        provider: 'GEMINI',
        operation: 'CACHE_HIT',
        status: 'SUCCESS',
        metadata: { jobId, examFileSha256: examSha256 },
      });
    } else if (deferClassification) {
      // Caminho rapido da nota: NAO bloqueia o retorno da nota na classificacao por assunto!
      stepsState.CLASSIFY = {
        status: 'PENDING',
        summary: 'Em segundo plano após a nota',
        current_detail: 'Classificação por assunto agendada em segundo plano',
        substeps: [{ label: 'Classificação agendada em segundo plano', status: 'RUNNING' }],
      };
      classificationState = 'PENDING';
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
        classificationState = 'PAUSED';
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
              attemptEpoch,
              earlyMetadata: earlyMetadataFinal,
              scoringRuleProvenance,
              scorePreview,
              doubtItems: detectedDoubts,
              classificationState: 'RUNNING',
              message: 'Preparando catálogo de matérias...',
            },
            updatedAt: new Date(),
          })
          .where(eq(processingJobs.id, jobId));

        const clsOutcome = await tracker.measure('aiClassificationMs', () =>
          runBatchedClassification(this.db, jobId, draftPayload, activeClassifier!, {
            batchSize: getClassifierBatchSize(),
          }),
        );
        finalDraft = clsOutcome.draft;
        finalStatus = clsOutcome.completed ? 'READY_FOR_REVIEW' : 'CLASSIFYING';
        classifiedCount = clsOutcome.classifiedCount;
        batchesDone = clsOutcome.batchesDoneTotal;
        batchesTotal = clsOutcome.batchesTotal;
        classifierError = clsOutcome.pausedReason;
        classificationState = clsOutcome.completed ? 'COMPLETED' : 'PAUSED';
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

    const latencySnapshot = tracker.snapshot();

    const [finalJob] = await tracker.measure('persistMs', () =>
      this.db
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
            attemptEpoch,
            executionPath: latencySnapshot.executionPath ?? 'SERVER',
            handoffReason,
            earlyMetadata: earlyMetadataFinal,
            scoringRuleProvenance,
            scorePreview,
            doubtItems: detectedDoubts,
            ...(gapDiagnostics ? { diagnostics: gapDiagnostics } : {}),
            classificationState,
            latency: latencySnapshot as unknown as Record<string, unknown>,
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
        .returning(),
    );

    // Dispara classificacao em segundo plano fora do caminho critico da resposta HTTP (Stage 2)
    if (
      deferClassification &&
      !allReusedClassified &&
      pendingExamDoubts.length === 0 &&
      process.env.VITEST !== 'true'
    ) {
      let bgClassifier: TaxonomyClassifier | null = null;
      try {
        bgClassifier = this.classifier ?? getTaxonomyClassifier();
      } catch {
        bgClassifier = null;
      }
      if (bgClassifier) {
        const activeBgClassifier = bgClassifier;
        void runAfterResponse(async () => {
          try {
            await runBatchedClassification(
              this.db,
              jobId,
              finalDraft,
              activeBgClassifier,
              { batchSize: getClassifierBatchSize() },
            );
          } catch (bgErr) {
            console.error('[processing-jobs] Falha nao-bloqueante na classificacao em segundo plano:', bgErr);
          }
        });
      }
    }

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
    if (job.progressJson?.doubtItems?.some((d) => d.kind === 'MISSING_QUESTION_NUMBER' && !d.resolved)) {
      throw new Error('Confira as questões que não foram lidas antes de classificar os assuntos.');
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
    const saveStartedAt = Date.now();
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

    const currentDoubts = (job.progressJson.doubtItems ?? []) as CorrectionDoubtItem[];
    let progressJson = job.progressJson;
    if (currentDoubts.some((doubt) => doubt.kind === 'MISSING_QUESTION_NUMBER')) {
      const questionsByNumber = new Map(recomputed.questions.map((q) => [q.n, q]));
      const updatedDoubts = currentDoubts.map((doubt): CorrectionDoubtItem => {
        if (doubt.kind !== 'MISSING_QUESTION_NUMBER' || doubt.questionNumber === null) return doubt;
        const question = questionsByNumber.get(doubt.questionNumber);
        const resolved = Boolean(
          question && hasReviewedExamQuestion(question.s, question.a, doubt.validOptions ?? []),
        );
        return { ...doubt, resolved, requiresHumanReview: !resolved, resolvedBy: resolved ? 'HUMAN' : null };
      });
      const scorePreview = evaluateDraftWithAssessmentEngine(recomputed, updatedDoubts);
      const justFinishedReview = job.progressJson.scorePreview?.isPartial && !scorePreview.isPartial;
      progressJson = {
        ...job.progressJson,
        doubtItems: updatedDoubts,
        scorePreview,
        ...(justFinishedReview
          ? {
              latency: {
                ...job.progressJson.latency,
                scoreReadyAtIso: new Date().toISOString(),
                timeFromReviewToFinalScoreMs: Math.max(1, Date.now() - saveStartedAt),
              },
            }
          : {}),
      };
    }

    const [updated] = await this.db
      .update(processingJobs)
      .set({
        draftPayloadJson: recomputed as unknown as Record<string, unknown>,
        storageKeysJson: nextStorageKeys,
        ...(progressJson === job.progressJson ? {} : { progressJson }),
        status: job.status === 'CLASSIFYING' ? 'READY_FOR_REVIEW' : job.status,
        updatedAt: new Date(),
      })
      .where(eq(processingJobs.id, jobId))
      .returning();

    return updated!;
  }

  /**
   * Alterna ou reenvia respostas do candidato via TEXT ou MANUAL antes do commit.
   * Suporta envio antecipado (Decisoes 2, 5, 6): se a leitura do caderno ainda estiver em andamento
   * (`!job.draftPayloadJson`), grava as marcacoes e o timestamp de envio para aplicacao imediata
   * assim que a extracao concluir.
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

    const input = updateAnswersSchema.parse(rawInput);
    const submittedAtIso = new Date().toISOString();

    // Caminho de envio antecipado enquanto o caderno/gabarito ainda esta sendo lido!
    if (!job.draftPayloadJson) {
      const earlyAnswers: Array<{
        n: number;
        status: 'ANSWERED' | 'BLANK' | 'NOT_PROVIDED';
        value: string | null;
      }> = [];
      let parseErrors: string[] = [];
      let formatDetected: 'CONTINUOUS' | 'NUMBERED' | 'EMPTY' | null = null;

      if (input.mode === 'TEXT') {
        const inferredQuestionType =
          job.progressJson?.earlyMetadata?.evaluationMode === 'SINGLE_CHOICE' ||
          job.storageKeysJson?.evaluationMode === 'SINGLE_CHOICE'
            ? 'SINGLE_CHOICE'
            : 'TRUE_FALSE';
        const parsed = parseAnswersText(
          input.rawText,
          job.progressJson?.earlyMetadata?.questionCount,
          { questionType: inferredQuestionType },
        );
        parseErrors = parsed.errors;
        formatDetected = parsed.formatDetected;
        for (const item of parsed.items) {
          earlyAnswers.push({
            n: item.n,
            status:
              item.status === 'ANSWERED'
                ? 'ANSWERED'
                : item.status === 'BLANK'
                  ? 'BLANK'
                  : 'NOT_PROVIDED',
            value: item.status === 'ANSWERED' ? item.value : null,
          });
        }
      } else {
        for (const item of input.answers) {
          earlyAnswers.push({
            n: item.n,
            status: item.status,
            value: item.status === 'ANSWERED' ? (item.value ?? null) : null,
          });
        }
      }

      const nextStorageKeys: ProcessingStorageKeysJson = {
        ...(job.storageKeysJson ?? {}),
        ...(input.mode === 'TEXT' ? { rawAnswersText: input.rawText } : {}),
        earlySubmittedAnswers: earlyAnswers,
        answersSubmittedAtIso: submittedAtIso,
      };

      const [updated] = await this.db
        .update(processingJobs)
        .set({
          answerInputMode: input.mode,
          storageKeysJson: nextStorageKeys,
          updatedAt: new Date(),
        })
        .where(eq(processingJobs.id, jobId))
        .returning();

      return {
        job: updated!,
        earlySaved: true,
        parseResult:
          input.mode === 'TEXT'
            ? { errors: parseErrors, formatDetected, appliedCount: earlyAnswers.length }
            : { errors: [], formatDetected: null, appliedCount: earlyAnswers.length },
      };
    }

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

    const existingDoubts = (job.progressJson?.doubtItems ?? []) as unknown as CorrectionDoubtItem[];
    const updatedDoubts = existingDoubts.map((d) => {
      if (d.questionNumber !== null && answerMap.has(d.questionNumber) && d.kind === 'LOW_CONFIDENCE_OMR') {
        return { ...d, resolved: true, resolvedBy: 'HUMAN' as const, requiresHumanReview: false };
      }
      return d;
    });
    const nextScorePreview = evaluateDraftWithAssessmentEngine(recomputed, updatedDoubts);

    const nextStorageKeys: ProcessingStorageKeysJson = {
      ...(job.storageKeysJson ?? {}),
      ...(input.mode === 'TEXT' ? { rawAnswersText: input.rawText } : {}),
      answersSubmittedAtIso: submittedAtIso,
    };

    const [updated] = await this.db
      .update(processingJobs)
      .set({
        answerInputMode: input.mode,
        storageKeysJson: nextStorageKeys,
        draftPayloadJson: recomputed as unknown as Record<string, unknown>,
        progressJson: {
          ...(job.progressJson ?? { stage: 'READY_FOR_REVIEW', completedSteps: [] }),
          scorePreview: nextScorePreview,
          doubtItems: updatedDoubts,
        },
        status: job.status === 'CLASSIFYING' ? 'READY_FOR_REVIEW' : job.status,
        updatedAt: new Date(),
      })
      .where(eq(processingJobs.id, jobId))
      .returning();

    return {
      job: updated!,
      earlySaved: false,
      parseResult:
        input.mode === 'TEXT'
          ? { errors: parseErrors, formatDetected, appliedCount: answerMap.size }
          : { errors: [], formatDetected: null, appliedCount: answerMap.size },
    };
  }

  /**
   * Resolve itens pendentes de conferencia humana (Decisoes 14, 21, 22), recalcula a nota no
   * motor do servidor e mede o tempo entre a resposta do usuario e a nota fechada.
   */
  async resolveHumanDoubts(
    userId: string,
    jobId: string,
    rawInput: ResolveDoubtsInput,
  ) {
    const startMs = Date.now();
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

    const input = resolveDoubtsSchema.parse(rawInput);
    const current = compactV2ImportSchema.parse(job.draftPayloadJson);
    const resolvedIds = new Set(input.resolutions.map((r) => r.doubtId));

    const userAnswerPatches = new Map<number, { status: string; value: string | null }>();
    const officialKeyPatches = new Map<number, { status: string; value: string | null }>();
    let nextScoringRuleConfirmed = false;

    for (const res of input.resolutions) {
      if (res.target === 'USER_ANSWER' && res.questionNumber) {
        const st = (res.status ?? (res.value ? 'ANSWERED' : 'BLANK')).toUpperCase();
        userAnswerPatches.set(res.questionNumber, {
          status: st,
          value: st === 'ANSWERED' ? (res.value ?? null) : null,
        });
      } else if (res.target === 'OFFICIAL_KEY' && res.questionNumber) {
        const st = (res.status ?? (res.value ? 'FINAL' : 'VOID')).toUpperCase();
        officialKeyPatches.set(res.questionNumber, {
          status: st,
          value: st === 'VOID' ? null : (res.value ?? null),
        });
      } else if (res.target === 'SCORING_RULE') {
        nextScoringRuleConfirmed = true;
      }
    }

    const nextQuestions = current.questions.map((q) => {
      const uPatch = userAnswerPatches.get(q.n);
      const gPatch = officialKeyPatches.get(q.n);
      if (!uPatch && !gPatch) return q;
      return {
        ...q,
        ...(uPatch ? { u: uPatch } : {}),
        ...(gPatch ? { g: gPatch } : {}),
      };
    });

    const recomputed = recomputeDraftValidation(
      compactV2ImportSchema.parse({
        ...current,
        questions: nextQuestions,
      }),
    );

    const existingDoubts = (job.progressJson?.doubtItems ?? []) as unknown as CorrectionDoubtItem[];
    const updatedDoubts = existingDoubts.map((d) =>
      d.kind !== 'MISSING_QUESTION_NUMBER' && resolvedIds.has(d.id)
        ? { ...d, resolved: true, resolvedBy: 'HUMAN' as const, requiresHumanReview: false }
        : d,
    );

    const nextScorePreview = evaluateDraftWithAssessmentEngine(recomputed, updatedDoubts);
    const reviewCloseMs = Math.max(1, Date.now() - startMs);
    const prevLatency = (job.progressJson?.latency ?? {}) as Record<string, unknown>;
    const nextLatency = {
      ...prevLatency,
      timeFromReviewToFinalScoreMs: reviewCloseMs,
      ...(nextScorePreview.isPartial ? {} : { scoreReadyAtIso: new Date().toISOString() }),
    };

    const nextProvenance =
      nextScoringRuleConfirmed && job.progressJson?.scoringRuleProvenance
        ? {
            ...job.progressJson.scoringRuleProvenance,
            verified: true,
            needsConfirmation: false,
          }
        : job.progressJson?.scoringRuleProvenance;

    const [updated] = await this.db
      .update(processingJobs)
      .set({
        draftPayloadJson: recomputed as unknown as Record<string, unknown>,
        progressJson: {
          ...(job.progressJson ?? { stage: 'READY_FOR_REVIEW', completedSteps: [] }),
          ...(nextProvenance ? { scoringRuleProvenance: nextProvenance } : {}),
          scorePreview: nextScorePreview,
          doubtItems: updatedDoubts,
          latency: nextLatency,
        },
        updatedAt: new Date(),
      })
      .where(eq(processingJobs.id, jobId))
      .returning();

    return {
      job: updated!,
      scorePreview: nextScorePreview,
      remainingDoubtsCount: updatedDoubts.filter((d) => !d.resolved && d.requiresHumanReview).length,
      timeFromReviewToFinalScoreMs: reviewCloseMs,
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
    // Serializacao por jobId: garante que duas confirmacoes simultaneas produzam uma UNICA nota persistida!
    const existingLock = activeCommitLocks.get(jobId);
    if (existingLock) {
      const firstResult = await existingLock;
      return {
        examId: firstResult.examId,
        alreadyCommitted: true,
        answerSheetDeleted: false,
      };
    }

    const runCommit = this.executeCommitJob(userId, jobId);
    activeCommitLocks.set(jobId, runCommit);
    try {
      return await runCommit;
    } finally {
      activeCommitLocks.delete(jobId);
    }
  }

  private async executeCommitJob(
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

    // Decisao 21: nao fechar a nota final enquanto existirem duvidas nao resolvidas que afetam o resultado
    const unresolvedReviewDoubts = (job.progressJson?.doubtItems ?? []).filter(
      (d) =>
        !d.resolved &&
        d.requiresHumanReview &&
        (d.kind === 'LOW_CONFIDENCE_OMR' || d.kind === 'MISSING_QUESTION_NUMBER'),
    );
    if (unresolvedReviewDoubts.length > 0) {
      throw new CommitBlockedError(
        `Existem ${unresolvedReviewDoubts.length} pendência(s) de leitura antes de fechar a nota final.`,
        unresolvedReviewDoubts.map((d) => ({
          questionNumber: d.questionNumber,
          field: d.questionNumber
            ? `questions[${d.questionNumber}].${d.kind === 'MISSING_QUESTION_NUMBER' ? 's' : 'u'}`
            : 'draft',
          code: 'UNRESOLVED_HUMAN_REVIEW_DOUBT',
          message: d.reason,
        })),
      );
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
    if (job.progressJson?.doubtItems?.some((d) => d.kind === 'MISSING_QUESTION_NUMBER' && !d.resolved)) {
      throw new Error('Confira as questões que não foram lidas antes de exportar.');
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
