'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import { Activity, BarChart3, Database, Loader2, Tags, Wrench } from 'lucide-react';
import { CardBlockSkeleton } from '@/components/ui/skeleton';
import type { AdminAccessSummaryDto } from '@/modules/analytics/access-types';
import type { GitOpsHealthSummaryDto } from '@/modules/governance/types';
import type { SystemMaintenanceConfig } from '@/modules/maintenance/types';
import type { AdminSuggestionsListResultDto } from '@/modules/taxonomy/admin-suggestions.service';
import type { UsageDashboardSummaryDto } from '@/modules/usage/types';
import { AdminMaintenanceWorkspace } from './admin-maintenance-workspace';

const AdminTaxonomySuggestions = dynamic(
  () => import('./admin-taxonomy-suggestions').then((m) => m.AdminTaxonomySuggestions),
  { loading: () => <CardBlockSkeleton /> },
);

const AdminUsagePanel = dynamic(
  () => import('./admin-usage-panel').then((m) => m.AdminUsagePanel),
  { loading: () => <CardBlockSkeleton /> },
);

const AdminAccessPanel = dynamic(
  () => import('./admin-access-panel').then((m) => m.AdminAccessPanel),
  { loading: () => <CardBlockSkeleton /> },
);

const AdminGitOpsPanel = dynamic(
  () => import('./admin-gitops-panel').then((m) => m.AdminGitOpsPanel),
  { loading: () => <CardBlockSkeleton /> },
);

interface AdminPanelTabsProps {
  initialTab?: AdminTabKey;
  initialConfig: SystemMaintenanceConfig;
  initialSuggestions: AdminSuggestionsListResultDto;
  initialUsage: UsageDashboardSummaryDto;
  initialAccess?: AdminAccessSummaryDto;
  initialGovernance?: GitOpsHealthSummaryDto;
}

export type AdminTabKey = 'maintenance' | 'taxonomy' | 'usage' | 'access' | 'governance';

export function AdminPanelTabs({
  initialTab = 'maintenance',
  initialConfig,
  initialSuggestions,
  initialUsage,
  initialAccess,
  initialGovernance,
}: AdminPanelTabsProps) {
  const [activeTab, setActiveTab] = React.useState<AdminTabKey>(initialTab);
  const [isTabPending, startTabTransition] = React.useTransition();
  const [pendingTab, setPendingTab] = React.useState<AdminTabKey | null>(null);
  const [pendingCount, setPendingCount] = React.useState(initialSuggestions.pendingCount);

  React.useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('tab') === activeTab) return;
    url.searchParams.set('tab', activeTab);
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }, [activeTab]);

  function selectTab(next: AdminTabKey) {
    if (next === activeTab) return;
    setPendingTab(next);
    startTabTransition(() => {
      setActiveTab(next);
      setPendingTab(null);
    });
  }

  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Seções do painel administrativo"
        className="inline-flex flex-wrap gap-2 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'maintenance'}
          onClick={() => selectTab('maintenance')}
          className={`inline-flex items-center gap-2 rounded-[var(--radius-md)] px-4 py-2 text-sm font-medium transition-colors ${
            activeTab === 'maintenance'
              ? 'bg-[var(--brand-primary)] text-white shadow-sm'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]'
          }`}
        >
          {isTabPending && pendingTab === 'maintenance' ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Wrench className="h-4 w-4" aria-hidden="true" />
          )}
          Manutenção
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'taxonomy'}
          onClick={() => selectTab('taxonomy')}
          className={`inline-flex items-center gap-2 rounded-[var(--radius-md)] px-4 py-2 text-sm font-medium transition-colors ${
            activeTab === 'taxonomy'
              ? 'bg-[var(--brand-primary)] text-white shadow-sm'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]'
          }`}
        >
          {isTabPending && pendingTab === 'taxonomy' ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Tags className="h-4 w-4" aria-hidden="true" />
          )}
          Taxonomia (IA)
          <span
            className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
              activeTab === 'taxonomy'
                ? 'bg-white/20 text-white'
                : 'bg-[var(--bg-surface-subtle)] text-[var(--text-primary)]'
            }`}
          >
            {pendingCount}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'usage'}
          onClick={() => selectTab('usage')}
          className={`inline-flex items-center gap-2 rounded-[var(--radius-md)] px-4 py-2 text-sm font-medium transition-colors ${
            activeTab === 'usage'
              ? 'bg-[var(--brand-primary)] text-white shadow-sm'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]'
          }`}
        >
          {isTabPending && pendingTab === 'usage' ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Activity className="h-4 w-4" aria-hidden="true" />
          )}
          Consumo e Limites
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'access'}
          onClick={() => selectTab('access')}
          className={`inline-flex items-center gap-2 rounded-[var(--radius-md)] px-4 py-2 text-sm font-medium transition-colors ${
            activeTab === 'access'
              ? 'bg-[var(--brand-primary)] text-white shadow-sm'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]'
          }`}
        >
          {isTabPending && pendingTab === 'access' ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <BarChart3 className="h-4 w-4" aria-hidden="true" />
          )}
          Acessos
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'governance'}
          onClick={() => selectTab('governance')}
          className={`inline-flex items-center gap-2 rounded-[var(--radius-md)] px-4 py-2 text-sm font-medium transition-colors ${
            activeTab === 'governance'
              ? 'bg-[var(--brand-primary)] text-white shadow-sm'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]'
          }`}
        >
          {isTabPending && pendingTab === 'governance' ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Database className="h-4 w-4" aria-hidden="true" />
          )}
          GitOps &amp; Escala
        </button>
      </div>

      {activeTab === 'maintenance' ? (
        <AdminMaintenanceWorkspace initialConfig={initialConfig} />
      ) : activeTab === 'taxonomy' ? (
        <AdminTaxonomySuggestions
          initialData={initialSuggestions}
          onPendingCountChange={setPendingCount}
        />
      ) : activeTab === 'usage' ? (
        <AdminUsagePanel initialSummary={initialUsage} />
      ) : activeTab === 'access' ? (
        <AdminAccessPanel initialSummary={initialAccess} />
      ) : (
        <AdminGitOpsPanel initialSummary={initialGovernance} />
      )}
    </div>
  );
}
