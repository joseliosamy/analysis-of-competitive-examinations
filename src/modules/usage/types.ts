import { z } from 'zod';
import type { UsageProvider, UsageStatus } from '@/server/db/schema/usage';

export const DEFAULT_LIMITS_CONFIG = {
  geminiDailyRequestLimit: 1000,
  geminiDailyTokenLimit: 1_000_000,
  geminiCircuitBreakerPct: 90,
  geminiCircuitBreakerEnabled: true,
  neonStorageLimitMb: 512,
  r2StorageLimitMb: 10_240,
  r2MonthlyClassALimit: 1_000_000,
  r2MonthlyClassBLimit: 10_000_000,
  renderMonthlyHoursLimit: 750,
  visionMonthlyPagesLimit: 1000,
  visionCircuitBreakerPct: 90,
  ocrSpaceDailyRequestLimit: 500,
  ocrSpaceMonthlyRequestLimit: 25_000,
  ocrSpaceCircuitBreakerPct: 90,
} as const;

export const updateLimitsConfigSchema = z.object({
  geminiDailyRequestLimit: z.coerce.number().int().min(1).max(1_000_000).optional(),
  geminiDailyTokenLimit: z.coerce.number().int().min(1_000).max(1_000_000_000).optional(),
  geminiCircuitBreakerPct: z.coerce.number().int().min(10).max(100).optional(),
  geminiCircuitBreakerEnabled: z.boolean().optional(),
  neonStorageLimitMb: z.coerce.number().int().min(10).max(1_000_000).optional(),
  r2StorageLimitMb: z.coerce.number().int().min(10).max(10_000_000).optional(),
  r2MonthlyClassALimit: z.coerce.number().int().min(1_000).max(1_000_000_000).optional(),
  r2MonthlyClassBLimit: z.coerce.number().int().min(1_000).max(10_000_000_000).optional(),
  renderMonthlyHoursLimit: z.coerce.number().int().min(1).max(10_000).optional(),
  visionMonthlyPagesLimit: z.coerce.number().int().min(1).max(1_000_000).optional(),
  visionCircuitBreakerPct: z.coerce.number().int().min(10).max(100).optional(),
  ocrSpaceDailyRequestLimit: z.coerce.number().int().min(1).max(1_000_000).optional(),
  ocrSpaceMonthlyRequestLimit: z.coerce.number().int().min(1).max(10_000_000).optional(),
  ocrSpaceCircuitBreakerPct: z.coerce.number().int().min(10).max(100).optional(),
});

export type UpdateLimitsConfigInput = z.infer<typeof updateLimitsConfigSchema>;

export interface IntegrationLimitsConfigDto {
  geminiDailyRequestLimit: number;
  geminiDailyTokenLimit: number;
  geminiCircuitBreakerPct: number;
  geminiCircuitBreakerEnabled: boolean;
  neonStorageLimitMb: number;
  r2StorageLimitMb: number;
  r2MonthlyClassALimit: number;
  r2MonthlyClassBLimit: number;
  renderMonthlyHoursLimit: number;
  visionMonthlyPagesLimit: number;
  visionCircuitBreakerPct: number;
  ocrSpaceDailyRequestLimit: number;
  ocrSpaceMonthlyRequestLimit: number;
  ocrSpaceCircuitBreakerPct: number;
  updatedAt: string | null;
}

export interface RecordUsageEventInput {
  provider: UsageProvider;
  operation: string;
  status?: UsageStatus;
  requestsCount?: number;
  inputTokens?: number | null;
  outputTokens?: number | null;
  bytesDelta?: number | null;
  durationMs?: number | null;
  metadata?: Record<string, unknown> | null;
}

export interface GeminiQuotaCheckResult {
  allowed: boolean;
  reason: string | null;
  requestsToday: number;
  tokensToday: number;
  requestLimit: number;
  tokenLimit: number;
  requestsPct: number;
  tokensPct: number;
  circuitBreakerPct: number;
  circuitBreakerEnabled: boolean;
}

export interface VisionQuotaCheckResult {
  allowed: boolean;
  reason: string | null;
  pagesThisMonth: number;
  monthlyLimit: number;
  pagesPct: number;
  circuitBreakerPct: number;
}

export interface OcrSpaceQuotaCheckResult {
  allowed: boolean;
  reason: string | null;
  requestsToday: number;
  requestsThisMonth: number;
  dailyLimit: number;
  monthlyLimit: number;
  dailyPct: number;
  monthlyPct: number;
  circuitBreakerPct: number;
}

export interface UsageDailyPoint {
  date: string;
  geminiRequests: number;
  geminiTokens: number;
  renderExtractions: number;
  cacheHits: number;
}

export interface UsageDashboardSummaryDto {
  periodDays: 1 | 7 | 30;
  limits: IntegrationLimitsConfigDto;
  gemini: {
    requestsToday: number;
    requestsInPeriod: number;
    inputTokensToday: number;
    outputTokensToday: number;
    tokensToday: number;
    tokensInPeriod: number;
    rateLimitedCount: number;
    blockedByLimitCount: number;
    cacheHitsCount: number;
    estimatedSavedRequests: number;
    estimatedSavedTokens: number;
    requestsPct: number;
    tokensPct: number;
  };
  neon: {
    storageUsedMb: number | null;
    storageLimitMb: number;
    storagePct: number | null;
    rowCounts: {
      qbQuestions: number;
      exams: number;
      processingJobs: number;
    };
  };
  r2: {
    storageUsedMb: number;
    storageLimitMb: number;
    storagePct: number;
    classACountMonth: number;
    classALimitMonth: number;
    classAPct: number;
    classBCountMonth: number;
    classBLimitMonth: number;
    classBPct: number;
  };
  render: {
    extractionsInPeriod: number;
    avgDurationMs: number | null;
    activeHoursMonth: number;
    hoursLimitMonth: number;
    hoursPct: number;
  };
  vercel: {
    jobsProcessedInPeriod: number;
    eventsRecordedInPeriod: number;
  };
  vision: {
    pagesThisMonth: number;
    pagesInPeriod: number;
    monthlyLimit: number;
    pagesPct: number;
    circuitBreakerPct: number;
    blockedByLimitCount: number;
  };
  ocrSpace: {
    requestsToday: number;
    requestsThisMonth: number;
    requestsInPeriod: number;
    dailyLimit: number;
    monthlyLimit: number;
    dailyPct: number;
    monthlyPct: number;
    circuitBreakerPct: number;
    blockedByLimitCount: number;
  };
  dailySeries: UsageDailyPoint[];
}

export const CIRCUIT_BREAKER_MESSAGE =
  'Classificação pausada pela trava de segurança do plano gratuito.';

export const AI_DAILY_QUOTA_EXHAUSTED_MESSAGE =
  'A correção está temporariamente indisponível porque a cota diária de IA foi atingida. Tente novamente no próximo dia.';

export type QuotaReservationErrorCode =
  | 'AI_DAILY_QUOTA_EXHAUSTED'
  | 'AI_INFLIGHT_RESERVED'
  | 'AI_JOB_CAP_REACHED'
  | 'AI_TRANSIENT_UNAVAILABLE';

export interface GeminiQuotaReservationInput {
  jobId?: string | null;
  userId?: string | null;
  operation: string;
  requestedRequests?: number;
  requestedTokens?: number;
  isInFlightJob?: boolean;
  ttlSeconds?: number;
  now?: Date;
}

export interface GeminiQuotaReservationResult {
  allowed: boolean;
  reservationId: string | null;
  errorCode: QuotaReservationErrorCode | null;
  reason: string | null;
  remainingRequests: number;
  remainingTokens: number;
}

export const VISION_CIRCUIT_BREAKER_MESSAGE =
  'OCR em nuvem (Google Cloud Vision) pausado pela trava de segurança da cota mensal gratuita.';

export const OCR_SPACE_CIRCUIT_BREAKER_MESSAGE =
  'OCR em nuvem (OCR.space) pausado pela trava de segurança do plano gratuito.';

/**
 * Estima horas ativas do Render (free tier com spin-down de 15 min)
 * agrupando chamadas proximas dentro da janela de inatividade.
 */
export function estimateRenderActiveHours(
  timestamps: Date[],
  spinDownMinutes = 15,
): number {
  if (timestamps.length === 0) return 0;
  const sorted = [...timestamps].map((t) => t.getTime()).sort((a, b) => a - b);
  const windowMs = spinDownMinutes * 60 * 1000;

  let activeMs = 0;
  let blockStart = sorted[0]!;
  let blockEnd = sorted[0]! + windowMs;

  for (let i = 1; i < sorted.length; i += 1) {
    const ts = sorted[i]!;
    if (ts <= blockEnd) {
      blockEnd = Math.max(blockEnd, ts + windowMs);
    } else {
      activeMs += blockEnd - blockStart;
      blockStart = ts;
      blockEnd = ts + windowMs;
    }
  }
  activeMs += blockEnd - blockStart;

  return Math.round((activeMs / (1000 * 60 * 60)) * 100) / 100;
}

export function calcPct(used: number, limit: number): number {
  if (limit <= 0) return 0;
  return Math.round((used / limit) * 1000) / 10;
}
