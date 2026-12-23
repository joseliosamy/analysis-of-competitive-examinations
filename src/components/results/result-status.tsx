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

export function SegmentedStatusBar({
  counts,
  className,
}: {
  counts: StatusCounts;
  className?: string;
}) {
  const rawSegments: Array<{ key: QuestionOutcome; count: number }> = [
    { key: 'CORRECT', count: counts.correctCount },
    { key: 'INCORRECT', count: counts.incorrectCount },
    { key: 'BLANK', count: counts.blankCount },
    { key: 'VOID', count: counts.voidCount },
    { key: 'PENDING', count: counts.pendingCount },
  ];
  const segments = rawSegments.filter((seg) => seg.count > 0);

  const total = segments.reduce((acc, seg) => acc + seg.count, 0);
  const summaryLabel = segments.map((seg) => formatStatusCountLabel(seg.key, seg.count)).join(', ');

  return (
    <div
      role="img"
      aria-label={total > 0 ? `Distribuição: ${summaryLabel}` : 'Sem questões'}
      title={summaryLabel || 'Sem questões'}
      className={cn(
        'flex h-2 w-24 shrink-0 overflow-hidden rounded-full bg-[var(--bg-surface-subtle)]',
        className,
      )}
    >
      {total > 0
        ? segments.map((seg) => {
            const pct = (seg.count / total) * 100;
            const meta = RESULT_STATUS_META[seg.key];
            return (
              <div
                key={seg.key}
                style={{
                  width: `${pct}%`,
                  ...meta.barStyle,
                }}
                className="h-full first:rounded-l-full last:rounded-r-full"
              />
            );
          })
        : null}
    </div>
  );
}
