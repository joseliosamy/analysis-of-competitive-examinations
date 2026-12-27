import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TelemetryGovernanceService } from '@/modules/governance/service';
import { createIsolatedTestDatabase } from '@/server/db';
import {
  exams,
  integrationUsageEvents,
  pageAccessEvents,
  processingJobs,
  qbMaterials,
  users,
} from '@/server/db/schema';

describe('Wave 5 — TelemetryGovernanceService (GitOps Health & Pruning > 90d)', () => {
  let handle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let userId: string;
  let oldJobId: string;
  let recentJobId: string;
  let runningOldJobId: string;

  beforeAll(async () => {
    handle = await createIsolatedTestDatabase();
    const db = handle.db;

    const [user] = await db
      .insert(users)
      .values({
        name: 'Admin Governança',
        email: 'admin-gov@example.com',
        role: 'ADMIN',
      })
      .returning({ id: users.id });
    if (!user) throw new Error('Falha ao criar usuário de teste.');
    userId = user.id;

    const oldDate = new Date(Date.now() - 120 * 86_400_000);
    const recentDate = new Date(Date.now() - 5 * 86_400_000);

    // Prova GitOps + material IMAGE_REF
    const [exam] = await db
      .insert(exams)
      .values({
        userId,
        name: 'INSS — Técnico (2024)',
        board: 'CEBRASPE',
        examYear: 2024,
        examKey: 'cebraspe-2024-inss-gov-test',
        collectedAt: recentDate,
        takenAt: '2024-01-01',
        status: 'CORRECTED',
      })
      .returning({ id: exams.id });
    if (!exam) throw new Error('Falha ao criar prova de teste.');

    await db.insert(qbMaterials).values({
      userId,
      examId: exam.id,
      materialKey: 'IMG_Q2',
      materialType: 'IMAGE_REF',
      title: 'Figura Q2',
      content: 'https://media.concurso-analytics.dev/questions/cebraspe/q002.webp',
      contentHash: 'gov-hash-001',
    });

    // Telemetria antiga (120d) e recente (5d)
    await db.insert(integrationUsageEvents).values([
      {
        provider: 'GEMINI',
        operation: 'CLASSIFY',
        status: 'SUCCESS',
        requestsCount: 1,
        createdAt: oldDate,
      },
      {
        provider: 'GEMINI',
        operation: 'CLASSIFY',
        status: 'SUCCESS',
        requestsCount: 1,
        createdAt: recentDate,
      },
    ]);

    // Acessos antigo (120d) e recente (5d)
    await db.insert(pageAccessEvents).values([
      { path: '/provas', visitorKey: 'vis-old', userId, createdAt: oldDate },
      { path: '/questoes', visitorKey: 'vis-new', userId, createdAt: recentDate },
    ]);

    // Processing jobs: terminal antigo (compactar), terminal recente (manter), ativo antigo (manter)
    const insertedJobs = await db
      .insert(processingJobs)
      .values([
        {
          userId,
          status: 'COMMITTED',
          draftPayloadJson: { exam: { title: 'Antigo' } },
          createdAt: oldDate,
          updatedAt: oldDate,
        },
        {
          userId,
          status: 'COMMITTED',
          draftPayloadJson: { exam: { title: 'Recente' } },
          createdAt: recentDate,
          updatedAt: recentDate,
        },
        {
          userId,
          status: 'CLASSIFYING',
          draftPayloadJson: { exam: { title: 'Em andamento' } },
          createdAt: oldDate,
          updatedAt: oldDate,
        },
      ])
      .returning({ id: processingJobs.id });

    oldJobId = insertedJobs[0]!.id;
    recentJobId = insertedJobs[1]!.id;
    runningOldJobId = insertedJobs[2]!.id;
  }, 30000);

  afterAll(async () => {
    await handle?.close();
  });

  it('computes accurate GitOps health summary and simulates pruning safely in dryRun', async () => {
    const service = new TelemetryGovernanceService(handle.db);
    const summary = await service.getGitOpsHealthSummary(90);

    expect(summary.gitopsExamsCount).toBe(1);
    expect(summary.imageRefMaterialsCount).toBe(1);
    expect(summary.recentGitOpsExams[0]?.examKey).toBe('cebraspe-2024-inss-gov-test');
    expect(summary.pruningCandidates.usageEventsCount).toBe(1);
    expect(summary.pruningCandidates.pageAccessEventsCount).toBe(1);
    expect(summary.pruningCandidates.processingJobDraftsCount).toBe(1);
    expect(summary.pruningCandidates.totalEligible).toBe(3);

    const dry = await service.pruneOldTelemetry(
      { retentionDays: 90, dryRun: true },
      { actorUserId: userId },
    );
    expect(dry.dryRun).toBe(true);
    expect(dry.totalAffected).toBe(3);

    // Garante que dryRun nao deletou nada
    const allUsage = await handle.db.select().from(integrationUsageEvents);
    expect(allUsage).toHaveLength(2);
  });

  it('prunes only >90d telemetry and compacts only terminal old job payloads', async () => {
    const service = new TelemetryGovernanceService(handle.db);
    const result = await service.pruneOldTelemetry(
      { retentionDays: 90, dryRun: false },
      { actorUserId: userId },
    );

    expect(result.dryRun).toBe(false);
    expect(result.usageEventsDeleted).toBe(1);
    expect(result.pageAccessEventsDeleted).toBe(1);
    expect(result.processingJobDraftsCompacted).toBe(1);
    expect(result.totalAffected).toBe(3);

    const remainingUsage = await handle.db.select().from(integrationUsageEvents);
    expect(remainingUsage).toHaveLength(1);

    const remainingAccess = await handle.db.select().from(pageAccessEvents);
    expect(remainingAccess).toHaveLength(1);
    expect(remainingAccess[0]?.visitorKey).toBe('vis-new');

    const [oldJob] = await handle.db
      .select({ id: processingJobs.id, draftPayloadJson: processingJobs.draftPayloadJson })
      .from(processingJobs)
      .where(eq(processingJobs.id, oldJobId));
    expect(oldJob?.id).toBe(oldJobId);
    expect(oldJob?.draftPayloadJson).toBeNull();

    const [recentJob] = await handle.db
      .select({ draftPayloadJson: processingJobs.draftPayloadJson })
      .from(processingJobs)
      .where(eq(processingJobs.id, recentJobId));
    expect(recentJob?.draftPayloadJson).not.toBeNull();

    const [runningJob] = await handle.db
      .select({ draftPayloadJson: processingJobs.draftPayloadJson })
      .from(processingJobs)
      .where(eq(processingJobs.id, runningOldJobId));
    expect(runningJob?.draftPayloadJson).not.toBeNull();
  });
});
