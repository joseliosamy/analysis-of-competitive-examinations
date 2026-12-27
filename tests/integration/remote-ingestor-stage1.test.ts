import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RemoteIngestorConflictError,
  RemoteIngestorNotFoundError,
  RemoteIngestorService,
} from '@/modules/governance/remote-ingestor.service';
import {
  appendLogRingBuffer,
  enqueueRunInputSchema,
  LOG_RING_BUFFER_MAX_BYTES,
  redactIngestorSecrets,
} from '@/modules/governance/remote-ingestor.types';
import { TelemetryGovernanceService } from '@/modules/governance/service';
import { createIsolatedTestDatabase } from '@/server/db';
import { ingestorRemoteRuns, ingestorWorkers, users } from '@/server/db/schema';

const dbRef: { current: Awaited<ReturnType<typeof createIsolatedTestDatabase>>['db'] | null } = {
  current: null,
};

vi.mock('@/server/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/db')>();
  return {
    ...actual,
    getDb: async () => {
      if (!dbRef.current) throw new Error('Test DB not initialized');
      return dbRef.current;
    },
  };
});

import { POST as postHeartbeat } from '@/app/api/internal/ingestor/heartbeat/route';
import { GET as getAdminState } from '@/app/api/admin/ingestor/state/route';

const TEST_TOKEN = 'stage1-remote-ingestor-token-1234567890';

describe('Etapa 1 — Remote Ingestor Control Plane (schema, service, routes & pruning)', () => {
  let handle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let adminUserId: string;

  beforeAll(async () => {
    process.env.INGESTION_API_TOKEN = TEST_TOKEN;
    handle = await createIsolatedTestDatabase();
    dbRef.current = handle.db;

    const [admin] = await handle.db
      .insert(users)
      .values({
        name: 'Admin Remote Ingestor',
        email: 'admin-remote@example.com',
        role: 'ADMIN',
      })
      .returning({ id: users.id });
    if (!admin) throw new Error('Falha ao criar admin de teste.');
    adminUserId = admin.id;
  }, 30000);

  afterAll(async () => {
    await handle?.close();
  });

  beforeEach(async () => {
    await handle.db.delete(ingestorRemoteRuns);
    await handle.db.delete(ingestorWorkers);
  });

  it('redacts secrets and caps log ring buffer at 64 KB UTF-8', () => {
    const raw = [
      'Authorization: Bearer super_secret_token_999999',
      'GEMINI_API_KEY=AIzaSyDummyKeyValue123456789012345',
      'DATABASE_URL=postgresql://admin:pass@ep-host/neondb',
      'R2_SECRET_ACCESS_KEY="my-r2-secret"',
      'Linha normal ok',
    ].join('\n');

    const safe = redactIngestorSecrets(raw);
    expect(safe).not.toContain('super_secret_token_999999');
    expect(safe).not.toContain('AIzaSyDummyKeyValue');
    expect(safe).not.toContain('admin:pass@ep-host');
    expect(safe).not.toContain('my-r2-secret');
    expect(safe).toContain('[REDACTED]');
    expect(safe).toContain('Linha normal ok');

    // Ring buffer acima de 64 KB
    const line = 'log-line-áéíóú-' + 'x'.repeat(100) + '\n';
    const bigChunk = line.repeat(300); // ~34 KB
    const pass1 = appendLogRingBuffer('', bigChunk);
    expect(pass1.truncated).toBe(false);
    const pass2 = appendLogRingBuffer(pass1.logTail, bigChunk);
    expect(pass2.truncated).toBe(true);
    expect(Buffer.byteLength(pass2.logTail, 'utf8')).toBeLessThanOrEqual(LOG_RING_BUFFER_MAX_BYTES);
    expect(pass2.logTail).toContain('log-line-');
  });

  it('enforces strict command whitelist and rejects arbitrary commands or invalid args', () => {
    expect(() =>
      enqueueRunInputSchema.parse({ command: 'SHELL_EXEC', args: { cmd: 'rm -rf /' } }),
    ).toThrow();
    expect(() =>
      enqueueRunInputSchema.parse({ command: 'RUN_CYCLE', args: { maxExams: 999 } }),
    ).toThrow();
    expect(() =>
      enqueueRunInputSchema.parse({ command: 'SPIDER_RESUME', args: {} }),
    ).toThrow();

    const valid = enqueueRunInputSchema.parse({
      command: 'RUN_CYCLE',
      args: { boards: ['cebraspe', 'fgv'], maxExams: 5, autoPublish: true },
    });
    expect(valid.command).toBe('RUN_CYCLE');
  });

  it('manages full lifecycle: enqueue -> atomic claim -> log -> cancel -> finish & conflict guard', async () => {
    const service = new RemoteIngestorService(handle.db);
    const t0 = new Date('2026-12-27T18:00:00Z');

    const run1 = await service.enqueueRun(
      {
        command: 'RUN_CYCLE',
        args: {
          boards: ['cebraspe'],
          maxExams: 5,
          maxAiCalls: 20,
          autoPublish: true,
          promoteMedia: false,
          dryRun: false,
          dryAi: false,
        },
      },
      adminUserId,
      { now: t0 },
    );
    expect(run1.status).toBe('PENDING');

    // Nao permite enfileirar 2a execucao enquanto existe ativa
    await expect(
      service.enqueueRun({ command: 'REPORT_SNAPSHOT', args: {} }, adminUserId, { now: t0 }),
    ).rejects.toBeInstanceOf(RemoteIngestorConflictError);

    // Heartbeat faz claim atomico da execucao
    const hb1 = await service.processWorkerHeartbeat(
      {
        workerId: 'pc-principal',
        hostname: 'DESKTOP-TEST',
        appVersion: '0.1.0',
        lakeRoot: 'D:\\ConcursoAnalyticsLake',
        claimNext: true,
        reportSnapshot: { summary: { total_exams: 12 } },
      },
      { now: t0 },
    );
    expect(hb1.worker.status).toBe('BUSY');
    expect(hb1.claimedRun?.id).toBe(run1.id);

    // 2o heartbeat nao faz double-claim
    const hb2 = await service.processWorkerHeartbeat(
      { workerId: 'pc-principal', hostname: 'DESKTOP-TEST', claimNext: true },
      { now: new Date(t0.getTime() + 10_000) },
    );
    expect(hb2.claimedRun).toBeNull();
    expect(hb2.cancelRequestedForCurrentRun).toBe(false);

    // Log com segredo e redigido automaticamente
    const logRes = await service.appendRunLog(
      run1.id,
      { workerId: 'pc-principal', chunk: 'Iniciando... Bearer secret_token_abc123\n' },
      { now: new Date(t0.getTime() + 15_000) },
    );
    expect(logRes.cancelRequested).toBe(false);

    // Solicita cancelamento em RUNNING -> CANCEL_REQUESTED
    const cancelling = await service.requestCancelRun(run1.id, adminUserId, {
      now: new Date(t0.getTime() + 20_000),
    });
    expect(cancelling.status).toBe('CANCEL_REQUESTED');

    // Proximo log informa ao worker que o cancelamento foi solicitado
    const logRes2 = await service.appendRunLog(
      run1.id,
      { workerId: 'pc-principal', chunk: 'Cancelando com seguranca...\n' },
      { now: new Date(t0.getTime() + 22_000) },
    );
    expect(logRes2.cancelRequested).toBe(true);

    // Finaliza como CANCELLED e libera worker
    const finished = await service.finishRun(
      run1.id,
      {
        workerId: 'pc-principal',
        status: 'CANCELLED',
        exitCode: 130,
        summaryJson: { cancelled: true },
      },
      { now: new Date(t0.getTime() + 25_000) },
    );
    expect(finished.status).toBe('CANCELLED');
    expect(finished.logTail).toContain('[REDACTED]');
    expect(finished.logTail).not.toContain('secret_token_abc123');

    const stateOnline = await service.getControlState({ now: new Date(t0.getTime() + 30_000) });
    expect(stateOnline.worker?.status).toBe('ONLINE');
    expect(stateOnline.activeRun).toBeNull();

    // Apos > 90s sem heartbeat, status derivado vira OFFLINE
    const stateOffline = await service.getControlState({ now: new Date(t0.getTime() + 150_000) });
    expect(stateOffline.worker?.status).toBe('OFFLINE');

    // ID invalido retorna not found
    await expect(service.getRunDetail('not-a-uuid')).rejects.toBeInstanceOf(
      RemoteIngestorNotFoundError,
    );
  });

  it('cancels PENDING immediately and times out stale RUNNING runs (>5 min silence)', async () => {
    const service = new RemoteIngestorService(handle.db);
    const t0 = new Date('2026-12-27T18:00:00Z');

    const pendingRun = await service.enqueueRun(
      { command: 'RECONCILE_TAXONOMY', args: { dryRun: true } },
      adminUserId,
      { now: t0 },
    );
    const cancelled = await service.requestCancelRun(pendingRun.id, adminUserId, { now: t0 });
    expect(cancelled.status).toBe('CANCELLED');

    const staleCandidate = await service.enqueueRun(
      { command: 'SPIDER_CANARY', args: { live: false, autoPause: true } },
      adminUserId,
      { now: t0 },
    );
    await service.processWorkerHeartbeat(
      { workerId: 'pc-crash', hostname: 'DESKTOP-CRASH', claimNext: true },
      { now: t0 },
    );

    // 6 minutos depois sem nenhum log/heartbeat -> TIMED_OUT automatico
    const state = await service.getControlState({ now: new Date(t0.getTime() + 6 * 60_000) });
    expect(state.staleRunsExpired).toBe(1);
    expect(state.activeRun).toBeNull();
    expect(state.worker?.currentRunId).toBeNull();
    expect(state.recentRuns.find((r) => r.id === staleCandidate.id)?.status).toBe('TIMED_OUT');
  });

  it('prunes old terminal remote runs while keeping recent and active ones', async () => {
    const oldDate = new Date(Date.now() - 120 * 86_400_000);
    const recentDate = new Date(Date.now() - 2 * 86_400_000);

    await handle.db.insert(ingestorRemoteRuns).values([
      {
        command: 'REPORT_SNAPSHOT',
        status: 'SUCCEEDED',
        createdAt: oldDate,
        finishedAt: oldDate,
      },
      {
        command: 'REPORT_SNAPSHOT',
        status: 'SUCCEEDED',
        createdAt: recentDate,
        finishedAt: recentDate,
      },
      {
        command: 'RUN_CYCLE',
        status: 'PENDING',
        createdAt: oldDate,
      },
    ]);

    const gov = new TelemetryGovernanceService(handle.db);
    const summary = await gov.getGitOpsHealthSummary(90);
    expect(summary.pruningCandidates.remoteRunsCount).toBe(1);

    const res = await gov.pruneOldTelemetry(
      { retentionDays: 90, dryRun: false },
      { actorUserId: adminUserId },
    );
    expect(res.remoteRunsDeleted).toBe(1);

    const remaining = await handle.db
      .select({ status: ingestorRemoteRuns.status })
      .from(ingestorRemoteRuns)
      .where(eq(ingestorRemoteRuns.command, 'REPORT_SNAPSHOT'));
    expect(remaining).toHaveLength(1);
  });

  it('protects internal and admin endpoints with 401 when unauthenticated', async () => {
    const hbUnauth = await postHeartbeat(
      new Request('http://localhost/api/internal/ingestor/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hostname: 'TEST' }),
      }),
    );
    expect(hbUnauth.status).toBe(401);

    const hbAuth = await postHeartbeat(
      new Request('http://localhost/api/internal/ingestor/heartbeat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${TEST_TOKEN}`,
        },
        body: JSON.stringify({ hostname: 'DESKTOP-OK', workerId: 'ok-1' }),
      }),
    );
    expect(hbAuth.status).toBe(200);
    const hbJson = (await hbAuth.json()) as { worker: { status: string } };
    expect(hbJson.worker.status).toBe('ONLINE');

    const adminUnauth = await getAdminState(
      new Request('http://localhost/api/admin/ingestor/state'),
    );
    expect(adminUnauth.status).toBe(401);
  });

  it('validates MARATHON_COLLECT defaults/bounds and updates live progress + snapshot via appendRunLog', async () => {
    const parsedDefault = enqueueRunInputSchema.parse({ command: 'MARATHON_COLLECT' });
    expect(parsedDefault.command).toBe('MARATHON_COLLECT');
    if (parsedDefault.command === 'MARATHON_COLLECT') {
      expect(parsedDefault.args.maxDurationMinutes).toBe(600);
      expect(parsedDefault.args.dryAi).toBe(true);
      expect(parsedDefault.args.autoPublish).toBe(false);
      expect(parsedDefault.args.batchMaxExams).toBe(10);
    }

    expect(() =>
      enqueueRunInputSchema.parse({
        command: 'MARATHON_COLLECT',
        args: { maxDurationMinutes: 721 },
      }),
    ).toThrow();
    expect(() =>
      enqueueRunInputSchema.parse({
        command: 'MARATHON_COLLECT',
        args: { batchMaxExams: 26 },
      }),
    ).toThrow();

    const service = new RemoteIngestorService(handle.db);
    const t0 = new Date('2026-12-27T20:00:00Z');

    const run = await service.enqueueRun(parsedDefault, adminUserId, { now: t0 });
    expect(run.command).toBe('MARATHON_COLLECT');

    const hb = await service.processWorkerHeartbeat(
      { workerId: 'pc-marathon', hostname: 'DESKTOP-M', claimNext: true },
      { now: t0 },
    );
    expect(hb.claimedRun?.command).toBe('MARATHON_COLLECT');

    const progressPayload = {
      batchesCompleted: 2,
      currentBatch: 3,
      currentBoard: 'cebraspe',
      elapsedSeconds: 420,
      remainingSeconds: 35580,
      maxDurationSeconds: 36000,
      examsProcessed: 18,
      questionsExtracted: 940,
      emptyBatchesStreak: 0,
      freeDiskGb: 84.2,
      nextBatchInSeconds: null,
      phase: 'RUNNING_BATCH',
    };
    const snapshotPayload = {
      summary: { total_exams: 18 },
      spider_health: [{ spider_key: 'cebraspe', status: 'ACTIVE' }],
    };

    const logRes = await service.appendRunLog(
      run.id,
      {
        workerId: 'pc-marathon',
        chunk: '[marathon] Lote 3 iniciado (cebraspe)\n',
        summaryJson: progressPayload,
        reportSnapshot: snapshotPayload,
      },
      { now: new Date(t0.getTime() + 10_000) },
    );
    expect(logRes.cancelRequested).toBe(false);

    const state = await service.getControlState({ now: new Date(t0.getTime() + 12_000) });
    expect(state.activeRun?.summaryJson).toEqual(progressPayload);
    expect(state.worker?.lastReportJson).toEqual(snapshotPayload);

    const finished = await service.finishRun(
      run.id,
      {
        workerId: 'pc-marathon',
        status: 'SUCCEEDED',
        exitCode: 0,
        summaryJson: { ...progressPayload, batchesCompleted: 3, phase: 'DONE', stopReason: 'EMPTY_STREAK' },
      },
      { now: new Date(t0.getTime() + 20_000) },
    );
    expect(finished.status).toBe('SUCCEEDED');
    expect(finished.summaryJson?.phase).toBe('DONE');
  });
});
