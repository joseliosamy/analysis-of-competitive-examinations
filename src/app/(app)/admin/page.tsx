import type { Metadata } from 'next';
import { AdminPanelTabs } from '@/components/admin/admin-panel-tabs';
import { measureServerOp } from '@/lib/perf/measure';
import { getMaintenanceConfig } from '@/modules/maintenance/service';
import { AdminTaxonomySuggestionsService } from '@/modules/taxonomy/admin-suggestions.service';
import { UsageTelemetryService } from '@/modules/usage/service';
import { requireAdmin } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Painel Administrativo — Concurso Analytics',
};

export default async function AdminPage() {
  return measureServerOp('route:/admin', async () => {
    const [, db] = await Promise.all([requireAdmin('/admin'), getDb()]);
    const suggestionsService = new AdminTaxonomySuggestionsService(db);
    const usageService = new UsageTelemetryService(db);
    const [initialConfig, initialSuggestions, initialUsage] = await Promise.all([
      getMaintenanceConfig(),
      suggestionsService.list({ status: 'PENDING', page: 1, pageSize: 20 }),
      usageService.getDashboardSummary(30),
    ]);

    return (
      <AdminPanelTabs
        initialConfig={initialConfig}
        initialSuggestions={initialSuggestions}
        initialUsage={initialUsage}
      />
    );
  });
}
