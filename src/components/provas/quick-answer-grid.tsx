'use client';

import * as React from 'react';
import { CheckCircle2, CircleDashed, Undo2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface QuickGridQuestion {
  n: number;
  questionType?: string;
  alternativesCount?: number;
  alternativeKeys?: string[];
  status: string;
  value: unknown;
}

type AnswerValue = 'TRUE' | 'FALSE' | 'A' | 'B' | 'C' | 'D' | 'E' | null;

interface QuickAnswerGridProps {
  questions: QuickGridQuestion[];
  onChangeAnswer: (n: number, status: 'ANSWERED' | 'BLANK', value: AnswerValue) => void;
  onMarkRemainingBlank: () => void;
  canUndo?: boolean;
  onUndo?: () => void;
  autoSaveLabel?: string | null;
  autoFocusOnMount?: boolean;
}

function isFilled(q: QuickGridQuestion): boolean {
  const s = q.status.toUpperCase();
  return s === 'ANSWERED' || s === 'BLANK';
}

function isSingleChoiceType(questionType?: string): boolean {
  return questionType?.toUpperCase() === 'SINGLE_CHOICE';
}

function isTrueChoice(status: string, value: unknown): boolean {
  const v = String(value ?? '').trim().toUpperCase();
  return status.toUpperCase() === 'ANSWERED' && (v === 'TRUE' || v === 'C' || v === 'CERTO');
}

function isFalseChoice(status: string, value: unknown): boolean {
  const v = String(value ?? '').trim().toUpperCase();
  return status.toUpperCase() === 'ANSWERED' && (v === 'FALSE' || v === 'E' || v === 'ERRADO');
}

function isLetterChoice(status: string, value: unknown, letter: string): boolean {
  const v = String(value ?? '').trim().toUpperCase();
  return status.toUpperCase() === 'ANSWERED' && v === letter;
}

interface QuickGridRowProps {
  n: number;
  questionType?: string;
  alternativesCount?: number;
  alternativeKeys?: string[];
  status: string;
  value: unknown;
  isFocused: boolean;
  onSelectAnswer: (n: number, status: 'ANSWERED' | 'BLANK', value: AnswerValue) => void;
  onFocusRow: (n: number) => void;
  onKeyDownRow: (
    e: React.KeyboardEvent<HTMLDivElement>,
    n: number,
    questionType?: string,
    allowedLetters?: readonly string[],
  ) => void;
  registerRowRef: (n: number, el: HTMLDivElement | null) => void;
}

const LETTERS_4 = ['A', 'B', 'C', 'D'] as const;
const LETTERS_5 = ['A', 'B', 'C', 'D', 'E'] as const;

function resolveRowLetters(
  alternativesCount?: number,
  alternativeKeys?: string[],
): readonly string[] {
  if (alternativeKeys && alternativeKeys.length > 0) {
    return alternativeKeys;
  }
  return alternativesCount === 4 ? LETTERS_4 : LETTERS_5;
}

const QuickGridRow = React.memo(function QuickGridRow({
  n,
  questionType,
  alternativesCount,
  alternativeKeys,
  status,
  value,
  isFocused,
  onSelectAnswer,
  onFocusRow,
  onKeyDownRow,
  registerRowRef,
}: QuickGridRowProps) {
  const mc = isSingleChoiceType(questionType);
  const isB = status.toUpperCase() === 'BLANK';
  const letters = resolveRowLetters(alternativesCount, alternativeKeys);
  const normalizedSelected = String(value ?? '').trim().toUpperCase();
  const hasOutOfOptionsAnswer =
    mc &&
    status.toUpperCase() === 'ANSWERED' &&
    normalizedSelected.length > 0 &&
    !letters.includes(normalizedSelected);
  const isTrue = !mc && isTrueChoice(status, value);
  const isFalse = !mc && isFalseChoice(status, value);

  return (
    <div
      ref={(el) => registerRowRef(n, el)}
      tabIndex={0}
      role="group"
      aria-label={`Questão ${n}`}
      onFocus={() => onFocusRow(n)}
      onKeyDown={(e) => onKeyDownRow(e, n, questionType, letters)}
      className={`flex items-center justify-between gap-1 px-2.5 py-1.5 text-xs outline-none transition-colors ${
        hasOutOfOptionsAnswer
          ? 'bg-[var(--status-incorrect-bg)] ring-1 ring-inset ring-[var(--status-incorrect-border)]'
          : isFocused
            ? 'bg-[var(--brand-primary)]/10 ring-1 ring-inset ring-[var(--brand-primary)]/40'
            : 'hover:bg-[var(--bg-surface-subtle)]'
      }`}
    >
      <span className="w-8 shrink-0 font-semibold text-[var(--text-primary)] tabular-nums">
        #{String(n).padStart(3, '0')}
      </span>

      {mc ? (
        <div className="flex flex-wrap items-center justify-end gap-1">
          {hasOutOfOptionsAnswer ? (
            <span
              title={`Resposta "${normalizedSelected}" não está entre as alternativas extraídas (${letters.join(', ')})`}
              className="rounded border border-[var(--status-incorrect-border)] bg-[var(--status-incorrect-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--status-incorrect-fg)]"
            >
              {normalizedSelected}!
            </span>
          ) : null}
          {letters.map((letter) => {
            const selected = isLetterChoice(status, value, letter);
            return (
              <button
                key={letter}
                type="button"
                aria-label={`Questão ${n}: ${letter}`}
                aria-pressed={selected}
                onClick={() => onSelectAnswer(n, 'ANSWERED', letter as AnswerValue)}
                className={`inline-flex h-6 min-w-7 items-center justify-center rounded border px-1.5 font-semibold transition-colors ${
                  selected
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                    : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                }`}
              >
                {letter}
              </button>
            );
          })}
          <button
            type="button"
            aria-label={`Questão ${n}: Em branco`}
            aria-pressed={isB}
            onClick={() => onSelectAnswer(n, 'BLANK', null)}
            className={`inline-flex h-6 items-center justify-center rounded border px-1.5 font-semibold transition-colors ${
              isB
                ? 'border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] text-[var(--text-primary)]'
                : 'border-[var(--border-subtle)] text-[var(--text-muted)] hover:border-[var(--border-strong)]'
            }`}
          >
            {isB ? <CircleDashed className="mr-0.5 h-3 w-3" aria-hidden="true" /> : null}
            Branco
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label={`Questão ${n}: Certo`}
            aria-pressed={isTrue}
            onClick={() => onSelectAnswer(n, 'ANSWERED', 'TRUE')}
            className={`inline-flex h-6 min-w-7 items-center justify-center rounded border px-1.5 font-semibold transition-colors ${
              isTrue
                ? 'border-[var(--status-correct-border)] bg-[var(--status-correct-bg)] text-[var(--status-correct-fg)]'
                : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
            }`}
          >
            {isTrue ? <CheckCircle2 className="mr-0.5 h-3 w-3" aria-hidden="true" /> : null}
            C
          </button>
          <button
            type="button"
            aria-label={`Questão ${n}: Errado`}
            aria-pressed={isFalse}
            onClick={() => onSelectAnswer(n, 'ANSWERED', 'FALSE')}
            className={`inline-flex h-6 min-w-7 items-center justify-center rounded border px-1.5 font-semibold transition-colors ${
              isFalse
                ? 'border-[var(--status-incorrect-border)] bg-[var(--status-incorrect-bg)] text-[var(--status-incorrect-fg)]'
                : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
            }`}
          >
            {isFalse ? <XCircle className="mr-0.5 h-3 w-3" aria-hidden="true" /> : null}
            E
          </button>
          <button
            type="button"
            aria-label={`Questão ${n}: Em branco`}
            aria-pressed={isB}
            onClick={() => onSelectAnswer(n, 'BLANK', null)}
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
      )}
    </div>
  );
});

export function QuickAnswerGrid({
  questions,
  onChangeAnswer,
  onMarkRemainingBlank,
  canUndo = false,
  onUndo,
  autoSaveLabel = null,
  autoFocusOnMount = false,
}: QuickAnswerGridProps) {
  const [onlyUnfilled, setOnlyUnfilled] = React.useState(false);
  const [focusedNumber, setFocusedNumber] = React.useState<number>(questions[0]?.n ?? 1);
  const gridContainerRef = React.useRef<HTMLDivElement | null>(null);
  const rowRefs = React.useRef<Map<number, HTMLDivElement>>(new Map());
  const didAutoFocusRef = React.useRef(false);

  const sorted = React.useMemo(() => [...questions].sort((a, b) => a.n - b.n), [questions]);
  const visible = React.useMemo(
    () => (onlyUnfilled ? sorted.filter((q) => !isFilled(q)) : sorted),
    [sorted, onlyUnfilled],
  );
  const hasMultipleChoice = React.useMemo(
    () => sorted.some((q) => isSingleChoiceType(q.questionType)),
    [sorted],
  );
  const unfilledCount = React.useMemo(() => sorted.filter((q) => !isFilled(q)).length, [sorted]);
  const filledCount = sorted.length - unfilledCount;
  const filledPct = sorted.length > 0 ? Math.round((filledCount / sorted.length) * 100) : 0;

  React.useEffect(() => {
    if (!onUndo || !canUndo) return;
    function handleUndoKey(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !event.shiftKey) {
        const tag = (event.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        event.preventDefault();
        onUndo?.();
      }
    }
    window.addEventListener('keydown', handleUndoKey);
    return () => window.removeEventListener('keydown', handleUndoKey);
  }, [onUndo, canUndo]);

  const visibleRef = React.useRef(visible);
  const sortedRef = React.useRef(sorted);
  React.useEffect(() => {
    visibleRef.current = visible;
    sortedRef.current = sorted;
  }, [visible, sorted]);

  const registerRowRef = React.useCallback((n: number, el: HTMLDivElement | null) => {
    if (el) rowRefs.current.set(n, el);
    else rowRefs.current.delete(n);
  }, []);

  React.useEffect(() => {
    if (!autoFocusOnMount || didAutoFocusRef.current) return;
    didAutoFocusRef.current = true;
    const targetQ = sortedRef.current.find((q) => !isFilled(q)) ?? sortedRef.current[0];
    if (targetQ) {
      setFocusedNumber(targetQ.n);
    }

    const timer = window.setTimeout(() => {
      const container = gridContainerRef.current;
      if (container) {
        const prefersReduced =
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        container.scrollIntoView({
          behavior: prefersReduced ? 'auto' : 'smooth',
          block: 'start',
        });
      }
      if (targetQ) {
        rowRefs.current.get(targetQ.n)?.focus({ preventScroll: true });
      }
    }, 120);

    return () => window.clearTimeout(timer);
  }, [autoFocusOnMount]);

  const focusQuestion = React.useCallback((n: number) => {
    setFocusedNumber(n);
    const el = rowRefs.current.get(n);
    if (el) {
      el.focus({ preventScroll: false });
    }
  }, []);

  const advanceFrom = React.useCallback(
    (currentN: number) => {
      const vis = visibleRef.current;
      const idx = vis.findIndex((q) => q.n === currentN);
      const next = vis[idx + 1] ?? sortedRef.current.find((q) => q.n > currentN);
      if (next) {
        focusQuestion(next.n);
      }
    },
    [focusQuestion],
  );

  const handleSelectAnswer = React.useCallback(
    (n: number, status: 'ANSWERED' | 'BLANK', value: AnswerValue) => {
      onChangeAnswer(n, status, value);
      advanceFrom(n);
    },
    [onChangeAnswer, advanceFrom],
  );

  const handleKeyDownRow = React.useCallback(
    (
      e: React.KeyboardEvent<HTMLDivElement>,
      n: number,
      questionType?: string,
      allowedLetters?: readonly string[],
    ) => {
      const key = e.key.toLowerCase();
      if (isSingleChoiceType(questionType)) {
        const upper = key.toUpperCase();
        const allowed = allowedLetters && allowedLetters.length > 0 ? allowedLetters : LETTERS_5;
        if (allowed.includes(upper)) {
          e.preventDefault();
          onChangeAnswer(n, 'ANSWERED', upper as 'A' | 'B' | 'C' | 'D' | 'E');
          advanceFrom(n);
          return;
        }
        if (key === ' ' || key === '-') {
          e.preventDefault();
          onChangeAnswer(n, 'BLANK', null);
          advanceFrom(n);
          return;
        }
      } else {
        if (key === 'c') {
          e.preventDefault();
          onChangeAnswer(n, 'ANSWERED', 'TRUE');
          advanceFrom(n);
          return;
        }
        if (key === 'e') {
          e.preventDefault();
          onChangeAnswer(n, 'ANSWERED', 'FALSE');
          advanceFrom(n);
          return;
        }
        if (key === ' ' || key === 'b' || key === '-') {
          e.preventDefault();
          onChangeAnswer(n, 'BLANK', null);
          advanceFrom(n);
          return;
        }
      }

      const vis = visibleRef.current;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const idx = vis.findIndex((item) => item.n === n);
        if (vis[idx + 1]) focusQuestion(vis[idx + 1]!.n);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const idx = vis.findIndex((item) => item.n === n);
        if (vis[idx - 1]) focusQuestion(vis[idx - 1]!.n);
      }
    },
    [onChangeAnswer, advanceFrom, focusQuestion],
  );

  const columns = React.useMemo(() => {
    const columnCount = hasMultipleChoice ? 2 : 4;
    const colSize = Math.max(1, Math.ceil(visible.length / columnCount));
    const cols: QuickGridQuestion[][] = [];
    for (let i = 0; i < visible.length; i += colSize) {
      cols.push(visible.slice(i, i + colSize));
    }
    return cols;
  }, [hasMultipleChoice, visible]);

  return (
    <div ref={gridContainerRef} className="scroll-mt-24 space-y-3">
      {/* Barra visual de progresso do cartao-resposta */}
      <div className="space-y-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-medium text-[var(--text-primary)] tabular-nums">
            {filledCount} de {sorted.length} marcadas
            {unfilledCount > 0 ? (
              <span className="ml-1.5 font-normal text-[var(--text-secondary)]">
                · {unfilledCount} {unfilledCount === 1 ? 'restante' : 'restantes'}
              </span>
            ) : (
              <span className="ml-1.5 font-semibold text-[var(--status-correct-fg)]">
                · Cartão completo!
              </span>
            )}
          </span>
          <div className="flex items-center gap-2">
            {autoSaveLabel ? (
              <span className="text-[11px] text-[var(--text-secondary)]">{autoSaveLabel}</span>
            ) : null}
            <span className="font-semibold text-[var(--text-primary)] tabular-nums">
              {filledPct}%
            </span>
          </div>
        </div>
        <div
          role="progressbar"
          aria-label="Progresso do cartão-resposta"
          aria-valuemin={0}
          aria-valuemax={sorted.length}
          aria-valuenow={filledCount}
          className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/10"
        >
          <div
            className={`h-full rounded-full transition-all duration-200 ${
              unfilledCount === 0 ? 'bg-[var(--status-correct-fg)]' : 'bg-[var(--brand-primary)]'
            }`}
            style={{ width: `${filledPct}%` }}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
          <span className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-2 py-1">
            {hasMultipleChoice ? (
              <>
                Atalhos: <kbd className="font-semibold text-[var(--text-primary)]">A–E</kbd>{' '}
                Alternativa ·{' '}
                <kbd className="font-semibold text-[var(--text-primary)]">Espaço/-</kbd> Branco
                (auto-avanço)
              </>
            ) : (
              <>
                Atalhos: <kbd className="font-semibold text-[var(--text-primary)]">C</kbd> Certo ·{' '}
                <kbd className="font-semibold text-[var(--text-primary)]">E</kbd> Errado ·{' '}
                <kbd className="font-semibold text-[var(--text-primary)]">Espaço/B/-</kbd> Branco
                (auto-avanço)
              </>
            )}
          </span>
          {onUndo ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={!canUndo}
              onClick={onUndo}
              title="Desfazer última marcação (Ctrl+Z)"
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
              Desfazer
            </Button>
          ) : null}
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
        <div
          className={`grid grid-cols-1 gap-3 ${
            hasMultipleChoice ? 'lg:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-4'
          }`}
        >
          {columns.map((col, colIdx) => (
            <div
              key={colIdx}
              className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            >
              {col.map((q) => (
                <QuickGridRow
                  key={q.n}
                  n={q.n}
                  questionType={q.questionType}
                  alternativesCount={q.alternativesCount}
                  alternativeKeys={q.alternativeKeys}
                  status={q.status}
                  value={q.value}
                  isFocused={focusedNumber === q.n}
                  onSelectAnswer={handleSelectAnswer}
                  onFocusRow={setFocusedNumber}
                  onKeyDownRow={handleKeyDownRow}
                  registerRowRef={registerRowRef}
                />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
