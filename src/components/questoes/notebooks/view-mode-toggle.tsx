'use client';

import * as React from 'react';
import { LayoutGrid, List } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ViewMode } from './types';

const VIEW_MODE_EVENT = 'ca:notebooks-view-mode-change';

export function usePersistedViewMode(storageKey: string): [ViewMode, (next: ViewMode) => void] {
  const subscribe = React.useCallback(
    (onStoreChange: () => void) => {
      const handleStorage = (e: StorageEvent) => {
        if (e.key === storageKey) onStoreChange();
      };
      const handleCustom = () => onStoreChange();
      window.addEventListener('storage', handleStorage);
      window.addEventListener(VIEW_MODE_EVENT, handleCustom);
      return () => {
        window.removeEventListener('storage', handleStorage);
        window.removeEventListener(VIEW_MODE_EVENT, handleCustom);
      };
    },
    [storageKey],
  );

  const getSnapshot = React.useCallback((): ViewMode => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      return saved === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  }, [storageKey]);

  const viewMode = React.useSyncExternalStore(subscribe, getSnapshot, () => 'grid' as ViewMode);

  const setViewMode = React.useCallback(
    (next: ViewMode) => {
      try {
        window.localStorage.setItem(storageKey, next);
      } catch {
        // ignore storage errors
      }
      window.dispatchEvent(new Event(VIEW_MODE_EVENT));
    },
    [storageKey],
  );

  return [viewMode, setViewMode];
}

interface ViewModeToggleProps {
  value: ViewMode;
  onChange: (next: ViewMode) => void;
}

export function ViewModeToggle({ value, onChange }: ViewModeToggleProps) {
  return (
    <div
      className="inline-flex items-center gap-0.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
      role="group"
      aria-label="Exibir por"
    >
      <button
        type="button"
        onClick={() => onChange('list')}
        aria-pressed={value === 'list'}
        className={cn(
          'inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 text-xs font-medium transition-colors',
          value === 'list'
            ? 'bg-[var(--brand-primary)] text-white'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]',
        )}
      >
        <List className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">Lista</span>
      </button>
      <button
        type="button"
        onClick={() => onChange('grid')}
        aria-pressed={value === 'grid'}
        className={cn(
          'inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 text-xs font-medium transition-colors',
          value === 'grid'
            ? 'bg-[var(--brand-primary)] text-white'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]',
        )}
      >
        <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">Grade</span>
      </button>
    </div>
  );
}
