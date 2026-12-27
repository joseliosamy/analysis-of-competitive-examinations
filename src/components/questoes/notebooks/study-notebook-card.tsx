'use client';

import * as React from 'react';
import Link from 'next/link';
import { BookOpen, FolderInput, Pencil, Play, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  extractFilterChips,
  formatShortDatePtBr,
  type NotebookItemClientDto,
  type ViewMode,
} from './types';

interface StudyNotebookCardProps {
  notebook: NotebookItemClientDto;
  viewMode: ViewMode;
  folderNameBadge?: string | null;
  onRename: (notebook: NotebookItemClientDto) => void;
  onMove: (notebook: NotebookItemClientDto) => void;
  onDelete: (notebook: NotebookItemClientDto) => void;
}

export const StudyNotebookCard = React.memo(function StudyNotebookCard({
  notebook,
  viewMode,
  folderNameBadge = null,
  onRename,
  onMove,
  onDelete,
}: StudyNotebookCardProps) {
  const resolveHref = `/questoes/cadernos/${notebook.id}`;
  const pct =
    notebook.totalQuestions > 0
      ? Math.min(100, Math.round((notebook.solvedCount / notebook.totalQuestions) * 100))
      : 0;
  const { chips, extraCount } = React.useMemo(
    () => extractFilterChips(notebook.filtersJson),
    [notebook.filtersJson],
  );

  if (viewMode === 'list') {
    return (
      <article className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5 transition-colors hover:border-[var(--border-strong)] sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <BookOpen className="h-4 w-4 shrink-0 text-[var(--brand-primary)]" aria-hidden="true" />
            <Link
              href={resolveHref}
              prefetch={true}
              title={notebook.name}
              className="truncate text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--brand-primary)]"
            >
              {notebook.name}
            </Link>
            {folderNameBadge ? <Badge variant="neutral">{folderNameBadge}</Badge> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
            <span className="tabular-nums">
              {notebook.solvedCount} / {notebook.totalQuestions} resolvidas ({pct}%)
            </span>
            <span>·</span>
            <span>{formatShortDatePtBr(notebook.createdAt)}</span>
            {chips.map((chip) => (
              <Badge key={chip} variant="info">
                {chip}
              </Badge>
            ))}
            {extraCount > 0 ? <Badge variant="neutral">+{extraCount}</Badge> : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
          <Link href={resolveHref} prefetch={true}>
            <Button type="button" size="sm">
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Resolver
            </Button>
          </Link>
          <button
            type="button"
            onClick={() => onRename(notebook)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
            aria-label={`Renomear caderno ${notebook.name}`}
            title="Renomear"
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onMove(notebook)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
            aria-label={`Mover caderno ${notebook.name}`}
            title="Mover para outra pasta"
          >
            <FolderInput className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(notebook)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:bg-[var(--status-incorrect-bg)] hover:text-[var(--status-incorrect-fg)]"
            aria-label={`Excluir caderno ${notebook.name}`}
            title="Excluir"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </article>
    );
  }

  return (
    <article className="flex flex-col justify-between rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 transition-all hover:border-[var(--border-strong)] hover:shadow-sm">
      <div className="space-y-3">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]">
            <BookOpen className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <Link
              href={resolveHref}
              prefetch={true}
              title={notebook.name}
              className="block truncate text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--brand-primary)]"
            >
              {notebook.name}
            </Link>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Criado em {formatShortDatePtBr(notebook.createdAt)}
            </p>
          </div>
        </div>

        {folderNameBadge ? <Badge variant="neutral">{folderNameBadge}</Badge> : null}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs tabular-nums">
            <span className="text-[var(--text-secondary)]">
              {notebook.solvedCount} / {notebook.totalQuestions} resolvidas
            </span>
            <span className="font-semibold text-[var(--text-primary)]">{pct}%</span>
          </div>
          <div
            role="progressbar"
            aria-label={`Progresso do caderno ${notebook.name}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/10"
          >
            <div
              className="h-full rounded-full bg-[var(--brand-primary)] transition-all"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        {chips.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {chips.map((chip) => (
              <Badge key={chip} variant="info">
                {chip}
              </Badge>
            ))}
            {extraCount > 0 ? <Badge variant="neutral">+{extraCount}</Badge> : null}
          </div>
        ) : null}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
        <Link href={resolveHref} prefetch={true}>
          <Button type="button" size="sm">
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            Resolver
          </Button>
        </Link>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onRename(notebook)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
            aria-label={`Renomear caderno ${notebook.name}`}
            title="Renomear"
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onMove(notebook)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
            aria-label={`Mover caderno ${notebook.name}`}
            title="Mover para outra pasta"
          >
            <FolderInput className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(notebook)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:bg-[var(--status-incorrect-bg)] hover:text-[var(--status-incorrect-fg)]"
            aria-label={`Excluir caderno ${notebook.name}`}
            title="Excluir"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </article>
  );
});
