import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const alertVariants = cva('rounded-[var(--radius-md)] border px-4 py-3 text-sm leading-relaxed', {
  variants: {
    variant: {
      info: 'border-[var(--border-subtle)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]',
      success: 'border-emerald-200 bg-[var(--status-correct-bg)] text-[var(--status-correct-fg)]',
      warning: 'border-amber-200 bg-[var(--status-pending-bg)] text-[var(--status-pending-fg)]',
      error: 'border-rose-200 bg-[var(--status-incorrect-bg)] text-[var(--status-incorrect-fg)]',
    },
  },
  defaultVariants: {
    variant: 'info',
  },
});

export interface AlertProps
  extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof alertVariants> {}

export function Alert({ className, variant, role = 'status', ...props }: AlertProps) {
  return <div role={role} className={cn(alertVariants({ variant }), className)} {...props} />;
}
