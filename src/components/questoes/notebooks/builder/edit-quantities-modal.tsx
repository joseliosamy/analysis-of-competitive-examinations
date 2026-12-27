'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { NotebookOrderBy, SubjectBreakdownClientItem } from './builder-state';

interface EditQuantitiesModalProps {
  open: boolean;
  totalFound: number;
  limit: number | undefined;
  orderBy: NotebookOrderBy;
  subjectBreakdown: SubjectBreakdownClientItem[];
  onClose: () => void;
  onApply: (values: { limit: number | undefined; orderBy: NotebookOrderBy }) => void;
}

const LIMIT_PRESETS = [20, 30, 50, 100] as const;

export function EditQuantitiesModal({
  open,
  totalFound,
  limit,
  orderBy,
  subjectBreakdown,
  onClose,
  onApply,
}: EditQuantitiesModalProps) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Editar quantidades e ordenação"
      description="Defina o máximo de questões do caderno e como elas serão ordenadas."
    >
      {open ? (
        <EditQuantitiesInner
          key={`${limit ?? 'all'}:${orderBy}`}
          totalFound={totalFound}
          limit={limit}
          orderBy={orderBy}
          subjectBreakdown={subjectBreakdown}
          onClose={onClose}
          onApply={onApply}
        />
      ) : null}
    </Dialog>
  );
}

function EditQuantitiesInner({
  totalFound,
  limit,
  orderBy,
  subjectBreakdown,
  onClose,
  onApply,
}: Omit<EditQuantitiesModalProps, 'open'>) {
  const [localLimit, setLocalLimit] = React.useState<string>(limit ? String(limit) : '');
  const [localOrderBy, setLocalOrderBy] = React.useState<NotebookOrderBy>(orderBy);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const num = Number(localLimit);
    const parsedLimit =
      localLimit.trim() && Number.isFinite(num) && num >= 1 ? Math.min(5000, Math.floor(num)) : undefined;
    onApply({ limit: parsedLimit, orderBy: localOrderBy });
    onClose();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="space-y-2">
        <label
          htmlFor="builder-limit-input"
          className="block text-xs font-semibold text-[var(--text-primary)]"
        >
          Quantidade máxima de questões (disponíveis: {totalFound})
        </label>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setLocalLimit('')}
            className={cn(
              'rounded-[var(--radius-sm)] border px-2.5 py-1 text-xs font-medium',
              localLimit === ''
                ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]',
            )}
          >
            Todas ({totalFound})
          </button>
          {LIMIT_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setLocalLimit(String(preset))}
              className={cn(
                'rounded-[var(--radius-sm)] border px-2.5 py-1 text-xs font-medium tabular-nums',
                localLimit === String(preset)
                  ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]',
              )}
            >
              {preset}
            </button>
          ))}
        </div>
        <Input
          id="builder-limit-input"
          type="number"
          min={1}
          max={5000}
          value={localLimit}
          onChange={(e) => setLocalLimit(e.target.value)}
          placeholder="Deixe vazio para incluir todas as questões encontradas"
        />
      </div>

      <div className="space-y-2">
        <label
          htmlFor="builder-orderby-select"
          className="block text-xs font-semibold text-[var(--text-primary)]"
        >
          Ordem das questões
        </label>
        <select
          id="builder-orderby-select"
          value={localOrderBy}
          onChange={(e) => setLocalOrderBy(e.target.value as NotebookOrderBy)}
          className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)]"
        >
          <option value="RECENT">Mais recentes</option>
          <option value="OLDEST">Mais antigas</option>
          <option value="RANDOM">Aleatória</option>
          <option value="SUBJECT">Por matéria</option>
        </select>
      </div>

      {subjectBreakdown.length > 0 ? (
        <div className="space-y-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
          <p className="text-xs font-semibold text-[var(--text-primary)]">
            Distribuição por matéria (prévia)
          </p>
          <ul className="scroll-stable max-h-40 space-y-1.5 overflow-y-auto pr-1 text-xs">
            {subjectBreakdown.map((item) => {
              const pct = totalFound > 0 ? Math.round((item.count / totalFound) * 100) : 0;
              return (
                <li key={item.subjectName} className="space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[var(--text-primary)]">{item.subjectName}</span>
                    <span className="shrink-0 font-medium text-[var(--text-secondary)] tabular-nums">
                      {item.count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/10">
                    <div
                      className="h-full rounded-full bg-[var(--brand-primary)]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancelar
        </Button>
        <Button type="submit">Aplicar configurações</Button>
      </div>
    </form>
  );
}
