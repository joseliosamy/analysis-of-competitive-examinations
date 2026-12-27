'use client';

import * as React from 'react';
import { Star } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { PlayerIndexItemDto, PlayerQuestionStatus } from './player-types';

export type IndexFilterMode = 'ALL' | 'UNSOLVED' | 'INCORRECT' | 'FAVORITES';

interface QuestionIndexCellProps {
  position: number;
  status: PlayerQuestionStatus;
  isFavorite: boolean;
  isCurrent: boolean;
  onSelect: (position: number) => void;
}

const STATUS_ARIA_LABEL: Record<PlayerQuestionStatus, string> = {
  UNSOLVED: 'não resolvida',
  CORRECT: 'acertou',
  INCORRECT: 'errou',
  VOID: 'anulada',
};

const QuestionIndexCell = React.memo(function QuestionIndexCell({
  position,
  status,
  isFavorite,
  isCurrent,
  onSelect,
}: QuestionIndexCellProps) {
  const displayNumber = position + 1;

  const statusClasses =
    status === 'CORRECT'
      ? 'border-[var(--status-correct-border)] bg-[var(--status-correct-bg)] text-[var(--status-correct-fg)]'
      : status === 'INCORRECT'
        ? 'border-[var(--status-incorrect-border)] bg-[var(--status-incorrect-bg)] text-[var(--status-incorrect-fg)]'
        : status === 'VOID'
          ? 'border-[var(--status-void-border)] bg-[var(--status-void-bg)] text-[var(--status-void-fg)]'
          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]';

  return (
    <button
      type="button"
      onClick={() => onSelect(position)}
      aria-current={isCurrent ? 'step' : undefined}
      aria-label={`Questão ${displayNumber} — ${STATUS_ARIA_LABEL[status]}${isFavorite ? ', favorita' : ''}`}
      className={cn(
        'relative flex h-9 items-center justify-center rounded-[var(--radius-sm)] border text-xs font-semibold tabular-nums transition-colors focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none',
        statusClasses,
        isCurrent && 'ring-2 ring-[var(--brand-primary)] ring-offset-1 ring-offset-[var(--bg-surface)]',
      )}
    >
      <span>{displayNumber}</span>
      {isFavorite ? (
        <Star
          className="absolute top-0.5 right-0.5 h-2.5 w-2.5 fill-amber-400 text-amber-500"
          aria-hidden="true"
        />
      ) : null}
    </button>
  );
});

interface QuestionIndexGridProps {
  items: PlayerIndexItemDto[];
  currentIndex: number;
  filter: IndexFilterMode;
  onFilterChange: (next: IndexFilterMode) => void;
  onSelect: (position: number) => void;
  className?: string;
}

const FILTER_OPTIONS: Array<{ id: IndexFilterMode; label: string }> = [
  { id: 'ALL', label: 'Todas' },
  { id: 'UNSOLVED', label: 'Não resolvidas' },
  { id: 'INCORRECT', label: 'Erradas' },
  { id: 'FAVORITES', label: 'Favoritas' },
];

export function QuestionIndexGrid({
  items,
  currentIndex,
  filter,
  onFilterChange,
  onSelect,
  className,
}: QuestionIndexGridProps) {
  const counts = React.useMemo(() => {
    let unsolved = 0;
    let incorrect = 0;
    let favorites = 0;
    for (const item of items) {
      if (item.status === 'UNSOLVED') unsolved += 1;
      if (item.status === 'INCORRECT') incorrect += 1;
      if (item.isFavorite) favorites += 1;
    }
    return { all: items.length, unsolved, incorrect, favorites };
  }, [items]);

  const filteredItems = React.useMemo(() => {
    if (filter === 'ALL') return items;
    if (filter === 'UNSOLVED') return items.filter((item) => item.status === 'UNSOLVED');
    if (filter === 'INCORRECT') return items.filter((item) => item.status === 'INCORRECT');
    return items.filter((item) => item.isFavorite);
  }, [items, filter]);

  const getCountForFilter = (id: IndexFilterMode) => {
    if (id === 'ALL') return counts.all;
    if (id === 'UNSOLVED') return counts.unsolved;
    if (id === 'INCORRECT') return counts.incorrect;
    return counts.favorites;
  };

  return (
    <aside
      aria-label="Índice de questões do caderno"
      className={cn(
        'rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4',
        className,
      )}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">Índice de questões</h2>
        <span className="text-xs font-medium text-[var(--text-muted)] tabular-nums">
          {items.length} {items.length === 1 ? 'questão' : 'questões'}
        </span>
      </div>

      <div className="mb-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Filtrar índice">
        {FILTER_OPTIONS.map((opt) => {
          const active = filter === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onFilterChange(opt.id)}
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none',
                active
                  ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              <span>{opt.label}</span>
              <span className="tabular-nums opacity-80">({getCountForFilter(opt.id)})</span>
            </button>
          );
        })}
      </div>

      {filteredItems.length === 0 ? (
        <p className="rounded-[var(--radius-sm)] border border-dashed border-[var(--border-subtle)] px-3 py-5 text-center text-xs text-[var(--text-muted)]">
          Nenhuma questão neste filtro.
        </p>
      ) : (
        <div className="scroll-stable grid max-h-[420px] grid-cols-5 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-6 lg:grid-cols-5">
          {filteredItems.map((item) => (
            <QuestionIndexCell
              key={item.questionId}
              position={item.position}
              status={item.status}
              isFavorite={item.isFavorite}
              isCurrent={item.position === currentIndex}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-x-3 gap-y-1.5 border-t border-[var(--border-subtle)] pt-3 text-[11px] text-[var(--text-secondary)]">
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-[3px] border border-[var(--status-correct-border)] bg-[var(--status-correct-bg)]"
            aria-hidden="true"
          />
          Acerto
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-[3px] border border-[var(--status-incorrect-border)] bg-[var(--status-incorrect-bg)]"
            aria-hidden="true"
          />
          Erro
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-[3px] border border-[var(--status-void-border)] bg-[var(--status-void-bg)]"
            aria-hidden="true"
          />
          Anulada
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            aria-hidden="true"
          />
          Aberta
        </span>
      </div>
    </aside>
  );
}
