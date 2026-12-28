import { Suspense } from 'react';
import type { Metadata } from 'next';
import { AdminPanelTabs, type AdminTabKey } from '@/components/admin/admin-panel-tabs';
import { CardBlockSkeleton, KpiRowSkeleton, Skeleton } from '@/components/ui/skeleton';
import { buildGlobalCacheKey, CACHE_TAGS, cachedQuery } from '@/lib/cache/tags';
import { measureServerOp } from '@/lib/perf/measure';
import { PageAccessService } from '@/modules/analytics/access-service';
import { TelemetryGovernanceService } from '@/modules/governance/service';
import { getMaintenanceConfig } from '@/modules/maintenance/service';
import { AdminTaxonomySuggestionsService } from '@/modules/taxonomy/admin-suggestions.service';
import { UsageTelemetryService } from '@/modules/usage/service';
import { requireAdmin } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Painel Administrativo — Concurso Analytics',
};

function AdminPanelStreamFallback() {
  return (
    <div className="space-y-6" role="status" aria-label="Carregando dados administrativos">
      <div className="inline-flex flex-wrap gap-2 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5">
        <Skeleton className="h-9 w-28 rounded-[var(--radius-md)]" />
        <Skeleton className="h-9 w-36 rounded-[var(--radius-md)]" />
        <Skeleton className="h-9 w-36 rounded-[var(--radius-md)]" />
      </div>
      <KpiRowSkeleton count={3} />
      <CardBlockSkeleton />
    </div>
  );
}

const ADMIN_TAB_MAP: Record<string, AdminTabKey> = {
  maintenance: 'maintenance',
  taxonomy: 'taxonomy',
  usage: 'usage',
  access: 'access',
  governance: 'governance',
  gitops: 'governance',
};

function parseAdminTab(raw: string | undefined): AdminTabKey {
  if (!raw) return 'maintenance';
  return ADMIN_TAB_MAP[raw.trim().toLowerCase()] ?? 'maintenance';
}

async function AdminPanelStreamContent({ initialTab }: { initialTab: AdminTabKey }) {
  const [initialConfig, initialSuggestions, initialUsage, initialAccess, initialGovernance] =
    await measureServerOp('route:/admin', async () => {
      const db = await getDb();
      const suggestionsService = new AdminTaxonomySuggestionsService(db);
      const usageService = new UsageTelemetryService(db);
      const accessService = new PageAccessService(db);
      const governanceService = new TelemetryGovernanceService(db);
      return Promise.all([
        getMaintenanceConfig(),
        suggestionsService.list({ status: 'PENDING', page: 1, pageSize: 20 }),
        cachedQuery(
          () => usageService.getDashboardSummary(30),
          buildGlobalCacheKey('admin-usage-summary', '30'),
          {
            tags: [CACHE_TAGS.adminUsageSummary()],
            revalidate: 60,
          },
        ),
        accessService.getAdminAccessSummary('1d'),
        governanceService.getGitOpsHealthSummary(90),
      ]);
    });

  return (
    <AdminPanelTabs
      initialTab={initialTab}
      initialConfig={initialConfig}
      initialSuggestions={initialSuggestions}
      initialUsage={initialUsage}
      initialAccess={initialAccess}
      initialGovernance={initialGovernance}
    />
  );
}

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const sp = await searchParams;
  const initialTab = parseAdminTab(sp.tab);
  await requireAdmin(initialTab === 'maintenance' ? '/admin' : `/admin?tab=${initialTab}`);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          Painel Administrativo
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Gerencie manutenção do sistema, sugestões de taxonomia, consumo das integrações e acessos.
        </p>
      </div>
      <Suspense fallback={<AdminPanelStreamFallback />}>
        <AdminPanelStreamContent initialTab={initialTab} />
      </Suspense>
    </div>
  );
}
