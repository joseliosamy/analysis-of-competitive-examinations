import { Suspense } from 'react';
import type { Metadata } from 'next';
import { DesempenhoWorkspace } from '@/components/desempenho/desempenho-workspace';
import { CardBlockSkeleton, KpiRowSkeleton, PageHeaderSkeleton, Skeleton } from '@/components/ui/skeleton';
import { buildTenantCacheKey, CACHE_TAGS, cachedQuery } from '@/lib/cache/tags';
import { measureServerOp } from '@/lib/perf/measure';
import { PlatformQuestionsAnalyticsService } from '@/modules/analytics/platform-questions-service';
import { AnalyticsService } from '@/modules/analytics/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Desempenho — Concurso Analytics',
};

function DesempenhoStreamFallback() {
  return (
    <div className="space-y-6" role="status" aria-label="Carregando indicadores de desempenho">
      <PageHeaderSkeleton withAction />
      <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      </div>
      <KpiRowSkeleton count={4} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <CardBlockSkeleton className="lg:col-span-5" />
        <CardBlockSkeleton className="lg:col-span-7" />
      </div>
    </div>
  );
}

async function DesempenhoStreamContent({ userId }: { userId: string }) {
  const [initialData, initialPlatformData] = await measureServerOp('route:/desempenho', async () => {
    const db = await getDb();
    const examsService = new AnalyticsService(db);
    const platformService = new PlatformQuestionsAnalyticsService(db);

    return Promise.all([
      cachedQuery(
        () => examsService.getDashboardAnalytics(userId, {}),
        buildTenantCacheKey(userId, 'performance-default'),
        {
          tags: [
            CACHE_TAGS.tenantPerformance(userId),
            CACHE_TAGS.tenantExams(userId),
            CACHE_TAGS.tenantTaxonomy(userId),
          ],
          revalidate: 120,
        },
      ),
      cachedQuery(
        () => platformService.getAnalytics(userId, { period: 'all' }),
        buildTenantCacheKey(userId, 'platform-performance-default'),
        {
          tags: [
            CACHE_TAGS.tenantPlatformPerformance(userId),
            CACHE_TAGS.tenantNotebooks(userId),
          ],
          revalidate: 120,
        },
      ),
    ]);
  });

  return (
    <DesempenhoWorkspace
      initialData={initialData}
      initialPlatformData={initialPlatformData}
    />
  );
}

export default async function DesempenhoPage() {
  const { user } = await requireUser('/desempenho');

  return (
    <Suspense fallback={<DesempenhoStreamFallback />}>
      <DesempenhoStreamContent userId={user.id} />
    </Suspense>
  );
}
