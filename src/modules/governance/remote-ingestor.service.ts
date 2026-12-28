import 'server-only';
import { and, asc, desc, eq, inArray, lt, or, sql } from 'drizzle-orm';
import { AuditRepository } from '@/server/audit/repository';
import { UsageTelemetryService } from '@/modules/usage/service';
import type { AppDatabase } from '@/server/db';
import {
  ingestorRemoteRuns,
  ingestorWorkers,
  type IngestorRemoteCommand,
  type IngestorRemoteRunRecord,
  type IngestorRemoteRunStatus,
  type IngestorWorkerRecord,
  type IngestorWorkerStatus,
} from '@/server/db/schema/ingestor-control';
import { runAfterResponse } from '@/server/runtime/after';
import {
  ACTIVE_RUN_STATUSES,
  appendLogRingBuffer,
  enqueueRunInputSchema,
  redactIngestorSecrets,
  STALE_RUN_TIMEOUT_MS,
  TERMINAL_RUN_STATUSES,
  WORKER_OFFLINE_THRESHOLD_MS,
  type AppendRunLogInput,
  type ClaimedRunPayloadDto,
  type EnqueueRunInput,
  type FinishRunInput,
  type IngestorControlStateDto,
  type IngestorRemoteRunDetailDto,
  type IngestorRemoteRunSummaryDto,
  type IngestorWorkerDto,
  type WorkerHeartbeatInput,
} from './remote-ingestor.types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class RemoteIngestorNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RemoteIngestorNotFoundError';
  }
}

export class RemoteIngestorConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RemoteIngestorConflictError';
  }
}

function assertRunUuid(runId: string): string {
  const trimmed = runId.trim();
  if (!UUID_RE.test(trimmed)) {
    throw new RemoteIngestorNotFoundError('ID de execução inválido.');
  }
  return trimmed;
}

function deriveWorkerStatus(
  record: Pick<IngestorWorkerRecord, 'status' | 'lastHeartbeatAt' | 'currentRunId'>,
  nowMs: number,
): IngestorWorkerStatus {
  const ageMs = nowMs - record.lastHeartbeatAt.getTime();
  if (ageMs > WORKER_OFFLINE_THRESHOLD_MS) {
    return 'OFFLINE';
  }
  if (record.currentRunId) {
    return 'BUSY';
  }
  return record.status === 'OFFLINE' ? 'ONLINE' : (record.status as IngestorWorkerStatus);
}

function mapWorkerDto(record: IngestorWorkerRecord, nowMs: number): IngestorWorkerDto {
  return {
    id: record.id,
    hostname: record.hostname,
    appVersion: record.appVersion ?? null,
    lakeRoot: record.lakeRoot ?? null,
    status: deriveWorkerStatus(record, nowMs),
    currentRunId: record.currentRunId ?? null,
    lastHeartbeatAt: record.lastHeartbeatAt.toISOString(),
    lastReportJson: record.lastReportJson ?? null,
    updatedAt: record.updatedAt.toISOString(),
  };
}

function mapRunSummaryDto(
  row: Omit<IngestorRemoteRunRecord, 'logTail'>,
): IngestorRemoteRunSummaryDto {
  return {
    id: row.id,
    workerId: row.workerId ?? null,
    command: row.command as IngestorRemoteCommand,
    argsJson: row.argsJson ?? {},
    status: row.status as IngestorRemoteRunStatus,
    requestedBy: row.requestedBy ?? null,
    exitCode: row.exitCode ?? null,
    logTruncated: row.logTruncated,
    summaryJson: row.summaryJson ?? null,
    errorMessage: row.errorMessage ?? null,
    createdAt: row.createdAt.toISOString(),
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
    lastLogAt: row.lastLogAt ? row.lastLogAt.toISOString() : null,
  };
}

function mapRunDetailDto(row: IngestorRemoteRunRecord): IngestorRemoteRunDetailDto {
  return {
    ...mapRunSummaryDto(row),
    logTail: row.logTail,
  };
}

export class RemoteIngestorService {
  private readonly auditRepo: AuditRepository;
  private readonly usageService: UsageTelemetryService;

  constructor(private readonly db: AppDatabase) {
    this.auditRepo = new AuditRepository(db);
    this.usageService = new UsageTelemetryService(db);
  }

  /**
   * Marca execucoes presas em `RUNNING`/`CANCEL_REQUESTED` sem sinal ha > 5 min como `TIMED_OUT`
   * e libera o worker correspondente para nao travar a fila quando o PC desligar abruptamente.
   */
  async expireStaleRuns(now: Date = new Date()): Promise<number> {
    const staleCutoff = new Date(now.getTime() - STALE_RUN_TIMEOUT_MS);

    const expired = await this.db
      .update(ingestorRemoteRuns)
      .set({
        status: 'TIMED_OUT',
        finishedAt: now,
        errorMessage: 'Execução expirada: sem heartbeat ou log do worker por mais de 5 minutos.',
      })
      .where(
        and(
          inArray(ingestorRemoteRuns.status, ['RUNNING', 'CANCEL_REQUESTED']),
          or(
            and(
              sql`${ingestorRemoteRuns.lastLogAt} IS NOT NULL`,
              lt(ingestorRemoteRuns.lastLogAt, staleCutoff),
            ),
            and(
              sql`${ingestorRemoteRuns.lastLogAt} IS NULL`,
              sql`${ingestorRemoteRuns.startedAt} IS NOT NULL`,
              lt(ingestorRemoteRuns.startedAt, staleCutoff),
            ),
          ),
        ),
      )
      .returning({ id: ingestorRemoteRuns.id, workerId: ingestorRemoteRuns.workerId });

    if (expired.length > 0) {
      const expiredIds = expired.map((r) => r.id);
      await this.db
        .update(ingestorWorkers)
        .set({
          status: 'ONLINE',
          currentRunId: null,
          updatedAt: now,
        })
        .where(inArray(ingestorWorkers.currentRunId, expiredIds));
    }

    return expired.length;
  }

  async getControlState(options: { runsLimit?: number; now?: Date } = {}): Promise<IngestorControlStateDto> {
    const now = options.now ?? new Date();
    const runsLimit = Math.min(30, Math.max(1, Math.round(options.runsLimit ?? 15)));
    const staleRunsExpired = await this.expireStaleRuns(now);

    const [workerRows, activeRunRows, recentRunRows] = await Promise.all([
      this.db
        .select()
        .from(ingestorWorkers)
        .orderBy(desc(ingestorWorkers.lastHeartbeatAt))
        .limit(1),
      this.db
        .select()
        .from(ingestorRemoteRuns)
        .where(inArray(ingestorRemoteRuns.status, [...ACTIVE_RUN_STATUSES]))
        .orderBy(desc(ingestorRemoteRuns.createdAt))
        .limit(1),
      // Projecao explicita sem `log_tail` para listagem leve
      this.db
        .select({
          id: ingestorRemoteRuns.id,
          workerId: ingestorRemoteRuns.workerId,
          command: ingestorRemoteRuns.command,
          argsJson: ingestorRemoteRuns.argsJson,
          status: ingestorRemoteRuns.status,
          requestedBy: ingestorRemoteRuns.requestedBy,
          exitCode: ingestorRemoteRuns.exitCode,
          logTruncated: ingestorRemoteRuns.logTruncated,
          summaryJson: ingestorRemoteRuns.summaryJson,
          errorMessage: ingestorRemoteRuns.errorMessage,
          createdAt: ingestorRemoteRuns.createdAt,
          startedAt: ingestorRemoteRuns.startedAt,
          finishedAt: ingestorRemoteRuns.finishedAt,
          lastLogAt: ingestorRemoteRuns.lastLogAt,
        })
        .from(ingestorRemoteRuns)
        .orderBy(desc(ingestorRemoteRuns.createdAt))
        .limit(runsLimit),
    ]);

    const worker = workerRows[0] ? mapWorkerDto(workerRows[0], now.getTime()) : null;
    const activeRun = activeRunRows[0] ? mapRunDetailDto(activeRunRows[0]) : null;
    const recentRuns = recentRunRows.map(mapRunSummaryDto);

    return {
      worker,
      activeRun,
      recentRuns,
      staleRunsExpired,
    };
  }

  async enqueueRun(
    rawInput: EnqueueRunInput,
    requestedByUserId: string,
    options: { now?: Date } = {},
  ): Promise<IngestorRemoteRunDetailDto> {
    const parsed = enqueueRunInputSchema.parse(rawInput);
    const now = options.now ?? new Date();
    await this.expireStaleRuns(now);

    const existingActive = await this.db
      .select({ id: ingestorRemoteRuns.id, status: ingestorRemoteRuns.status, command: ingestorRemoteRuns.command })
      .from(ingestorRemoteRuns)
      .where(inArray(ingestorRemoteRuns.status, [...ACTIVE_RUN_STATUSES]))
      .limit(1);

    if (existingActive[0]) {
      throw new RemoteIngestorConflictError(
        `Já existe uma execução ativa (${existingActive[0].command} — ${existingActive[0].status}). Aguarde ou cancele antes de iniciar outra.`,
      );
    }

    const [created] = await this.db
      .insert(ingestorRemoteRuns)
      .values({
        command: parsed.command,
        argsJson: parsed.args as Record<string, unknown>,
        status: 'PENDING',
        requestedBy: requestedByUserId,
        createdAt: now,
      })
      .returning();

    if (!created) {
      throw new Error('Falha ao enfileirar comando remoto.');
    }

    runAfterResponse(async () => {
      await this.auditRepo.record(requestedByUserId, {
        entityType: 'USER',
        entityId: requestedByUserId,
        action: 'INGESTOR_RUN_ENQUEUED',
        afterJson: {
          runId: created.id,
          command: parsed.command,
          args: parsed.args,
        },
        reason: `Comando remoto ${parsed.command} enfileirado via /admin.`,
      });
    });

    return mapRunDetailDto(created);
  }

  async getRunDetail(runId: string): Promise<IngestorRemoteRunDetailDto> {
    const validId = assertRunUuid(runId);
    const [row] = await this.db
      .select()
      .from(ingestorRemoteRuns)
      .where(eq(ingestorRemoteRuns.id, validId))
      .limit(1);

    if (!row) {
      throw new RemoteIngestorNotFoundError('Execução remota não encontrada.');
    }
    return mapRunDetailDto(row);
  }

  async requestCancelRun(
    runId: string,
    actorUserId: string,
    options: { now?: Date } = {},
  ): Promise<IngestorRemoteRunDetailDto> {
    const validId = assertRunUuid(runId);
    const now = options.now ?? new Date();

    const [existing] = await this.db
      .select()
      .from(ingestorRemoteRuns)
      .where(eq(ingestorRemoteRuns.id, validId))
      .limit(1);

    if (!existing) {
      throw new RemoteIngestorNotFoundError('Execução remota não encontrada.');
    }

    if ((TERMINAL_RUN_STATUSES as readonly string[]).includes(existing.status)) {
      return mapRunDetailDto(existing);
    }

    const nextStatus: IngestorRemoteRunStatus =
      existing.status === 'PENDING' ? 'CANCELLED' : 'CANCEL_REQUESTED';

    const [updated] = await this.db
      .update(ingestorRemoteRuns)
      .set({
        status: nextStatus,
        ...(nextStatus === 'CANCELLED'
          ? { finishedAt: now, errorMessage: 'Cancelado pelo administrador antes do início.' }
          : {}),
      })
      .where(eq(ingestorRemoteRuns.id, validId))
      .returning();

    if (!updated) {
      throw new RemoteIngestorNotFoundError('Execução remota não encontrada.');
    }

    runAfterResponse(async () => {
      await this.auditRepo.record(actorUserId, {
        entityType: 'USER',
        entityId: actorUserId,
        action: 'INGESTOR_RUN_CANCEL_REQUESTED',
        afterJson: { runId: validId, nextStatus },
        reason: `Cancelamento solicitado para execução remota ${validId}.`,
      });
    });

    return mapRunDetailDto(updated);
  }

  async processWorkerHeartbeat(
    input: WorkerHeartbeatInput,
    options: { now?: Date } = {},
  ): Promise<{
    worker: IngestorWorkerDto;
    claimedRun: ClaimedRunPayloadDto | null;
    cancelRequestedForCurrentRun: boolean;
  }> {
    const now = options.now ?? new Date();
    await this.expireStaleRuns(now);
    if (input.reportSnapshot) {
      await this.usageService.syncLocalIngestorGeminiUsage(
        input.workerId,
        input.reportSnapshot,
        now,
      );
    }

    return this.db.transaction(async (tx) => {
      const [existingWorker] = await tx
        .select()
        .from(ingestorWorkers)
        .where(eq(ingestorWorkers.id, input.workerId))
        .limit(1);

      const safeReport = input.reportSnapshot ?? existingWorker?.lastReportJson ?? null;

      // Atualiza worker com heartbeat atual
      const [upsertedWorker] = await tx
        .insert(ingestorWorkers)
        .values({
          id: input.workerId,
          hostname: input.hostname,
          appVersion: input.appVersion ?? null,
          lakeRoot: input.lakeRoot ?? null,
          status: existingWorker?.currentRunId ? 'BUSY' : 'ONLINE',
          currentRunId: existingWorker?.currentRunId ?? null,
          lastHeartbeatAt: now,
          lastReportJson: safeReport,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: ingestorWorkers.id,
          set: {
            hostname: input.hostname,
            appVersion: input.appVersion ?? existingWorker?.appVersion ?? null,
            lakeRoot: input.lakeRoot ?? existingWorker?.lakeRoot ?? null,
            lastHeartbeatAt: now,
            ...(input.reportSnapshot !== undefined && input.reportSnapshot !== null
              ? { lastReportJson: input.reportSnapshot }
              : {}),
            updatedAt: now,
          },
        })
        .returning();

      if (!upsertedWorker) {
        throw new Error('Falha ao registrar heartbeat do worker.');
      }

      // Se ja houver run atribuida a este worker, verifica se continua ativa ou se houve cancelamento
      if (upsertedWorker.currentRunId) {
        const [active] = await tx
          .select({ id: ingestorRemoteRuns.id, status: ingestorRemoteRuns.status })
          .from(ingestorRemoteRuns)
          .where(eq(ingestorRemoteRuns.id, upsertedWorker.currentRunId))
          .limit(1);

        if (active && (active.status === 'RUNNING' || active.status === 'CANCEL_REQUESTED')) {
          return {
            worker: mapWorkerDto(upsertedWorker, now.getTime()),
            claimedRun: null,
            cancelRequestedForCurrentRun: active.status === 'CANCEL_REQUESTED',
          };
        }

        // Run anterior nao esta mais ativa -> libera worker
        await tx
          .update(ingestorWorkers)
          .set({ status: 'ONLINE', currentRunId: null, updatedAt: now })
          .where(eq(ingestorWorkers.id, input.workerId));
      }

      if (!input.claimNext) {
        const [fresh] = await tx
          .select()
          .from(ingestorWorkers)
          .where(eq(ingestorWorkers.id, input.workerId))
          .limit(1);
        return {
          worker: mapWorkerDto(fresh ?? upsertedWorker, now.getTime()),
          claimedRun: null,
          cancelRequestedForCurrentRun: false,
        };
      }

      // Garante globalmente que nao ha outro run RUNNING antes de fazer claim
      const [otherRunning] = await tx
        .select({ id: ingestorRemoteRuns.id })
        .from(ingestorRemoteRuns)
        .where(inArray(ingestorRemoteRuns.status, ['RUNNING', 'CANCEL_REQUESTED']))
        .limit(1);

      if (otherRunning) {
        return {
          worker: mapWorkerDto({ ...upsertedWorker, currentRunId: null, status: 'ONLINE' }, now.getTime()),
          claimedRun: null,
          cancelRequestedForCurrentRun: false,
        };
      }

      const [nextPending] = await tx
        .select({
          id: ingestorRemoteRuns.id,
          command: ingestorRemoteRuns.command,
          argsJson: ingestorRemoteRuns.argsJson,
          createdAt: ingestorRemoteRuns.createdAt,
        })
        .from(ingestorRemoteRuns)
        .where(eq(ingestorRemoteRuns.status, 'PENDING'))
        .orderBy(asc(ingestorRemoteRuns.createdAt))
        .limit(1);

      if (!nextPending) {
        return {
          worker: mapWorkerDto({ ...upsertedWorker, currentRunId: null, status: 'ONLINE' }, now.getTime()),
          claimedRun: null,
          cancelRequestedForCurrentRun: false,
        };
      }

      const [claimed] = await tx
        .update(ingestorRemoteRuns)
        .set({
          workerId: input.workerId,
          status: 'RUNNING',
          startedAt: now,
          lastLogAt: now,
        })
        .where(
          and(
            eq(ingestorRemoteRuns.id, nextPending.id),
            eq(ingestorRemoteRuns.status, 'PENDING'),
          ),
        )
        .returning();

      if (!claimed) {
        return {
          worker: mapWorkerDto(upsertedWorker, now.getTime()),
          claimedRun: null,
          cancelRequestedForCurrentRun: false,
        };
      }

      const [busyWorker] = await tx
        .update(ingestorWorkers)
        .set({
          status: 'BUSY',
          currentRunId: claimed.id,
          updatedAt: now,
        })
        .where(eq(ingestorWorkers.id, input.workerId))
        .returning();

      return {
        worker: mapWorkerDto(busyWorker ?? { ...upsertedWorker, status: 'BUSY', currentRunId: claimed.id }, now.getTime()),
        claimedRun: {
          id: claimed.id,
          command: claimed.command as IngestorRemoteCommand,
          argsJson: claimed.argsJson ?? {},
          createdAt: claimed.createdAt.toISOString(),
        },
        cancelRequestedForCurrentRun: false,
      };
    });
  }

  async appendRunLog(
    runId: string,
    input: AppendRunLogInput,
    options: { now?: Date } = {},
  ): Promise<{ cancelRequested: boolean; logTruncated: boolean }> {
    const validId = assertRunUuid(runId);
    const now = options.now ?? new Date();

    const [existing] = await this.db
      .select({
        id: ingestorRemoteRuns.id,
        status: ingestorRemoteRuns.status,
        logTail: ingestorRemoteRuns.logTail,
        logTruncated: ingestorRemoteRuns.logTruncated,
      })
      .from(ingestorRemoteRuns)
      .where(eq(ingestorRemoteRuns.id, validId))
      .limit(1);

    if (!existing) {
      throw new RemoteIngestorNotFoundError('Execução remota não encontrada.');
    }

    const { logTail, truncated } = appendLogRingBuffer(existing.logTail, input.chunk);

    await Promise.all([
      this.db
        .update(ingestorRemoteRuns)
        .set({
          logTail,
          logTruncated: existing.logTruncated || truncated,
          lastLogAt: now,
          ...(input.summaryJson !== undefined && input.summaryJson !== null
            ? { summaryJson: input.summaryJson }
            : {}),
        })
        .where(eq(ingestorRemoteRuns.id, validId)),
      this.db
        .update(ingestorWorkers)
        .set({
          lastHeartbeatAt: now,
          updatedAt: now,
          ...(input.reportSnapshot !== undefined && input.reportSnapshot !== null
            ? { lastReportJson: input.reportSnapshot }
            : {}),
        })
        .where(eq(ingestorWorkers.id, input.workerId)),
      ...(input.reportSnapshot
        ? [
            this.usageService.syncLocalIngestorGeminiUsage(
              input.workerId,
              input.reportSnapshot,
              now,
            ),
          ]
        : []),
    ]);

    return {
      cancelRequested: existing.status === 'CANCEL_REQUESTED',
      logTruncated: existing.logTruncated || truncated,
    };
  }

  async finishRun(
    runId: string,
    input: FinishRunInput,
    options: { now?: Date } = {},
  ): Promise<IngestorRemoteRunDetailDto> {
    const validId = assertRunUuid(runId);
    const now = options.now ?? new Date();

    const [existing] = await this.db
      .select()
      .from(ingestorRemoteRuns)
      .where(eq(ingestorRemoteRuns.id, validId))
      .limit(1);

    if (!existing) {
      throw new RemoteIngestorNotFoundError('Execução remota não encontrada.');
    }

    const ringResult = input.logTailAppend
      ? appendLogRingBuffer(existing.logTail, input.logTailAppend)
      : { logTail: existing.logTail, truncated: false };

    const safeError = input.errorMessage ? redactIngestorSecrets(input.errorMessage).slice(0, 1000) : null;

    const [updated] = await this.db
      .update(ingestorRemoteRuns)
      .set({
        status: input.status,
        exitCode: input.exitCode ?? null,
        logTail: ringResult.logTail,
        logTruncated: existing.logTruncated || ringResult.truncated,
        summaryJson: input.summaryJson ?? null,
        errorMessage: safeError,
        finishedAt: now,
        lastLogAt: now,
      })
      .where(eq(ingestorRemoteRuns.id, validId))
      .returning();

    if (!updated) {
      throw new RemoteIngestorNotFoundError('Execução remota não encontrada.');
    }

    await this.db
      .update(ingestorWorkers)
      .set({
        status: 'ONLINE',
        currentRunId: null,
        lastHeartbeatAt: now,
        ...(input.reportSnapshot !== undefined && input.reportSnapshot !== null
          ? { lastReportJson: input.reportSnapshot }
          : {}),
        updatedAt: now,
      })
      .where(
        or(
          eq(ingestorWorkers.id, input.workerId),
          eq(ingestorWorkers.currentRunId, validId),
        ),
      );

    if (input.reportSnapshot) {
      await this.usageService.syncLocalIngestorGeminiUsage(
        input.workerId,
        input.reportSnapshot,
        now,
      );
    }

    return mapRunDetailDto(updated);
  }
}
