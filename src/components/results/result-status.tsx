'use client';

import { Ban, CheckCircle2, CircleDashed, HelpCircle, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { QuestionOutcome } from '@/modules/assessment/engine';

export const RESULT_STATUS_ORDER: QuestionOutcome[] = [
  'CORRECT',
  'INCORRECT',
  'BLANK',
  'VOID',
  'PENDING',
];

export interface ResultStatusMeta {
  key: QuestionOutcome;
  label: string;
  singular: string;
  plural: string;
  colorVar: string;
  bgClass: string;
  textClass: string;
  barStyle: { backgroundColor: string };
}

export const RESULT_STATUS_META: Record<QuestionOutcome, ResultStatusMeta> = {
  CORRECT: {
    key: 'CORRECT',
    label: 'Corretas',
    singular: 'correta',
    plural: 'corretas',
    colorVar: 'var(--status-correct-fg)',
    bgClass: 'bg-[var(--status-correct-bg)]',
    textClass: 'text-[var(--status-correct-fg)]',
    barStyle: { backgroundColor: 'var(--status-correct-fg)' },
  },
  INCORRECT: {
    key: 'INCORRECT',
    label: 'Incorretas',
    singular: 'incorreta',
    plural: 'incorretas',
    colorVar: 'var(--status-incorrect-fg)',
    bgClass: 'bg-[var(--status-incorrect-bg)]',
    textClass: 'text-[var(--status-incorrect-fg)]',
    barStyle: { backgroundColor: 'var(--status-incorrect-fg)' },
  },
  BLANK: {
    key: 'BLANK',
    label: 'Em branco',
    singular: 'em branco',
    plural: 'em branco',
    colorVar: 'var(--status-blank-fg)',
    bgClass: 'bg-[var(--status-blank-bg)]',
    textClass: 'text-[var(--status-blank-fg)]',
    barStyle: { backgroundColor: 'var(--status-blank-fg)' },
  },
  VOID: {
    key: 'VOID',
    label: 'Anuladas',
    singular: 'anulada',
    plural: 'anuladas',
    colorVar: 'var(--status-void-fg)',
    bgClass: 'bg-[var(--status-void-bg)]',
    textClass: 'text-[var(--status-void-fg)]',
    barStyle: { backgroundColor: 'var(--status-void-fg)' },
  },
  PENDING: {
    key: 'PENDING',
    label: 'Pendentes',
    singular: 'pendente',
    plural: 'pendentes',
    colorVar: 'var(--status-pending-fg)',
    bgClass: 'bg-[var(--status-pending-bg)]',
    textClass: 'text-[var(--status-pending-fg)]',
    barStyle: { backgroundColor: 'var(--status-pending-fg)' },
  },
};

export function ResultStatusIcon({
  status,
  className = 'h-3.5 w-3.5',
}: {
  status: QuestionOutcome;
  className?: string;
}) {
  switch (status) {
    case 'CORRECT':
      return <CheckCircle2 className={cn('shrink-0', className)} aria-hidden="true" />;
    case 'INCORRECT':
      return <XCircle className={cn('shrink-0', className)} aria-hidden="true" />;
    case 'BLANK':
      return <CircleDashed className={cn('shrink-0', className)} aria-hidden="true" />;
    case 'VOID':
      return <Ban className={cn('shrink-0', className)} aria-hidden="true" />;
    case 'PENDING':
      return <HelpCircle className={cn('shrink-0', className)} aria-hidden="true" />;
  }
}

export function formatStatusCountLabel(status: QuestionOutcome, count: number): string {
  const meta = RESULT_STATUS_META[status];
  return `${count} ${count === 1 ? meta.singular : meta.plural}`;
}

export function formatHitCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'acerto' : 'acertos'}`;
}

export function formatMissCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'erro' : 'erros'}`;
}

export interface StatusCounts {
  correctCount: number;
  incorrectCount: number;
  blankCount: number;
  voidCount: number;
  pendingCount: number;
}

export function StatusCountersRow({
  counts,
  compact = false,
}: {
  counts: StatusCounts;
  compact?: boolean;
}) {
  const items: Array<{ key: QuestionOutcome; count: number }> = [
    { key: 'CORRECT', count: counts.correctCount },
    { key: 'INCORRECT', count: counts.incorrectCount },
    { key: 'BLANK', count: counts.blankCount },
    ...(counts.voidCount > 0 ? [{ key: 'VOID' as const, count: counts.voidCount }] : []),
    ...(counts.pendingCount > 0 ? [{ key: 'PENDING' as const, count: counts.pendingCount }] : []),
  ];

  const iconClass = compact ? 'h-3 w-3' : 'h-3.5 w-3.5';
  const textClass = compact ? 'text-[11px] font-medium' : 'text-xs font-semibold';

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {items.map((item) => {
        const meta = RESULT_STATUS_META[item.key];
        const label = formatStatusCountLabel(item.key, item.count);
        return (
          <span
            key={item.key}
            title={label}
            aria-label={label}
            className={cn(
              'inline-flex items-center gap-1 tabular-nums',
              meta.textClass,
              textClass,
              compact && 'opacity-90',
            )}
          >
            <ResultStatusIcon status={item.key} className={iconClass} />
            <span>{item.count}</span>
          </span>
        );
      })}
    </div>
  );
}

/**
 * Barra horizontal limpa estilo TEC Concursos:
 * exibe apenas a proporcao de acertos (verde) e erros (vermelho).
 * Base de calculo: total de questoes do no (corretas + incorretas + em branco + anuladas + pendentes),
 * deixando em branco/anuladas/pendentes representadas pelo espaco neutro da trilha de fundo.
 * Quando nao ha acertos nem erros, a barra permanece vazia na trilha neutra.
 */
export function SegmentedStatusBar({
  counts,
  className,
}: {
  counts: StatusCounts;
  className?: string;
}) {
  const total =
    counts.correctCount +
    counts.incorrectCount +
    counts.blankCount +
    counts.voidCount +
    counts.pendingCount;

  const hasScored = counts.correctCount > 0 || counts.incorrectCount > 0;
  const correctPct = total > 0 ? (counts.correctCount / total) * 100 : 0;
  const incorrectPct = total > 0 ? (counts.incorrectCount / total) * 100 : 0;

  const summaryParts = [
    formatStatusCountLabel('CORRECT', counts.correctCount),
    formatStatusCountLabel('INCORRECT', counts.incorrectCount),
    ...(counts.blankCount > 0 ? [formatStatusCountLabel('BLANK', counts.blankCount)] : []),
    ...(counts.voidCount > 0 ? [formatStatusCountLabel('VOID', counts.voidCount)] : []),
    ...(counts.pendingCount > 0 ? [formatStatusCountLabel('PENDING', counts.pendingCount)] : []),
  ];
  const summaryLabel = summaryParts.join(', ');

  return (
    <div
      role="img"
      aria-label={total > 0 ? `Desempenho: ${summaryLabel}` : 'Sem questões'}
      title={summaryLabel || 'Sem questões'}
      className={cn(
        'flex h-2 w-28 shrink-0 overflow-hidden rounded-full bg-slate-200/70 dark:bg-white/10',
        className,
      )}
    >
      {hasScored ? (
        <>
          {counts.correctCount > 0 ? (
            <div
              style={{
                width: `${correctPct}%`,
                ...RESULT_STATUS_META.CORRECT.barStyle,
              }}
              className="h-full"
            />
          ) : null}
          {counts.incorrectCount > 0 ? (
            <div
              style={{
                width: `${incorrectPct}%`,
                ...RESULT_STATUS_META.INCORRECT.barStyle,
              }}
              className="h-full"
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
