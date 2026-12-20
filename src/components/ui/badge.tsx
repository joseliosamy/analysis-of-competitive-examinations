import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 py-1 text-xs font-medium',
  {
    variants: {
      variant: {
        neutral: 'bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]',
        info: 'bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]',
        correct: 'bg-[var(--status-correct-bg)] text-[var(--status-correct-fg)]',
        incorrect: 'bg-[var(--status-incorrect-bg)] text-[var(--status-incorrect-fg)]',
        blank: 'bg-[var(--status-blank-bg)] text-[var(--status-blank-fg)]',
        void: 'bg-[var(--status-void-bg)] text-[var(--status-void-fg)]',
        pending: 'bg-[var(--status-pending-bg)] text-[var(--status-pending-fg)]',
      },
    },
    defaultVariants: {
      variant: 'neutral',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
