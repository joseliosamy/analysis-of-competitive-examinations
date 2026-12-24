'use client';

import * as React from 'react';
import { CheckCircle2, CircleDashed, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface QuickGridQuestion {
  n: number;
  status: string;
  value: unknown;
}

interface QuickAnswerGridProps {
  questions: QuickGridQuestion[];
  onChangeAnswer: (n: number, status: 'ANSWERED' | 'BLANK', value: 'TRUE' | 'FALSE' | null) => void;
  onMarkRemainingBlank: () => void;
}

function isFilled(q: QuickGridQuestion): boolean {
  const s = q.status.toUpperCase();
  return s === 'ANSWERED' || s === 'BLANK';
}

function isTrueChoice(q: QuickGridQuestion): boolean {
  const v = String(q.value ?? '').trim().toUpperCase();
  return q.status.toUpperCase() === 'ANSWERED' && (v === 'TRUE' || v === 'C' || v === 'CERTO');
}

function isFalseChoice(q: QuickGridQuestion): boolean {
  const v = String(q.value ?? '').trim().toUpperCase();
  return q.status.toUpperCase() === 'ANSWERED' && (v === 'FALSE' || v === 'E' || v === 'ERRADO');
}

export function QuickAnswerGrid({
  questions,
  onChangeAnswer,
  onMarkRemainingBlank,
}: QuickAnswerGridProps) {
  const [onlyUnfilled, setOnlyUnfilled] = React.useState(false);
  const [focusedNumber, setFocusedNumber] = React.useState<number>(questions[0]?.n ?? 1);
  const rowRefs = React.useRef<Map<number, HTMLDivElement>>(new Map());

  const sorted = React.useMemo(
    () => [...questions].sort((a, b) => a.n - b.n),
    [questions],
  );
  const visible = React.useMemo(
    () => (onlyUnfilled ? sorted.filter((q) => !isFilled(q)) : sorted),
    [sorted, onlyUnfilled],
  );

  const unfilledCount = React.useMemo(
    () => sorted.filter((q) => !isFilled(q)).length,
    [sorted],
  );

  function focusQuestion(n: number) {
    setFocusedNumber(n);
    const el = rowRefs.current.get(n);
    if (el) {
      el.focus({ preventScroll: false });
    }
  }

  function advanceFrom(currentN: number) {
    const idx = visible.findIndex((q) => q.n === currentN);
    const next = visible[idx + 1] ?? sorted.find((q) => q.n > currentN);
    if (next) {
      focusQuestion(next.n);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLDivElement>, n: number) {
    const key = e.key.toLowerCase();
    if (key === 'c') {
      e.preventDefault();
      onChangeAnswer(n, 'ANSWERED', 'TRUE');
      advanceFrom(n);
    } else if (key === 'e') {
      e.preventDefault();
      onChangeAnswer(n, 'ANSWERED', 'FALSE');
      advanceFrom(n);
    } else if (key === ' ' || key === 'b') {
      e.preventDefault();
      onChangeAnswer(n, 'BLANK', null);
      advanceFrom(n);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const idx = visible.findIndex((q) => q.n === n);
      if (visible[idx + 1]) focusQuestion(visible[idx + 1]!.n);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const idx = visible.findIndex((q) => q.n === n);
      if (visible[idx - 1]) focusQuestion(visible[idx - 1]!.n);
    }
  }

  // Divide em 4 colunas (ex.: 4x30 para 120 itens) no desktop
  const colSize = Math.max(1, Math.ceil(visible.length / 4));
  const columns: QuickGridQuestion[][] = [];
  for (let i = 0; i < visible.length; i += colSize) {
    columns.push(visible.slice(i, i + colSize));
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
          <span className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-2 py-1">
            Atalhos: <kbd className="font-semibold text-[var(--text-primary)]">C</kbd> Certo ·{' '}
            <kbd className="font-semibold text-[var(--text-primary)]">E</kbd> Errado ·{' '}
            <kbd className="font-semibold text-[var(--text-primary)]">Espaço/B</kbd> Branco (auto-avanço)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[var(--text-primary)]">
            <input
              type="checkbox"
              checked={onlyUnfilled}
              onChange={(e) => setOnlyUnfilled(e.target.checked)}
              className="rounded border-[var(--border-strong)]"
            />
            Só não preenchidas ({unfilledCount})
          </label>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={unfilledCount === 0}
            onClick={onMarkRemainingBlank}
          >
            Marcar restantes em branco
          </Button>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)] p-6 text-center text-sm text-[var(--text-secondary)]">
          Todas as questões estão preenchidas neste filtro.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {columns.map((col, colIdx) => (
            <div
              key={colIdx}
              className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            >
              {col.map((q) => {
                const isC = isTrueChoice(q);
                const isE = isFalseChoice(q);
                const isB = q.status.toUpperCase() === 'BLANK';
                const isFocused = focusedNumber === q.n;
                return (
                  <div
                    key={q.n}
                    ref={(el) => {
                      if (el) rowRefs.current.set(q.n, el);
                      else rowRefs.current.delete(q.n);
                    }}
                    tabIndex={0}
                    role="group"
                    aria-label={`Questão ${q.n}`}
                    onFocus={() => setFocusedNumber(q.n)}
                    onKeyDown={(e) => handleKeyDown(e, q.n)}
                    className={`flex items-center justify-between gap-1 px-2.5 py-1.5 text-xs outline-none transition-colors ${
                      isFocused
                        ? 'bg-[var(--brand-primary)]/10 ring-1 ring-inset ring-[var(--brand-primary)]/40'
                        : 'hover:bg-[var(--bg-surface-subtle)]'
                    }`}
                  >
                    <span className="w-8 font-semibold text-[var(--text-primary)] tabular-nums">
                      #{String(q.n).padStart(3, '0')}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Questão ${q.n}: Certo`}
                        aria-pressed={isC}
                        onClick={() => {
                          onChangeAnswer(q.n, 'ANSWERED', 'TRUE');
                          advanceFrom(q.n);
                        }}
                        className={`inline-flex h-6 min-w-7 items-center justify-center rounded border px-1.5 font-semibold transition-colors ${
                          isC
                            ? 'border-[var(--status-correct-border)] bg-[var(--status-correct-bg)] text-[var(--status-correct-fg)]'
                            : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        {isC ? <CheckCircle2 className="mr-0.5 h-3 w-3" aria-hidden="true" /> : null}
                        C
                      </button>
                      <button
                        type="button"
                        aria-label={`Questão ${q.n}: Errado`}
                        aria-pressed={isE}
                        onClick={() => {
                          onChangeAnswer(q.n, 'ANSWERED', 'FALSE');
                          advanceFrom(q.n);
                        }}
                        className={`inline-flex h-6 min-w-7 items-center justify-center rounded border px-1.5 font-semibold transition-colors ${
                          isE
                            ? 'border-[var(--status-incorrect-border)] bg-[var(--status-incorrect-bg)] text-[var(--status-incorrect-fg)]'
                            : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        {isE ? <XCircle className="mr-0.5 h-3 w-3" aria-hidden="true" /> : null}
                        E
                      </button>
                      <button
                        type="button"
                        aria-label={`Questão ${q.n}: Em branco`}
                        aria-pressed={isB}
                        onClick={() => {
                          onChangeAnswer(q.n, 'BLANK', null);
                          advanceFrom(q.n);
                        }}
                        className={`inline-flex h-6 min-w-7 items-center justify-center rounded border px-1.5 font-semibold transition-colors ${
                          isB
                            ? 'border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] text-[var(--text-primary)]'
                            : 'border-[var(--border-subtle)] text-[var(--text-muted)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        {isB ? <CircleDashed className="mr-0.5 h-3 w-3" aria-hidden="true" /> : null}
                        B
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
