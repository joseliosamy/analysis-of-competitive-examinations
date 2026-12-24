'use client';

import * as React from 'react';
import { Tags, Wrench } from 'lucide-react';
import type { SystemMaintenanceConfig } from '@/modules/maintenance/types';
import type { AdminSuggestionsListResultDto } from '@/modules/taxonomy/admin-suggestions.service';
import { AdminMaintenanceWorkspace } from './admin-maintenance-workspace';
import { AdminTaxonomySuggestions } from './admin-taxonomy-suggestions';

interface AdminPanelTabsProps {
  initialConfig: SystemMaintenanceConfig;
  initialSuggestions: AdminSuggestionsListResultDto;
}

export function AdminPanelTabs({ initialConfig, initialSuggestions }: AdminPanelTabsProps) {
  const [activeTab, setActiveTab] = React.useState<'maintenance' | 'taxonomy'>('maintenance');
  const [pendingCount, setPendingCount] = React.useState(initialSuggestions.pendingCount);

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
          onClick={() => setActiveTab('maintenance')}
          className={`inline-flex items-center gap-2 rounded-[var(--radius-md)] px-4 py-2 text-sm font-medium transition-colors ${
            activeTab === 'maintenance'
              ? 'bg-[var(--brand-primary)] text-white shadow-sm'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Wrench className="h-4 w-4" aria-hidden="true" />
          Manutenção
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'taxonomy'}
          onClick={() => setActiveTab('taxonomy')}
          className={`inline-flex items-center gap-2 rounded-[var(--radius-md)] px-4 py-2 text-sm font-medium transition-colors ${
            activeTab === 'taxonomy'
              ? 'bg-[var(--brand-primary)] text-white shadow-sm'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Tags className="h-4 w-4" aria-hidden="true" />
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
      </div>

      {activeTab === 'maintenance' ? (
        <AdminMaintenanceWorkspace initialConfig={initialConfig} />
      ) : (
        <AdminTaxonomySuggestions
          initialData={initialSuggestions}
          onPendingCountChange={setPendingCount}
        />
      )}
    </div>
  );
}
