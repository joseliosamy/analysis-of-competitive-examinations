import 'server-only';
import { and, eq, gte, lt, sql } from 'drizzle-orm';
import { invalidateAdminUsageCache } from '@/lib/cache/tags';
import { AuditRepository } from '@/server/audit/repository';
import type { AppDatabase } from '@/server/db';
import { runAfterResponse } from '@/server/runtime/after';
import {
  aiQuotaReservations,
  exams,
  integrationLimitsConfig,
  integrationUsageEvents,
  processingJobs,
  qbQuestions,
} from '@/server/db/schema';
import {
  AI_DAILY_QUOTA_EXHAUSTED_MESSAGE,
  calcPct,
  CIRCUIT_BREAKER_MESSAGE,
  DEFAULT_LIMITS_CONFIG,
  estimateRenderActiveHours,
  type GeminiQuotaCheckResult,
  type GeminiQuotaReservationInput,
  type GeminiQuotaReservationResult,
  type IntegrationLimitsConfigDto,
  type RecordUsageEventInput,
  OCR_SPACE_CIRCUIT_BREAKER_MESSAGE,
  type OcrSpaceQuotaCheckResult,
  updateLimitsConfigSchema,
  type UpdateLimitsConfigInput,
  type UsageDailyPoint,
  type UsageDashboardSummaryDto,
  VISION_CIRCUIT_BREAKER_MESSAGE,
  type VisionQuotaCheckResult,
} from './types';

const CONFIG_ID = 'default';
const ESTIMATED_AVG_BATCHES_PER_CACHE_HIT = 5;
const ESTIMATED_AVG_TOKENS_PER_CACHE_HIT = 12_000;
const IN_FLIGHT_RESERVE_PCT = 0.2;
const DEFAULT_RESERVATION_TTL_SECONDS = 300;
const QUOTA_ADVISORY_LOCK_KEY = 84729104;

// Fila local de serializacao para testes/PGlite e instancias concorrentes no mesmo processo
let localReservationQueue: Promise<void> = Promise.resolve();

async function withLocalReservationLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = localReservationQueue;
  let release!: () => void;
  localReservationQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function startOfUtcMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

function isoDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export class UsageTelemetryService {
  private readonly auditRepo: AuditRepository;

  constructor(private readonly db: AppDatabase) {
    this.auditRepo = new AuditRepository(db);
  }

  /**
   * Gravacao non-blocking via `after()`: nunca atrasa nem derruba upload, extracao ou classificacao.
   */
  async recordEvent(input: RecordUsageEventInput): Promise<void> {
    await runAfterResponse(async () => {
      try {
        await this.db.insert(integrationUsageEvents).values({
          provider: input.provider,
          operation: input.operation,
          status: input.status ?? 'SUCCESS',
          requestsCount: input.requestsCount ?? 1,
          inputTokens: input.inputTokens ?? null,
          outputTokens: input.outputTokens ?? null,
          bytesDelta: input.bytesDelta ?? null,
          durationMs: input.durationMs ?? null,
          metadataJson: input.metadata ?? null,
        });
      } catch (err) {
        console.error('[usage-telemetry] Falha silenciosa ao gravar métrica:', err);
      }
    });
  }

  /**
   * Sincroniza de forma idempotente o total diario de Gemini reportado pelo `local-ingestor`
   * (GitOps no PC) para `integration_usage_events`, garantindo que a aba Consumo e Limites
   * e o circuit breaker diario enxerguem o consumo real unificado (web + worker local).
   */
  async syncLocalIngestorGeminiUsage(
    workerId: string,
    reportSnapshot: Record<string, unknown> | null | undefined,
    now: Date = new Date(),
  ): Promise<void> {
    if (!reportSnapshot || typeof reportSnapshot !== 'object') return;
    const summaryRaw = reportSnapshot.summary;
    if (!summaryRaw || typeof summaryRaw !== 'object' || Array.isArray(summaryRaw)) return;
    const summary = summaryRaw as Record<string, unknown>;

    const dateIso =
      typeof summary.today_date_iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(summary.today_date_iso)
        ? summary.today_date_iso
        : null;
    const rawRequests = summary.today_requests_used;
    const rawTokens = summary.today_tokens_estimated;
    const requestsUsed =
      typeof rawRequests === 'number' && Number.isFinite(rawRequests)
        ? Math.max(0, Math.round(rawRequests))
        : 0;
    const tokensEstimated =
      typeof rawTokens === 'number' && Number.isFinite(rawTokens)
        ? Math.max(0, Math.round(rawTokens))
        : 0;

    if (!dateIso || (requestsUsed === 0 && tokensEstimated === 0)) return;

    const cleanWorkerId = workerId.trim() || 'default';
    const todayIso = now.toISOString().slice(0, 10);
    const eventTimestamp =
      dateIso === todayIso ? now : new Date(`${dateIso}T12:00:00.000Z`);

    try {
      const existing = await this.db
        .select({
          id: integrationUsageEvents.id,
          requestsCount: integrationUsageEvents.requestsCount,
          inputTokens: integrationUsageEvents.inputTokens,
        })
        .from(integrationUsageEvents)
        .where(
          and(
            eq(integrationUsageEvents.provider, 'GEMINI'),
            eq(integrationUsageEvents.operation, 'LOCAL_INGESTOR_DAILY'),
            sql`${integrationUsageEvents.metadataJson}->>'workerId' = ${cleanWorkerId}`,
            sql`${integrationUsageEvents.metadataJson}->>'dateIso' = ${dateIso}`,
          ),
        )
        .limit(1);

      const current = existing[0];
      if (current) {
        if (
          current.requestsCount === requestsUsed &&
          (current.inputTokens ?? 0) === tokensEstimated
        ) {
          return;
        }
        await this.db
          .update(integrationUsageEvents)
          .set({
            requestsCount: requestsUsed,
            inputTokens: tokensEstimated,
            outputTokens: 0,
            metadataJson: {
              source: 'local-ingestor',
              workerId: cleanWorkerId,
              dateIso,
              circuitOpen: Boolean(summary.today_circuit_open),
            },
          })
          .where(eq(integrationUsageEvents.id, current.id));
        try {
          invalidateAdminUsageCache();
        } catch {
          // Ignora fora do contexto de request (ex.: Vitest).
        }
        return;
      }

      await this.db.insert(integrationUsageEvents).values({
        provider: 'GEMINI',
        operation: 'LOCAL_INGESTOR_DAILY',
        status: 'SUCCESS',
        requestsCount: requestsUsed,
        inputTokens: tokensEstimated,
        outputTokens: 0,
        bytesDelta: null,
        durationMs: null,
        metadataJson: {
          source: 'local-ingestor',
          workerId: cleanWorkerId,
          dateIso,
          circuitOpen: Boolean(summary.today_circuit_open),
        },
        createdAt: eventTimestamp,
      });
      try {
        invalidateAdminUsageCache();
      } catch {
        // Ignora fora do contexto de request (ex.: Vitest).
      }
    } catch (err) {
      console.error('[usage-telemetry] Falha silenciosa ao sincronizar Gemini local:', err);
    }
  }

  async getLimitsConfig(): Promise<IntegrationLimitsConfigDto> {
    try {
      const rows = await this.db
        .select()
        .from(integrationLimitsConfig)
        .where(eq(integrationLimitsConfig.id, CONFIG_ID))
        .limit(1);

      const row = rows[0];
      if (!row) {
        return { ...DEFAULT_LIMITS_CONFIG, updatedAt: null };
      }

      return {
        geminiDailyRequestLimit: row.geminiDailyRequestLimit,
        geminiDailyTokenLimit: row.geminiDailyTokenLimit,
        geminiCircuitBreakerPct: row.geminiCircuitBreakerPct,
        geminiCircuitBreakerEnabled: row.geminiCircuitBreakerEnabled,
        neonStorageLimitMb: row.neonStorageLimitMb,
        r2StorageLimitMb: row.r2StorageLimitMb,
        r2MonthlyClassALimit: row.r2MonthlyClassALimit,
        r2MonthlyClassBLimit: row.r2MonthlyClassBLimit,
        renderMonthlyHoursLimit: row.renderMonthlyHoursLimit,
        visionMonthlyPagesLimit: row.visionMonthlyPagesLimit,
        visionCircuitBreakerPct: row.visionCircuitBreakerPct,
        ocrSpaceDailyRequestLimit: row.ocrSpaceDailyRequestLimit,
        ocrSpaceMonthlyRequestLimit: row.ocrSpaceMonthlyRequestLimit,
        ocrSpaceCircuitBreakerPct: row.ocrSpaceCircuitBreakerPct,
        updatedAt: row.updatedAt.toISOString(),
      };
    } catch {
      return { ...DEFAULT_LIMITS_CONFIG, updatedAt: null };
    }
  }

  async updateLimitsConfig(
    adminUserId: string,
    rawInput: UpdateLimitsConfigInput,
  ): Promise<IntegrationLimitsConfigDto> {
    const patch = updateLimitsConfigSchema.parse(rawInput);
    const before = await this.getLimitsConfig();
    const now = new Date();

    const merged = {
      geminiDailyRequestLimit:
        patch.geminiDailyRequestLimit ?? before.geminiDailyRequestLimit,
      geminiDailyTokenLimit: patch.geminiDailyTokenLimit ?? before.geminiDailyTokenLimit,
      geminiCircuitBreakerPct:
        patch.geminiCircuitBreakerPct ?? before.geminiCircuitBreakerPct,
      geminiCircuitBreakerEnabled:
        patch.geminiCircuitBreakerEnabled ?? before.geminiCircuitBreakerEnabled,
      neonStorageLimitMb: patch.neonStorageLimitMb ?? before.neonStorageLimitMb,
      r2StorageLimitMb: patch.r2StorageLimitMb ?? before.r2StorageLimitMb,
      r2MonthlyClassALimit: patch.r2MonthlyClassALimit ?? before.r2MonthlyClassALimit,
      r2MonthlyClassBLimit: patch.r2MonthlyClassBLimit ?? before.r2MonthlyClassBLimit,
      renderMonthlyHoursLimit:
        patch.renderMonthlyHoursLimit ?? before.renderMonthlyHoursLimit,
      visionMonthlyPagesLimit:
        patch.visionMonthlyPagesLimit ?? before.visionMonthlyPagesLimit,
      visionCircuitBreakerPct:
        patch.visionCircuitBreakerPct ?? before.visionCircuitBreakerPct,
      ocrSpaceDailyRequestLimit:
        patch.ocrSpaceDailyRequestLimit ?? before.ocrSpaceDailyRequestLimit,
      ocrSpaceMonthlyRequestLimit:
        patch.ocrSpaceMonthlyRequestLimit ?? before.ocrSpaceMonthlyRequestLimit,
      ocrSpaceCircuitBreakerPct:
        patch.ocrSpaceCircuitBreakerPct ?? before.ocrSpaceCircuitBreakerPct,
    };

    const existingRows = await this.db
      .select({ id: integrationLimitsConfig.id })
      .from(integrationLimitsConfig)
      .where(eq(integrationLimitsConfig.id, CONFIG_ID))
      .limit(1);

    if (existingRows.length > 0) {
      await this.db
        .update(integrationLimitsConfig)
        .set({ ...merged, updatedAt: now, updatedBy: adminUserId })
        .where(eq(integrationLimitsConfig.id, CONFIG_ID));
    } else {
      await this.db.insert(integrationLimitsConfig).values({
        id: CONFIG_ID,
        ...merged,
        updatedAt: now,
        updatedBy: adminUserId,
      });
    }

    invalidateAdminUsageCache();

    await runAfterResponse(async () => {
      await this.auditRepo.record(adminUserId, {
        entityType: 'USER',
        entityId: adminUserId,
        action: 'INTEGRATION_LIMITS_UPDATED',
        beforeJson: before as unknown as Record<string, unknown>,
        afterJson: { ...merged, updatedAt: now.toISOString() },
      });
    });

    return { ...merged, updatedAt: now.toISOString() };
  }

  /**
   * Circuit breaker diario do Gemini: evita estourar cota gratuita.
   */
  async checkGeminiQuota(now: Date = new Date()): Promise<GeminiQuotaCheckResult> {
    const limits = await this.getLimitsConfig();
    const todayStart = startOfUtcDay(now);

    const rows = await this.db
      .select({
        requests: sql<number>`coalesce(sum(${integrationUsageEvents.requestsCount}) filter (where ${integrationUsageEvents.operation} <> 'CACHE_HIT' and ${integrationUsageEvents.status} <> 'BLOCKED_BY_LIMIT'), 0)::int`,
        inputTokens: sql<number>`coalesce(sum(${integrationUsageEvents.inputTokens}), 0)::int`,
        outputTokens: sql<number>`coalesce(sum(${integrationUsageEvents.outputTokens}), 0)::int`,
      })
      .from(integrationUsageEvents)
      .where(
        and(
          eq(integrationUsageEvents.provider, 'GEMINI'),
          gte(integrationUsageEvents.createdAt, todayStart),
        ),
      );

    const requestsToday = Number(rows[0]?.requests ?? 0);
    const tokensToday =
      Number(rows[0]?.inputTokens ?? 0) + Number(rows[0]?.outputTokens ?? 0);
    const requestsPct = calcPct(requestsToday, limits.geminiDailyRequestLimit);
    const tokensPct = calcPct(tokensToday, limits.geminiDailyTokenLimit);

    if (
      limits.geminiCircuitBreakerEnabled &&
      (requestsPct >= limits.geminiCircuitBreakerPct ||
        tokensPct >= limits.geminiCircuitBreakerPct)
    ) {
      return {
        allowed: false,
        reason: CIRCUIT_BREAKER_MESSAGE,
        requestsToday,
        tokensToday,
        requestLimit: limits.geminiDailyRequestLimit,
        tokenLimit: limits.geminiDailyTokenLimit,
        requestsPct,
        tokensPct,
        circuitBreakerPct: limits.geminiCircuitBreakerPct,
        circuitBreakerEnabled: limits.geminiCircuitBreakerEnabled,
      };
    }

    return {
      allowed: true,
      reason: null,
      requestsToday,
      tokensToday,
      requestLimit: limits.geminiDailyRequestLimit,
      tokenLimit: limits.geminiDailyTokenLimit,
      requestsPct,
      tokensPct,
      circuitBreakerPct: limits.geminiCircuitBreakerPct,
      circuitBreakerEnabled: limits.geminiCircuitBreakerEnabled,
    };
  }

  /**
   * Reserva cota de IA de forma atomica (Decisoes 4 e 29):
   * - Expira reservas ociosas/vencidas automaticamente.
   * - Protege 20% da cota diaria para correcoes ja em andamento (`isInFlightJob = true`).
   * - Impede que uma unica prova monopolize toda a cota diaria.
   * - Distingue esgotamento diario de indisponibilidade temporaria.
   */
  async reserveGeminiQuota(
    input: GeminiQuotaReservationInput,
  ): Promise<GeminiQuotaReservationResult> {
    const now = input.now ?? new Date();
    const requestedRequests = Math.max(1, Math.round(input.requestedRequests ?? 1));
    const requestedTokens = Math.max(100, Math.round(input.requestedTokens ?? 2000));
    const ttlSeconds = Math.max(30, Math.min(900, input.ttlSeconds ?? DEFAULT_RESERVATION_TTL_SECONDS));
    const todayStart = startOfUtcDay(now);

    const limits = await this.getLimitsConfig();
    const effectiveRequestLimit = limits.geminiCircuitBreakerEnabled
      ? Math.max(1, Math.floor((limits.geminiDailyRequestLimit * limits.geminiCircuitBreakerPct) / 100))
      : limits.geminiDailyRequestLimit;
    const effectiveTokenLimit = limits.geminiCircuitBreakerEnabled
      ? Math.max(1000, Math.floor((limits.geminiDailyTokenLimit * limits.geminiCircuitBreakerPct) / 100))
      : limits.geminiDailyTokenLimit;

    return withLocalReservationLock(async () => {
      return this.db.transaction(async (tx) => {
        // Lock transacional no PostgreSQL/Neon; evita erro em drivers sem suporte via savepoint/flag
        if (!process.env.VITEST) {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(${QUOTA_ADVISORY_LOCK_KEY})`);
        }

        // 1. Libera reservas expiradas
        await tx
          .update(aiQuotaReservations)
          .set({ status: 'EXPIRED', updatedAt: now })
          .where(
            and(
              eq(aiQuotaReservations.provider, 'GEMINI'),
              eq(aiQuotaReservations.status, 'RESERVED'),
              lt(aiQuotaReservations.expiresAt, now),
            ),
          );

        const [usageRows, activeResRows, jobResRows] = await Promise.all([
          tx
            .select({
              requests: sql<number>`coalesce(sum(${integrationUsageEvents.requestsCount}) filter (where ${integrationUsageEvents.operation} <> 'CACHE_HIT' and ${integrationUsageEvents.status} <> 'BLOCKED_BY_LIMIT'), 0)::int`,
              inputTokens: sql<number>`coalesce(sum(${integrationUsageEvents.inputTokens}), 0)::int`,
              outputTokens: sql<number>`coalesce(sum(${integrationUsageEvents.outputTokens}), 0)::int`,
            })
            .from(integrationUsageEvents)
            .where(
              and(
                eq(integrationUsageEvents.provider, 'GEMINI'),
                gte(integrationUsageEvents.createdAt, todayStart),
              ),
            ),
          tx
            .select({
              reservedRequests: sql<number>`coalesce(sum(${aiQuotaReservations.reservedRequests}), 0)::int`,
              reservedTokens: sql<number>`coalesce(sum(${aiQuotaReservations.reservedTokens}), 0)::int`,
            })
            .from(aiQuotaReservations)
            .where(
              and(
                eq(aiQuotaReservations.provider, 'GEMINI'),
                eq(aiQuotaReservations.status, 'RESERVED'),
              ),
            ),
          input.jobId
            ? tx
                .select({
                  jobRequests: sql<number>`coalesce(sum(coalesce(${aiQuotaReservations.actualRequests}, ${aiQuotaReservations.reservedRequests})), 0)::int`,
                })
                .from(aiQuotaReservations)
                .where(
                  and(
                    eq(aiQuotaReservations.provider, 'GEMINI'),
                    eq(aiQuotaReservations.jobId, input.jobId),
                    sql`${aiQuotaReservations.status} IN ('RESERVED', 'COMMITTED')`,
                  ),
                )
            : Promise.resolve([{ jobRequests: 0 }]),
        ]);

        const usedRequests = Number(usageRows[0]?.requests ?? 0);
        const usedTokens =
          Number(usageRows[0]?.inputTokens ?? 0) + Number(usageRows[0]?.outputTokens ?? 0);
        const reservedRequests = Number(activeResRows[0]?.reservedRequests ?? 0);
        const reservedTokens = Number(activeResRows[0]?.reservedTokens ?? 0);
        const jobRequestsAlready = Number(jobResRows[0]?.jobRequests ?? 0);

        const totalRequestsIfGranted = usedRequests + reservedRequests + requestedRequests;
        const totalTokensIfGranted = usedTokens + reservedTokens + requestedTokens;
        const remainingRequests = Math.max(0, effectiveRequestLimit - usedRequests - reservedRequests);
        const remainingTokens = Math.max(0, effectiveTokenLimit - usedTokens - reservedTokens);

        // 2. Esgotamento diario real
        if (
          totalRequestsIfGranted > effectiveRequestLimit ||
          totalTokensIfGranted > effectiveTokenLimit
        ) {
          return {
            allowed: false,
            reservationId: null,
            errorCode: 'AI_DAILY_QUOTA_EXHAUSTED',
            reason: AI_DAILY_QUOTA_EXHAUSTED_MESSAGE,
            remainingRequests,
            remainingTokens,
          };
        }

        // 3. Protecao da fatia reservada para correcoes ja em curso (20% quando limite >= 5)
        const protectedSlice =
          effectiveRequestLimit >= 5 ? Math.max(1, Math.floor(effectiveRequestLimit * IN_FLIGHT_RESERVE_PCT)) : 0;
        const isJobInFlight = Boolean(input.isInFlightJob) || jobRequestsAlready > 0;
        if (
          !isJobInFlight &&
          protectedSlice > 0 &&
          effectiveRequestLimit - totalRequestsIfGranted < protectedSlice
        ) {
          return {
            allowed: false,
            reservationId: null,
            errorCode: 'AI_INFLIGHT_RESERVED',
            reason:
              'Parte da cota de IA está reservada para correções em andamento. Aguarde alguns instantes ou tente novamente mais tarde.',
            remainingRequests,
            remainingTokens,
          };
        }

        // 4. Teto por prova para impedir monopolizacao
        const maxPerJob = Math.min(15, Math.max(3, Math.floor(effectiveRequestLimit * 0.25)));
        if (input.jobId && jobRequestsAlready + requestedRequests > maxPerJob) {
          return {
            allowed: false,
            reservationId: null,
            errorCode: 'AI_JOB_CAP_REACHED',
            reason:
              'Esta prova atingiu o limite máximo de consultas à IA por correção para preservar a cota compartilhada.',
            remainingRequests,
            remainingTokens,
          };
        }

        const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);
        const [created] = await tx
          .insert(aiQuotaReservations)
          .values({
            provider: 'GEMINI',
            jobId: input.jobId ?? null,
            userId: input.userId ?? null,
            operation: input.operation,
            reservedRequests: requestedRequests,
            reservedTokens: requestedTokens,
            status: 'RESERVED',
            expiresAt,
            createdAt: now,
            updatedAt: now,
          })
          .returning({ id: aiQuotaReservations.id });

        return {
          allowed: true,
          reservationId: created!.id,
          errorCode: null,
          reason: null,
          remainingRequests: Math.max(0, effectiveRequestLimit - totalRequestsIfGranted),
          remainingTokens: Math.max(0, effectiveTokenLimit - totalTokensIfGranted),
        };
      });
    });
  }

  async commitQuotaReservation(
    reservationId: string | null | undefined,
    actualRequests: number,
    actualTokens: number,
  ): Promise<void> {
    if (!reservationId) return;
    try {
      await this.db
        .update(aiQuotaReservations)
        .set({
          status: 'COMMITTED',
          actualRequests: Math.max(0, Math.round(actualRequests)),
          actualTokens: Math.max(0, Math.round(actualTokens)),
          updatedAt: new Date(),
        })
        .where(eq(aiQuotaReservations.id, reservationId));
    } catch (err) {
      console.error('[usage-telemetry] Falha ao confirmar reserva de cota:', err);
    }
  }

  async releaseQuotaReservation(reservationId: string | null | undefined): Promise<void> {
    if (!reservationId) return;
    try {
      await this.db
        .update(aiQuotaReservations)
        .set({
          status: 'RELEASED',
          actualRequests: 0,
          actualTokens: 0,
          updatedAt: new Date(),
        })
        .where(eq(aiQuotaReservations.id, reservationId));
    } catch (err) {
      console.error('[usage-telemetry] Falha ao liberar reserva de cota:', err);
    }
  }

  /**
   * Circuit breaker mensal do Google Cloud Vision (cota grátis: 1.000 páginas/mês).
   */
  async checkVisionQuota(now: Date = new Date()): Promise<VisionQuotaCheckResult> {
    const limits = await this.getLimitsConfig();
    const monthStart = startOfUtcMonth(now);

    const rows = await this.db
      .select({
        pages: sql<number>`coalesce(sum(${integrationUsageEvents.requestsCount}) filter (where ${integrationUsageEvents.operation} = 'OCR_PAGES' and ${integrationUsageEvents.status} = 'SUCCESS'), 0)::int`,
      })
      .from(integrationUsageEvents)
      .where(
        and(
          eq(integrationUsageEvents.provider, 'GOOGLE_VISION'),
          gte(integrationUsageEvents.createdAt, monthStart),
        ),
      );

    const pagesThisMonth = Number(rows[0]?.pages ?? 0);
    const pagesPct = calcPct(pagesThisMonth, limits.visionMonthlyPagesLimit);

    if (pagesPct >= limits.visionCircuitBreakerPct) {
      return {
        allowed: false,
        reason: VISION_CIRCUIT_BREAKER_MESSAGE,
        pagesThisMonth,
        monthlyLimit: limits.visionMonthlyPagesLimit,
        pagesPct,
        circuitBreakerPct: limits.visionCircuitBreakerPct,
      };
    }

    return {
      allowed: true,
      reason: null,
      pagesThisMonth,
      monthlyLimit: limits.visionMonthlyPagesLimit,
      pagesPct,
      circuitBreakerPct: limits.visionCircuitBreakerPct,
    };
  }

  /**
   * Circuit breaker diario e mensal do OCR.space (plano gratis: 500 req/dia, 25.000 req/mes).
   */
  async checkOcrSpaceQuota(now: Date = new Date()): Promise<OcrSpaceQuotaCheckResult> {
    const limits = await this.getLimitsConfig();
    const todayStart = startOfUtcDay(now);
    const monthStart = startOfUtcMonth(now);

    const rows = await this.db
      .select({
        requestsToday: sql<number>`coalesce(sum(${integrationUsageEvents.requestsCount}) filter (where ${integrationUsageEvents.operation} = 'OCR_REQUESTS' and ${integrationUsageEvents.status} = 'SUCCESS' and ${integrationUsageEvents.createdAt} >= ${todayStart}), 0)::int`,
        requestsThisMonth: sql<number>`coalesce(sum(${integrationUsageEvents.requestsCount}) filter (where ${integrationUsageEvents.operation} = 'OCR_REQUESTS' and ${integrationUsageEvents.status} = 'SUCCESS'), 0)::int`,
      })
      .from(integrationUsageEvents)
      .where(
        and(
          eq(integrationUsageEvents.provider, 'OCR_SPACE'),
          gte(integrationUsageEvents.createdAt, monthStart),
        ),
      );

    const requestsToday = Number(rows[0]?.requestsToday ?? 0);
    const requestsThisMonth = Number(rows[0]?.requestsThisMonth ?? 0);
    const dailyPct = calcPct(requestsToday, limits.ocrSpaceDailyRequestLimit);
    const monthlyPct = calcPct(requestsThisMonth, limits.ocrSpaceMonthlyRequestLimit);

    if (
      dailyPct >= limits.ocrSpaceCircuitBreakerPct ||
      monthlyPct >= limits.ocrSpaceCircuitBreakerPct
    ) {
      return {
        allowed: false,
        reason: OCR_SPACE_CIRCUIT_BREAKER_MESSAGE,
        requestsToday,
        requestsThisMonth,
        dailyLimit: limits.ocrSpaceDailyRequestLimit,
        monthlyLimit: limits.ocrSpaceMonthlyRequestLimit,
        dailyPct,
        monthlyPct,
        circuitBreakerPct: limits.ocrSpaceCircuitBreakerPct,
      };
    }

    return {
      allowed: true,
      reason: null,
      requestsToday,
      requestsThisMonth,
      dailyLimit: limits.ocrSpaceDailyRequestLimit,
      monthlyLimit: limits.ocrSpaceMonthlyRequestLimit,
      dailyPct,
      monthlyPct,
      circuitBreakerPct: limits.ocrSpaceCircuitBreakerPct,
    };
  }

  private async queryNeonSizeMb(): Promise<number | null> {
    try {
      const res = await this.db.execute(
        sql`SELECT pg_database_size(current_database())::bigint AS bytes`,
      );
      const firstRow = (res as { rows?: Array<{ bytes?: unknown }> }).rows?.[0];
      const bytes = Number(firstRow?.bytes ?? 0);
      if (!Number.isFinite(bytes) || bytes <= 0) return null;
      return Math.round((bytes / (1024 * 1024)) * 100) / 100;
    } catch {
      return null;
    }
  }

  async getDashboardSummary(
    periodDays: 1 | 7 | 30 = 30,
    now: Date = new Date(),
  ): Promise<UsageDashboardSummaryDto> {
    const todayStart = startOfUtcDay(now);
    const monthStart = startOfUtcMonth(now);
    const periodStart = new Date(todayStart.getTime() - (periodDays - 1) * 24 * 60 * 60 * 1000);
    const earliestFetch = periodStart < monthStart ? periodStart : monthStart;

    const [
      limits,
      events,
      r2DeltaRows,
      neonSizeMb,
      qbCountRows,
      examCountRows,
      jobCountRows,
      jobsInPeriodRows,
    ] = await Promise.all([
      this.getLimitsConfig(),
      this.db
        .select({
          provider: integrationUsageEvents.provider,
          operation: integrationUsageEvents.operation,
          status: integrationUsageEvents.status,
          requestsCount: integrationUsageEvents.requestsCount,
          inputTokens: integrationUsageEvents.inputTokens,
          outputTokens: integrationUsageEvents.outputTokens,
          durationMs: integrationUsageEvents.durationMs,
          createdAt: integrationUsageEvents.createdAt,
        })
        .from(integrationUsageEvents)
        .where(gte(integrationUsageEvents.createdAt, earliestFetch)),
      this.db
        .select({
          bytes: sql<number>`coalesce(sum(${integrationUsageEvents.bytesDelta}), 0)::bigint`,
        })
        .from(integrationUsageEvents)
        .where(eq(integrationUsageEvents.provider, 'R2')),
      this.queryNeonSizeMb(),
      this.db.select({ total: sql<number>`count(*)::int` }).from(qbQuestions),
      this.db.select({ total: sql<number>`count(*)::int` }).from(exams),
      this.db.select({ total: sql<number>`count(*)::int` }).from(processingJobs),
      this.db
        .select({ total: sql<number>`count(*)::int` })
        .from(processingJobs)
        .where(gte(processingJobs.createdAt, periodStart)),
    ]);

    const r2TotalBytes = Math.max(0, Number(r2DeltaRows[0]?.bytes ?? 0));
    const r2StorageUsedMb = Math.round((r2TotalBytes / (1024 * 1024)) * 100) / 100;

    let geminiRequestsToday = 0;
    let geminiRequestsInPeriod = 0;
    let geminiInputTokensToday = 0;
    let geminiOutputTokensToday = 0;
    let geminiTokensInPeriod = 0;
    let rateLimitedCount = 0;
    let blockedByLimitCount = 0;
    let cacheHitsCount = 0;

    let r2ClassACountMonth = 0;
    let r2ClassBCountMonth = 0;

    let renderExtractionsInPeriod = 0;
    let renderDurationSum = 0;
    let renderDurationCount = 0;
    const renderMonthTimestamps: Date[] = [];

    let visionPagesThisMonth = 0;
    let visionPagesInPeriod = 0;
    let visionBlockedCount = 0;

    let ocrSpaceRequestsToday = 0;
    let ocrSpaceRequestsThisMonth = 0;
    let ocrSpaceRequestsInPeriod = 0;
    let ocrSpaceBlockedCount = 0;

    let eventsRecordedInPeriod = 0;

    // Pre-popula serie diaria
    const seriesMap = new Map<string, UsageDailyPoint>();
    for (let i = periodDays - 1; i >= 0; i -= 1) {
      const d = new Date(todayStart.getTime() - i * 24 * 60 * 60 * 1000);
      const key = isoDateKey(d);
      seriesMap.set(key, {
        date: key,
        geminiRequests: 0,
        geminiTokens: 0,
        renderExtractions: 0,
        cacheHits: 0,
      });
    }

    for (const ev of events) {
      const ts = ev.createdAt;
      const inPeriod = ts >= periodStart;
      const isToday = ts >= todayStart;
      const inMonth = ts >= monthStart;
      const dayPoint = seriesMap.get(isoDateKey(ts));

      if (inPeriod) eventsRecordedInPeriod += 1;

      if (ev.provider === 'GEMINI') {
        const isCacheHit = ev.operation === 'CACHE_HIT';
        const isBlocked = ev.status === 'BLOCKED_BY_LIMIT';
        const reqs = ev.requestsCount || 1;
        const toks = (ev.inputTokens ?? 0) + (ev.outputTokens ?? 0);

        if (isCacheHit) {
          if (inPeriod) {
            cacheHitsCount += reqs;
            if (dayPoint) dayPoint.cacheHits += reqs;
          }
          continue;
        }
        if (isBlocked) {
          if (inPeriod) blockedByLimitCount += reqs;
          continue;
        }
        if (ev.status === 'RATE_LIMITED' && inPeriod) {
          rateLimitedCount += reqs;
        }
        if (isToday) {
          geminiRequestsToday += reqs;
          geminiInputTokensToday += ev.inputTokens ?? 0;
          geminiOutputTokensToday += ev.outputTokens ?? 0;
        }
        if (inPeriod) {
          geminiRequestsInPeriod += reqs;
          geminiTokensInPeriod += toks;
          if (dayPoint) {
            dayPoint.geminiRequests += reqs;
            dayPoint.geminiTokens += toks;
          }
        }
      } else if (ev.provider === 'R2' && inMonth) {
        if (ev.operation === 'PUT_OBJECT' || ev.operation === 'LIST_OBJECTS') {
          r2ClassACountMonth += ev.requestsCount || 1;
        } else if (ev.operation === 'GET_OBJECT' || ev.operation === 'HEAD_OBJECT') {
          r2ClassBCountMonth += ev.requestsCount || 1;
        }
      } else if (ev.provider === 'GOOGLE_VISION') {
        const pages = ev.requestsCount || 1;
        if (ev.status === 'BLOCKED_BY_LIMIT') {
          if (inPeriod) visionBlockedCount += 1;
        } else if (ev.operation === 'OCR_PAGES' && ev.status === 'SUCCESS') {
          if (inMonth) visionPagesThisMonth += pages;
          if (inPeriod) visionPagesInPeriod += pages;
        }
      } else if (ev.provider === 'OCR_SPACE') {
        const reqs = ev.requestsCount || 1;
        if (ev.status === 'BLOCKED_BY_LIMIT') {
          if (inPeriod) ocrSpaceBlockedCount += 1;
        } else if (ev.operation === 'OCR_REQUESTS' && ev.status === 'SUCCESS') {
          if (isToday) ocrSpaceRequestsToday += reqs;
          if (inMonth) ocrSpaceRequestsThisMonth += reqs;
          if (inPeriod) ocrSpaceRequestsInPeriod += reqs;
        }
      } else if (ev.provider === 'RENDER') {
        if (inMonth) {
          renderMonthTimestamps.push(ts);
        }
        if (inPeriod) {
          renderExtractionsInPeriod += ev.requestsCount || 1;
          if (typeof ev.durationMs === 'number' && ev.durationMs >= 0) {
            renderDurationSum += ev.durationMs;
            renderDurationCount += 1;
          }
          if (dayPoint) {
            dayPoint.renderExtractions += ev.requestsCount || 1;
          }
        }
      }
    }

    const geminiTokensToday = geminiInputTokensToday + geminiOutputTokensToday;
    const renderActiveHoursMonth = estimateRenderActiveHours(renderMonthTimestamps, 15);

    return {
      periodDays,
      limits,
      gemini: {
        requestsToday: geminiRequestsToday,
        requestsInPeriod: geminiRequestsInPeriod,
        inputTokensToday: geminiInputTokensToday,
        outputTokensToday: geminiOutputTokensToday,
        tokensToday: geminiTokensToday,
        tokensInPeriod: geminiTokensInPeriod,
        rateLimitedCount,
        blockedByLimitCount,
        cacheHitsCount,
        estimatedSavedRequests: cacheHitsCount * ESTIMATED_AVG_BATCHES_PER_CACHE_HIT,
        estimatedSavedTokens: cacheHitsCount * ESTIMATED_AVG_TOKENS_PER_CACHE_HIT,
        requestsPct: calcPct(geminiRequestsToday, limits.geminiDailyRequestLimit),
        tokensPct: calcPct(geminiTokensToday, limits.geminiDailyTokenLimit),
      },
      neon: {
        storageUsedMb: neonSizeMb,
        storageLimitMb: limits.neonStorageLimitMb,
        storagePct: neonSizeMb !== null ? calcPct(neonSizeMb, limits.neonStorageLimitMb) : null,
        rowCounts: {
          qbQuestions: Number(qbCountRows[0]?.total ?? 0),
          exams: Number(examCountRows[0]?.total ?? 0),
          processingJobs: Number(jobCountRows[0]?.total ?? 0),
        },
      },
      r2: {
        storageUsedMb: r2StorageUsedMb,
        storageLimitMb: limits.r2StorageLimitMb,
        storagePct: calcPct(r2StorageUsedMb, limits.r2StorageLimitMb),
        classACountMonth: r2ClassACountMonth,
        classALimitMonth: limits.r2MonthlyClassALimit,
        classAPct: calcPct(r2ClassACountMonth, limits.r2MonthlyClassALimit),
        classBCountMonth: r2ClassBCountMonth,
        classBLimitMonth: limits.r2MonthlyClassBLimit,
        classBPct: calcPct(r2ClassBCountMonth, limits.r2MonthlyClassBLimit),
      },
      render: {
        extractionsInPeriod: renderExtractionsInPeriod,
        avgDurationMs:
          renderDurationCount > 0 ? Math.round(renderDurationSum / renderDurationCount) : null,
        activeHoursMonth: renderActiveHoursMonth,
        hoursLimitMonth: limits.renderMonthlyHoursLimit,
        hoursPct: calcPct(renderActiveHoursMonth, limits.renderMonthlyHoursLimit),
      },
      vercel: {
        jobsProcessedInPeriod: Number(jobsInPeriodRows[0]?.total ?? 0),
        eventsRecordedInPeriod,
      },
      vision: {
        pagesThisMonth: visionPagesThisMonth,
        pagesInPeriod: visionPagesInPeriod,
        monthlyLimit: limits.visionMonthlyPagesLimit,
        pagesPct: calcPct(visionPagesThisMonth, limits.visionMonthlyPagesLimit),
        circuitBreakerPct: limits.visionCircuitBreakerPct,
        blockedByLimitCount: visionBlockedCount,
      },
      ocrSpace: {
        requestsToday: ocrSpaceRequestsToday,
        requestsThisMonth: ocrSpaceRequestsThisMonth,
        requestsInPeriod: ocrSpaceRequestsInPeriod,
        dailyLimit: limits.ocrSpaceDailyRequestLimit,
        monthlyLimit: limits.ocrSpaceMonthlyRequestLimit,
        dailyPct: calcPct(ocrSpaceRequestsToday, limits.ocrSpaceDailyRequestLimit),
        monthlyPct: calcPct(ocrSpaceRequestsThisMonth, limits.ocrSpaceMonthlyRequestLimit),
        circuitBreakerPct: limits.ocrSpaceCircuitBreakerPct,
        blockedByLimitCount: ocrSpaceBlockedCount,
      },
      dailySeries: Array.from(seriesMap.values()),
    };
  }
}
