'use client';

import * as React from 'react';
import { Star, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { PlayerIndexItemDto, PlayerQuestionStatus } from './player-types';

export type IndexFilterMode = 'ALL' | 'UNSOLVED' | 'INCORRECT' | 'CORRECT' | 'FAVORITES';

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
        'relative flex h-9 items-center justify-center rounded-sm border text-xs font-semibold tabular-nums transition-colors focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none',
        statusClasses,
        isCurrent &&
          'ring-2 ring-[var(--brand-primary)] ring-offset-1 ring-offset-[var(--bg-surface-solid)]',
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
  onClose?: () => void;
  jumpInputRef?: React.RefObject<HTMLInputElement | null>;
  className?: string;
}

const FILTER_OPTIONS: Array<{ id: IndexFilterMode; label: string }> = [
  { id: 'ALL', label: 'Todas' },
  { id: 'UNSOLVED', label: 'Não resolvidas' },
  { id: 'INCORRECT', label: 'Erradas' },
  { id: 'CORRECT', label: 'Acertadas' },
  { id: 'FAVORITES', label: 'Favoritas' },
];

export function QuestionIndexGrid({
  items,
  currentIndex,
  filter,
  onFilterChange,
  onSelect,
  onClose,
  jumpInputRef,
  className,
}: QuestionIndexGridProps) {
  const [jumpValue, setJumpValue] = React.useState('');

  const counts = React.useMemo(() => {
    let unsolved = 0;
    let incorrect = 0;
    let correct = 0;
    let favorites = 0;
    for (const item of items) {
      if (item.status === 'UNSOLVED') unsolved += 1;
      if (item.status === 'INCORRECT') incorrect += 1;
      if (item.status === 'CORRECT') correct += 1;
      if (item.isFavorite) favorites += 1;
    }
    return { all: items.length, unsolved, incorrect, correct, favorites };
  }, [items]);

  const filteredItems = React.useMemo(() => {
    if (filter === 'ALL') return items;
    if (filter === 'UNSOLVED') return items.filter((item) => item.status === 'UNSOLVED');
    if (filter === 'INCORRECT') return items.filter((item) => item.status === 'INCORRECT');
    if (filter === 'CORRECT') return items.filter((item) => item.status === 'CORRECT');
    return items.filter((item) => item.isFavorite);
  }, [items, filter]);

  const getCountForFilter = (id: IndexFilterMode) => {
    if (id === 'ALL') return counts.all;
    if (id === 'UNSOLVED') return counts.unsolved;
    if (id === 'INCORRECT') return counts.incorrect;
    if (id === 'CORRECT') return counts.correct;
    return counts.favorites;
  };

  const handleJumpSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const num = Number(jumpValue);
    if (!Number.isInteger(num) || num < 1 || num > items.length) return;
    onSelect(num - 1);
    setJumpValue('');
  };

  return (
    <aside
      aria-label="Índice de questões do caderno"
      className={cn(
        'rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] p-4 shadow-sm',
        className,
      )}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Índice do caderno</h2>
          <span className="text-xs font-medium text-[var(--text-muted)] tabular-nums">
            ({items.length} {items.length === 1 ? 'questão' : 'questões'})
          </span>
        </div>

        <div className="flex items-center gap-2">
          <form onSubmit={handleJumpSubmit} className="flex items-center gap-1.5">
            <label htmlFor="jump-to-question-input" className="sr-only">
              Ir para questão número
            </label>
            <input
              ref={jumpInputRef}
              id="jump-to-question-input"
              type="number"
              min={1}
              max={items.length}
              value={jumpValue}
              onChange={(e) => setJumpValue(e.target.value)}
              placeholder={`Ir para nº (1–${items.length})`}
              className="h-8 w-32 rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] tabular-nums placeholder:text-[var(--text-muted)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
            />
            <Button type="submit" size="sm" variant="secondary" className="h-8 px-2.5 text-xs">
              Ir
            </Button>
          </form>

          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar índice do caderno"
              title="Fechar índice"
              className="inline-flex h-8 w-8 items-center justify-center rounded-sm text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>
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
        <p className="rounded-sm border border-dashed border-[var(--border-subtle)] px-3 py-5 text-center text-xs text-[var(--text-muted)]">
          Nenhuma questão neste filtro.
        </p>
      ) : (
        <div className="scroll-stable grid max-h-[280px] grid-cols-6 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-10 md:grid-cols-12">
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

      <div className="mt-3.5 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-[var(--border-subtle)] pt-3 text-[11px] text-[var(--text-secondary)]">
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
          Não resolvida
        </span>
      </div>
    </aside>
  );
}
