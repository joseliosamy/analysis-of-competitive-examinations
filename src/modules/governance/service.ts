import 'server-only';
import { and, desc, eq, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { invalidateAdminUsageCache } from '@/lib/cache/tags';
import { AuditRepository } from '@/server/audit/repository';
import type { AppDatabase } from '@/server/db';
import {
  exams,
  ingestorRemoteRuns,
  integrationLimitsConfig,
  integrationUsageEvents,
  pageAccessEvents,
  processingJobs,
  qbMaterials,
  qbQuestions,
  taxonomySuggestions,
} from '@/server/db/schema';
import { TERMINAL_RUN_STATUSES } from './remote-ingestor.types';
import { runAfterResponse } from '@/server/runtime/after';
import type {
  GitOpsHealthSummaryDto,
  NeonStorageStatus,
  TelemetryPruneResultDto,
} from './types';

export const pruneTelemetryInputSchema = z.object({
  retentionDays: z.coerce.number().int().min(30).max(365).default(90),
  dryRun: z.boolean().default(false),
});

export type PruneTelemetryInput = z.infer<typeof pruneTelemetryInputSchema>;

function computeNeonStorageStatus(pct: number | null): NeonStorageStatus {
  if (pct === null || !Number.isFinite(pct)) return 'UNKNOWN';
  if (pct >= 85) return 'CRITICAL';
  if (pct >= 70) return 'WARNING';
  return 'OK';
}

function readRowCount(rows: Array<{ cnt: number }>): number {
  return Number(rows[0]?.cnt ?? 0);
}

export class TelemetryGovernanceService {
  private readonly auditRepo: AuditRepository;

  constructor(private readonly db: AppDatabase) {
    this.auditRepo = new AuditRepository(db);
  }

  private async readDatabaseSizeBytes(): Promise<number | null> {
    try {
      const result = (await this.db.execute(
        sql`SELECT pg_database_size(current_database())::bigint AS size_bytes`,
      )) as { rows?: Array<{ size_bytes?: string | number | null }> } | null;
      const firstRow = result?.rows?.[0] ?? null;
      if (!firstRow || firstRow.size_bytes === null || firstRow.size_bytes === undefined) {
        return null;
      }
      const parsed = Number(firstRow.size_bytes);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
    } catch {
      return null;
    }
  }

  async getGitOpsHealthSummary(retentionDaysInput: number = 90): Promise<GitOpsHealthSummaryDto> {
    const retentionDays = Math.min(365, Math.max(30, Math.round(retentionDaysInput || 90)));
    const cutoff = new Date(Date.now() - retentionDays * 86_400_000);

    const [
      dbSizeBytes,
      limitRows,
      totalExamRows,
      gitopsExamRows,
      qbQuestionRows,
      imageMaterialRows,
      pendingTaxRows,
      recentExamsRows,
      usageEligibleRows,
      accessEligibleRows,
      jobDraftEligibleRows,
      remoteRunsEligibleRows,
    ] = await Promise.all([
      this.readDatabaseSizeBytes(),
      this.db
        .select({ neonStorageLimitMb: integrationLimitsConfig.neonStorageLimitMb })
        .from(integrationLimitsConfig)
        .where(eq(integrationLimitsConfig.id, 'default'))
        .limit(1),
      this.db.select({ cnt: sql<number>`count(*)::int` }).from(exams),
      this.db
        .select({
          cnt: sql<number>`count(*)::int`,
          lastCollected: sql<string | null>`max(${exams.collectedAt})::text`,
        })
        .from(exams)
        .where(isNotNull(exams.examKey)),
      this.db.select({ cnt: sql<number>`count(*)::int` }).from(qbQuestions),
      this.db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(qbMaterials)
        .where(eq(qbMaterials.materialType, 'IMAGE_REF')),
      this.db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(taxonomySuggestions)
        .where(eq(taxonomySuggestions.status, 'PENDING')),
      this.db
        .select({
          id: exams.id,
          examKey: exams.examKey,
          name: exams.name,
          board: exams.board,
          examYear: exams.examYear,
          collectedAt: exams.collectedAt,
          sourceUrl: exams.sourceUrl,
        })
        .from(exams)
        .where(isNotNull(exams.examKey))
        .orderBy(desc(exams.collectedAt), desc(exams.createdAt))
        .limit(10),
      this.db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(integrationUsageEvents)
        .where(lt(integrationUsageEvents.createdAt, cutoff)),
      this.db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(pageAccessEvents)
        .where(lt(pageAccessEvents.createdAt, cutoff)),
      this.db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(processingJobs)
        .where(
          and(
            inArray(processingJobs.status, ['COMMITTED', 'FAILED']),
            isNotNull(processingJobs.draftPayloadJson),
            lt(processingJobs.updatedAt, cutoff),
          ),
        ),
      this.db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(ingestorRemoteRuns)
        .where(
          and(
            inArray(ingestorRemoteRuns.status, [...TERMINAL_RUN_STATUSES]),
            lt(ingestorRemoteRuns.createdAt, cutoff),
          ),
        ),
    ]);

    const neonStorageLimitMb = limitRows[0]?.neonStorageLimitMb ?? 512;
    const neonStorageUsedMb =
      dbSizeBytes !== null ? Number((dbSizeBytes / (1024 * 1024)).toFixed(2)) : null;
    const neonStoragePct =
      neonStorageUsedMb !== null && neonStorageLimitMb > 0
        ? Number(((neonStorageUsedMb / neonStorageLimitMb) * 100).toFixed(1))
        : null;

    const usageEventsCount = readRowCount(usageEligibleRows);
    const pageAccessEventsCount = readRowCount(accessEligibleRows);
    const processingJobDraftsCount = readRowCount(jobDraftEligibleRows);
    const remoteRunsCount = readRowCount(remoteRunsEligibleRows);

    return {
      neonStorageUsedBytes: dbSizeBytes,
      neonStorageUsedMb,
      neonStorageLimitMb,
      neonStoragePct,
      neonStorageStatus: computeNeonStorageStatus(neonStoragePct),
      totalExams: readRowCount(totalExamRows),
      gitopsExamsCount: Number(gitopsExamRows[0]?.cnt ?? 0),
      lastCollectedAt: gitopsExamRows[0]?.lastCollected ?? null,
      totalQbQuestions: readRowCount(qbQuestionRows),
      imageRefMaterialsCount: readRowCount(imageMaterialRows),
      pendingTaxonomySuggestionsCount: readRowCount(pendingTaxRows),
      recentGitOpsExams: recentExamsRows
        .filter((row): row is typeof row & { examKey: string } => Boolean(row.examKey))
        .map((row) => ({
          id: row.id,
          examKey: row.examKey,
          title: row.name,
          board: row.board ?? '—',
          year: row.examYear ?? null,
          collectedAt: row.collectedAt ? row.collectedAt.toISOString() : null,
          sourceUrl: row.sourceUrl ?? null,
        })),
      pruningCandidates: {
        retentionDays,
        cutoffIso: cutoff.toISOString(),
        usageEventsCount,
        pageAccessEventsCount,
        processingJobDraftsCount,
        remoteRunsCount,
        totalEligible:
          usageEventsCount + pageAccessEventsCount + processingJobDraftsCount + remoteRunsCount,
      },
    };
  }

  async pruneOldTelemetry(
    rawInput: Partial<PruneTelemetryInput>,
    options: { actorUserId?: string | null } = {},
  ): Promise<TelemetryPruneResultDto> {
    const parsed = pruneTelemetryInputSchema.parse(rawInput);
    const cutoff = new Date(Date.now() - parsed.retentionDays * 86_400_000);
    const executedAt = new Date().toISOString();

    if (parsed.dryRun) {
      const [usageRows, accessRows, jobRows, remoteRunRows] = await Promise.all([
        this.db
          .select({ cnt: sql<number>`count(*)::int` })
          .from(integrationUsageEvents)
          .where(lt(integrationUsageEvents.createdAt, cutoff)),
        this.db
          .select({ cnt: sql<number>`count(*)::int` })
          .from(pageAccessEvents)
          .where(lt(pageAccessEvents.createdAt, cutoff)),
        this.db
          .select({ cnt: sql<number>`count(*)::int` })
          .from(processingJobs)
          .where(
            and(
              inArray(processingJobs.status, ['COMMITTED', 'FAILED']),
              isNotNull(processingJobs.draftPayloadJson),
              lt(processingJobs.updatedAt, cutoff),
            ),
          ),
        this.db
          .select({ cnt: sql<number>`count(*)::int` })
          .from(ingestorRemoteRuns)
          .where(
            and(
              inArray(ingestorRemoteRuns.status, [...TERMINAL_RUN_STATUSES]),
              lt(ingestorRemoteRuns.createdAt, cutoff),
            ),
          ),
      ]);
      const usageEventsDeleted = readRowCount(usageRows);
      const pageAccessEventsDeleted = readRowCount(accessRows);
      const processingJobDraftsCompacted = readRowCount(jobRows);
      const remoteRunsDeleted = readRowCount(remoteRunRows);
      return {
        dryRun: true,
        retentionDays: parsed.retentionDays,
        cutoffIso: cutoff.toISOString(),
        usageEventsDeleted,
        pageAccessEventsDeleted,
        processingJobDraftsCompacted,
        remoteRunsDeleted,
        totalAffected:
          usageEventsDeleted +
          pageAccessEventsDeleted +
          processingJobDraftsCompacted +
          remoteRunsDeleted,
        executedAt,
      };
    }

    const [deletedUsage, deletedAccess, compactedJobs, deletedRemoteRuns] = await Promise.all([
      this.db
        .delete(integrationUsageEvents)
        .where(lt(integrationUsageEvents.createdAt, cutoff))
        .returning({ id: integrationUsageEvents.id }),
      this.db
        .delete(pageAccessEvents)
        .where(lt(pageAccessEvents.createdAt, cutoff))
        .returning({ id: pageAccessEvents.id }),
      this.db
        .update(processingJobs)
        .set({ draftPayloadJson: null })
        .where(
          and(
            inArray(processingJobs.status, ['COMMITTED', 'FAILED']),
            isNotNull(processingJobs.draftPayloadJson),
            lt(processingJobs.updatedAt, cutoff),
          ),
        )
        .returning({ id: processingJobs.id }),
      this.db
        .delete(ingestorRemoteRuns)
        .where(
          and(
            inArray(ingestorRemoteRuns.status, [...TERMINAL_RUN_STATUSES]),
            lt(ingestorRemoteRuns.createdAt, cutoff),
          ),
        )
        .returning({ id: ingestorRemoteRuns.id }),
    ]);

    const usageEventsDeleted = deletedUsage.length;
    const pageAccessEventsDeleted = deletedAccess.length;
    const processingJobDraftsCompacted = compactedJobs.length;
    const remoteRunsDeleted = deletedRemoteRuns.length;
    const totalAffected =
      usageEventsDeleted +
      pageAccessEventsDeleted +
      processingJobDraftsCompacted +
      remoteRunsDeleted;

    invalidateAdminUsageCache();

    if (options.actorUserId) {
      const actorId = options.actorUserId;
      runAfterResponse(async () => {
        await this.auditRepo.record(actorId, {
          entityType: 'USER',
          entityId: actorId,
          action: 'TELEMETRY_PRUNED',
          afterJson: {
            retentionDays: parsed.retentionDays,
            cutoffIso: cutoff.toISOString(),
            usageEventsDeleted,
            pageAccessEventsDeleted,
            processingJobDraftsCompacted,
            remoteRunsDeleted,
          },
          reason: `Pruning automático/manual de telemetria (> ${parsed.retentionDays} dias).`,
        });
      });
    }

    return {
      dryRun: false,
      retentionDays: parsed.retentionDays,
      cutoffIso: cutoff.toISOString(),
      usageEventsDeleted,
      pageAccessEventsDeleted,
      processingJobDraftsCompacted,
      remoteRunsDeleted,
      totalAffected,
      executedAt,
    };
  }
}
