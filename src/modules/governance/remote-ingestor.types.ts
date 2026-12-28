import { z } from 'zod';
import {
  INGESTOR_REMOTE_COMMANDS,
  type IngestorRemoteCommand,
  type IngestorRemoteRunStatus,
  type IngestorWorkerStatus,
} from '@/server/db/schema/ingestor-control';

export const ALLOWED_SPIDER_KEYS = [
  'cebraspe',
  'fgv',
  'fcc',
  'vunesp',
  'cesgranrio',
  'ibfc',
  'aocp',
  'quadrix',
  'pci_public',
  'gov_archive',
] as const;

export const ALLOWED_SPIDER_KEY_ENUM = z.enum(ALLOWED_SPIDER_KEYS);

export const LOG_RING_BUFFER_MAX_BYTES = 64 * 1024; // 64 KB por execucao
export const WORKER_OFFLINE_THRESHOLD_MS = 90 * 1000; // 90s sem heartbeat -> OFFLINE
export const STALE_RUN_TIMEOUT_MS = 5 * 60 * 1000; // 5 min sem heartbeat/log -> TIMED_OUT

export const TERMINAL_RUN_STATUSES = [
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
  'TIMED_OUT',
] as const;

export const ACTIVE_RUN_STATUSES = ['PENDING', 'RUNNING', 'CANCEL_REQUESTED'] as const;

// ---------------------------------------------------------------------------
// Validacao estrita por comando (whitelist fechada)
// ---------------------------------------------------------------------------

export const runCycleArgsSchema = z
  .object({
    boards: z.array(ALLOWED_SPIDER_KEY_ENUM).max(10).optional(),
    since: z.coerce.number().int().min(1990).max(2100).optional(),
    discoverLimit: z.coerce.number().int().min(1).max(100).optional(),
    maxExams: z.coerce.number().int().min(1).max(50).default(10),
    maxAiCalls: z.coerce.number().int().min(0).max(150).default(40),
    autoPublish: z.boolean().default(false),
    promoteMedia: z.boolean().default(false),
    dryRun: z.boolean().default(false),
    dryAi: z.boolean().default(false),
  })
  .strict();

export const spiderCanaryArgsSchema = z
  .object({
    boards: z.array(ALLOWED_SPIDER_KEY_ENUM).max(10).optional(),
    live: z.boolean().default(false),
    autoPause: z.boolean().default(true),
  })
  .strict();

export const promoteMediaArgsSchema = z
  .object({
    examKey: z.string().trim().min(2).max(140).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    dryRun: z.boolean().default(false),
  })
  .strict();

export const reconcileTaxonomyArgsSchema = z
  .object({
    dryRun: z.boolean().default(false),
  })
  .strict();

export const spiderResumeArgsSchema = z
  .object({
    spiderKey: ALLOWED_SPIDER_KEY_ENUM.optional(),
    all: z.boolean().default(false),
  })
  .strict()
  .refine((val) => val.all || Boolean(val.spiderKey), {
    message: 'Informe spiderKey ou all: true para reativar spiders.',
  });

export const reportSnapshotArgsSchema = z.object({}).strict();

export const processStandbyArgsSchema = z
  .object({
    limitExams: z.coerce.number().int().min(1).max(100).default(50),
    maxAiCalls: z.coerce.number().int().min(0).max(150).default(40),
    dryAi: z.boolean().default(false),
    autoPublish: z.boolean().default(true),
    promoteMedia: z.boolean().default(false),
    qualityGate: z.boolean().default(true),
  })
  .strict();

export type ProcessStandbyArgs = z.infer<typeof processStandbyArgsSchema>;

export const reprocessReviewArgsSchema = z
  .object({
    includeFailed: z.boolean().default(true),
    limitExams: z.coerce.number().int().min(1).max(50).default(20),
    maxAiCalls: z.coerce.number().int().min(0).max(150).default(40),
    dryAi: z.boolean().default(false),
    autoPublish: z.boolean().default(true),
    promoteMedia: z.boolean().default(false),
  })
  .strict();

export type ReprocessReviewArgs = z.infer<typeof reprocessReviewArgsSchema>;

export const catalogLinksArgsSchema = z
  .object({
    boards: z.array(ALLOWED_SPIDER_KEY_ENUM).max(10).optional(),
    since: z.coerce.number().int().min(1990).max(2100).default(2018),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    includePciFallback: z.boolean().default(true),
  })
  .strict();

export type CatalogLinksArgs = z.infer<typeof catalogLinksArgsSchema>;

export const scanDropzoneArgsSchema = z
  .object({
    move: z.boolean().default(true),
  })
  .strict();

export type ScanDropzoneArgs = z.infer<typeof scanDropzoneArgsSchema>;

export const STANDBY_PHASES = ['PROCESSING', 'PUBLISHING', 'DONE', 'FAILED', 'CANCELLED'] as const;

export const standbyProgressSchema = z.object({
  phase: z.enum(STANDBY_PHASES).optional(),
  totalQueued: z.number().int().min(0).optional(),
  processedCount: z.number().int().min(0).optional(),
  readyToPublishCount: z.number().int().min(0).optional(),
  publishedCount: z.number().int().min(0).optional(),
  needsReviewCount: z.number().int().min(0).optional(),
  failedCount: z.number().int().min(0).optional(),
  currentExamKey: z.string().max(200).nullable().optional(),
  publishStatus: z.string().max(80).nullable().optional(),
});

export type StandbyProgress = z.infer<typeof standbyProgressSchema>;

export const marathonCollectArgsSchema = z
  .object({
    maxDurationMinutes: z.coerce.number().int().min(15).max(720).default(600),
    batchMaxExams: z.coerce.number().int().min(1).max(25).default(10),
    batchTimeoutMinutes: z.coerce.number().int().min(5).max(45).default(20),
    cooldownSeconds: z.coerce.number().int().min(10).max(300).default(60),
    maxConsecutiveEmptyBatches: z.coerce.number().int().min(1).max(10).default(3),
    minFreeDiskGb: z.coerce.number().min(1).max(50).default(5),
    boards: z.array(ALLOWED_SPIDER_KEY_ENUM).max(10).optional(),
    since: z.coerce.number().int().min(1990).max(2100).optional(),
    discoverLimit: z.coerce.number().int().min(1).max(100).default(30),
    maxAiCallsPerBatch: z.coerce.number().int().min(0).max(100).default(0),
    dryAi: z.boolean().default(true),
    autoPublish: z.boolean().default(false),
    promoteMedia: z.boolean().default(false),
    dryRun: z.boolean().default(false),
  })
  .strict();

export type MarathonCollectArgs = z.infer<typeof marathonCollectArgsSchema>;

export const MARATHON_PHASES = [
  'RUNNING_BATCH',
  'COOLDOWN',
  'WAITING_NETWORK',
  'STOPPING',
  'DONE',
] as const;

export const marathonProgressSchema = z.object({
  batchesCompleted: z.number().int().min(0).optional(),
  currentBatch: z.number().int().min(0).optional(),
  currentBoard: z.string().max(40).nullable().optional(),
  elapsedSeconds: z.number().min(0).optional(),
  remainingSeconds: z.number().min(0).optional(),
  maxDurationSeconds: z.number().min(0).optional(),
  examsProcessed: z.number().int().min(0).optional(),
  questionsExtracted: z.number().int().min(0).optional(),
  emptyBatchesStreak: z.number().int().min(0).optional(),
  freeDiskGb: z.number().min(0).nullable().optional(),
  nextBatchInSeconds: z.number().int().min(0).nullable().optional(),
  phase: z.enum(MARATHON_PHASES).optional(),
  stopReason: z.string().max(240).nullable().optional(),
});

export type MarathonProgress = z.infer<typeof marathonProgressSchema>;

export const enqueueRunInputSchema = z.discriminatedUnion('command', [
  z.object({ command: z.literal('RUN_CYCLE'), args: runCycleArgsSchema.default({
    maxExams: 10,
    maxAiCalls: 40,
    autoPublish: false,
    promoteMedia: false,
    dryRun: false,
    dryAi: false,
  }) }),
  z.object({ command: z.literal('MARATHON_COLLECT'), args: marathonCollectArgsSchema.default({
    maxDurationMinutes: 600,
    batchMaxExams: 10,
    batchTimeoutMinutes: 20,
    cooldownSeconds: 60,
    maxConsecutiveEmptyBatches: 3,
    minFreeDiskGb: 5,
    discoverLimit: 30,
    maxAiCallsPerBatch: 0,
    dryAi: true,
    autoPublish: false,
    promoteMedia: false,
    dryRun: false,
  }) }),
  z.object({ command: z.literal('PROCESS_STANDBY'), args: processStandbyArgsSchema.default({
    limitExams: 50,
    maxAiCalls: 40,
    dryAi: false,
    autoPublish: true,
    promoteMedia: false,
    qualityGate: true,
  }) }),
  z.object({ command: z.literal('REPROCESS_REVIEW'), args: reprocessReviewArgsSchema.default({
    includeFailed: true,
    limitExams: 20,
    maxAiCalls: 40,
    dryAi: false,
    autoPublish: true,
    promoteMedia: false,
  }) }),
  z.object({ command: z.literal('CATALOG_LINKS'), args: catalogLinksArgsSchema.default({
    since: 2018,
    limit: 25,
    includePciFallback: true,
  }) }),
  z.object({ command: z.literal('SCAN_DROPZONE'), args: scanDropzoneArgsSchema.default({
    move: true,
  }) }),
  z.object({ command: z.literal('SPIDER_CANARY'), args: spiderCanaryArgsSchema.default({
    live: false,
    autoPause: true,
  }) }),
  z.object({ command: z.literal('PROMOTE_MEDIA'), args: promoteMediaArgsSchema.default({
    limit: 20,
    dryRun: false,
  }) }),
  z.object({ command: z.literal('RECONCILE_TAXONOMY'), args: reconcileTaxonomyArgsSchema.default({
    dryRun: false,
  }) }),
  z.object({ command: z.literal('SPIDER_RESUME'), args: spiderResumeArgsSchema }),
  z.object({ command: z.literal('REPORT_SNAPSHOT'), args: reportSnapshotArgsSchema.default({}) }),
]);

export type EnqueueRunInput = z.infer<typeof enqueueRunInputSchema>;

// ---------------------------------------------------------------------------
// Schemas internos do daemon local
// ---------------------------------------------------------------------------

export const workerHeartbeatInputSchema = z.object({
  workerId: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-zA-Z0-9._-]+$/, 'workerId inválido.')
    .default('default'),
  hostname: z.string().trim().min(1).max(120),
  appVersion: z.string().trim().max(40).optional().nullable(),
  lakeRoot: z.string().trim().max(260).optional().nullable(),
  claimNext: z.boolean().default(true),
  reportSnapshot: z.record(z.string(), z.unknown()).optional().nullable(),
});

export type WorkerHeartbeatInput = z.infer<typeof workerHeartbeatInputSchema>;

export const appendRunLogInputSchema = z.object({
  workerId: z.string().trim().min(1).max(80).default('default'),
  chunk: z.string().max(32 * 1024),
  summaryJson: z.record(z.string(), z.unknown()).optional().nullable(),
  reportSnapshot: z.record(z.string(), z.unknown()).optional().nullable(),
});

export type AppendRunLogInput = z.infer<typeof appendRunLogInputSchema>;

export const finishRunInputSchema = z.object({
  workerId: z.string().trim().min(1).max(80).default('default'),
  status: z.enum(['SUCCEEDED', 'FAILED', 'CANCELLED']),
  exitCode: z.number().int().nullable().optional(),
  summaryJson: z.record(z.string(), z.unknown()).optional().nullable(),
  errorMessage: z.string().max(1000).optional().nullable(),
  logTailAppend: z.string().max(32 * 1024).optional(),
  reportSnapshot: z.record(z.string(), z.unknown()).optional().nullable(),
});

export type FinishRunInput = z.infer<typeof finishRunInputSchema>;

export const allowedCommandList = INGESTOR_REMOTE_COMMANDS;

// ---------------------------------------------------------------------------
// DTOs publicos para /admin
// ---------------------------------------------------------------------------

export interface IngestorWorkerDto {
  id: string;
  hostname: string;
  appVersion: string | null;
  lakeRoot: string | null;
  status: IngestorWorkerStatus;
  currentRunId: string | null;
  lastHeartbeatAt: string;
  lastReportJson: Record<string, unknown> | null;
  updatedAt: string;
}

export interface IngestorRemoteRunSummaryDto {
  id: string;
  workerId: string | null;
  command: IngestorRemoteCommand;
  argsJson: Record<string, unknown>;
  status: IngestorRemoteRunStatus;
  requestedBy: string | null;
  exitCode: number | null;
  logTruncated: boolean;
  summaryJson: Record<string, unknown> | null;
  errorMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  lastLogAt: string | null;
}

export interface IngestorRemoteRunDetailDto extends IngestorRemoteRunSummaryDto {
  logTail: string;
}

export interface IngestorControlStateDto {
  worker: IngestorWorkerDto | null;
  activeRun: IngestorRemoteRunDetailDto | null;
  recentRuns: IngestorRemoteRunSummaryDto[];
  staleRunsExpired: number;
}

export interface ClaimedRunPayloadDto {
  id: string;
  command: IngestorRemoteCommand;
  argsJson: Record<string, unknown>;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Helpers puros: redacao de segredos e ring buffer UTF-8 de 64 KB
// ---------------------------------------------------------------------------

const SECRET_PATTERNS: RegExp[] = [
  /Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /(?:GEMINI_API_KEY|INGESTION_API_TOKEN|R2_SECRET_ACCESS_KEY|R2_ACCESS_KEY_ID|BETTER_AUTH_SECRET|DATABASE_URL(?:_UNPOOLED)?|API_KEY|SECRET_KEY)\s*[=:]\s*["']?[^\s"'\\,;]+/gi,
  /AIza[0-9A-Za-z_-]{20,}/g,
  /postgres(?:ql)?:\/\/[^\s"'<>]+/gi,
];

export function redactIngestorSecrets(input: string): string {
  if (!input) return '';
  let output = input;
  for (const pattern of SECRET_PATTERNS) {
    output = output.replace(pattern, (match) => {
      if (/^Bearer\s+/i.test(match)) return 'Bearer [REDACTED]';
      const eqIdx = match.search(/[=:]/);
      if (eqIdx > 0 && !/^postgres/i.test(match) && !/^AIza/.test(match)) {
        return `${match.slice(0, eqIdx + 1)}[REDACTED]`;
      }
      return '[REDACTED]';
    });
  }
  return output;
}

export function appendLogRingBuffer(
  existing: string,
  chunk: string,
  maxBytes: number = LOG_RING_BUFFER_MAX_BYTES,
): { logTail: string; truncated: boolean } {
  const safeChunk = redactIngestorSecrets(chunk);
  if (!safeChunk) {
    return { logTail: existing, truncated: false };
  }
  const combined = existing ? `${existing}${safeChunk}` : safeChunk;
  const buf = Buffer.from(combined, 'utf8');
  if (buf.byteLength <= maxBytes) {
    return { logTail: combined, truncated: false };
  }

  // Corta do inicio preservando os ultimos `maxBytes` bytes e evitando quebrar caractere UTF-8
  let slice = buf.subarray(buf.byteLength - maxBytes);
  let startOffset = 0;
  while (startOffset < slice.length && (slice[startOffset]! & 0b1100_0000) === 0b1000_0000) {
    startOffset += 1;
  }
  slice = slice.subarray(startOffset);
  let tail = slice.toString('utf8');
  const firstNewline = tail.indexOf('\n');
  if (firstNewline >= 0 && firstNewline < 200) {
    tail = tail.slice(firstNewline + 1);
  }
  return { logTail: tail, truncated: true };
}
