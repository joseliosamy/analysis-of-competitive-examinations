'use client';

import * as React from 'react';
import Link from 'next/link';
import { BarChart3, Folder, Loader2, Pencil, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  getFolderColorClass,
  type FolderItemClientDto,
  type FolderPerformanceClientDto,
  type ViewMode,
} from './types';

interface StudyFolderCardProps {
  folder: FolderItemClientDto;
  viewMode: ViewMode;
  performance: FolderPerformanceClientDto | null;
  loadingPerformance: boolean;
  onLoadPerformance: (folderId: string) => void;
  onRename: (folder: FolderItemClientDto) => void;
  onDelete: (folder: FolderItemClientDto) => void;
}

export const StudyFolderCard = React.memo(function StudyFolderCard({
  folder,
  viewMode,
  performance,
  loadingPerformance,
  onLoadPerformance,
  onRename,
  onDelete,
}: StudyFolderCardProps) {
  const href = `/questoes/pastas/${folder.id}`;
  const colorClass = getFolderColorClass(folder.icon);
  const notebooksLabel =
    folder.notebooksCount === 1 ? '1 caderno' : `${folder.notebooksCount} cadernos`;

  const correctPct =
    performance && performance.solvedCount > 0 && performance.accuracyPct !== null
      ? Math.round(performance.accuracyPct)
      : null;
  const incorrectPct = correctPct !== null ? Math.max(0, 100 - correctPct) : 0;

  if (viewMode === 'list') {
    return (
      <article className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5 transition-colors hover:border-[var(--border-strong)] sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <Link
            href={href}
            prefetch={true}
            className={cn(
              'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)]',
              colorClass,
            )}
            aria-label={`Abrir pasta ${folder.name}`}
          >
            <Folder className="h-5 w-5" aria-hidden="true" />
          </Link>
          <div className="min-w-0 flex-1">
            <Link
              href={href}
              prefetch={true}
              title={folder.name}
              className="block truncate text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--brand-primary)]"
            >
              {folder.name}
            </Link>
            <p className="text-xs text-[var(--text-secondary)] tabular-nums">
              {notebooksLabel}
              {folder.totalQuestions > 0 ? ` · ${folder.totalQuestions} questões` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 sm:justify-end">
          <div className="min-w-[165px]">
            {loadingPerformance ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Carregando...
              </span>
            ) : performance ? (
              <div className="space-y-1">
                <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                  {performance.solvedCount} resolvidas •{' '}
                  <strong className="text-[var(--text-primary)]">
                    {correctPct !== null ? `${correctPct}% de acerto` : '—'}
                  </strong>
                </p>
                <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/10">
                  {correctPct !== null ? (
                    <>
                      <div
                        className="h-full bg-[var(--status-correct-fg)]"
                        style={{ width: `${correctPct}%` }}
                      />
                      <div
                        className="h-full bg-[var(--status-incorrect-fg)]"
                        style={{ width: `${incorrectPct}%` }}
                      />
                    </>
                  ) : null}
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onLoadPerformance(folder.id)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--brand-primary)] hover:underline"
              >
                <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                Carregar desempenho
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 border-l border-[var(--border-subtle)] pl-2">
            <button
              type="button"
              onClick={() => onRename(folder)}
              className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-sm)] px-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
              aria-label={`Renomear pasta ${folder.name}`}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden md:inline">Renomear</span>
            </button>
            <button
              type="button"
              onClick={() => onDelete(folder)}
              className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-sm)] px-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--status-incorrect-bg)] hover:text-[var(--status-incorrect-fg)]"
              aria-label={`Excluir pasta ${folder.name}`}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden md:inline">Excluir</span>
            </button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className="group flex flex-col justify-between rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 transition-all hover:border-[var(--border-strong)] hover:shadow-sm">
      <div className="space-y-3">
        <Link href={href} prefetch={true} className="flex items-start gap-3">
          <span
            className={cn(
              'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] transition-transform group-hover:scale-[1.03]',
              colorClass,
            )}
          >
            <Folder className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h3
              title={folder.name}
              className="truncate text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--brand-primary)]"
            >
              {folder.name}
            </h3>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)] tabular-nums">
              {notebooksLabel}
              {folder.totalQuestions > 0 ? ` · ${folder.totalQuestions} questões` : ''}
            </p>
          </div>
        </Link>

        {/* Bloco sob demanda: Carregar desempenho */}
        <div className="min-h-[34px] rounded-[var(--radius-sm)] bg-[var(--bg-surface-subtle)] px-3 py-2">
          {loadingPerformance ? (
            <div className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--brand-primary)]" aria-hidden="true" />
              Carregando desempenho...
            </div>
          ) : performance ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                <span className="text-[var(--text-secondary)]">
                  {performance.solvedCount} resolvidas
                </span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {correctPct !== null ? `${correctPct}% de acerto` : '—'}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label={`Taxa de acerto da pasta ${folder.name}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={correctPct ?? 0}
                className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/10"
              >
                {correctPct !== null ? (
                  <>
                    <div
                      className="h-full bg-[var(--status-correct-fg)] transition-all"
                      style={{ width: `${correctPct}%` }}
                    />
                    <div
                      className="h-full bg-[var(--status-incorrect-fg)] transition-all"
                      style={{ width: `${incorrectPct}%` }}
                    />
                  </>
                ) : null}
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onLoadPerformance(folder.id)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--brand-primary)] hover:underline"
            >
              <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
              Carregar desempenho
            </button>
          )}
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-[var(--border-subtle)] pt-3 text-xs">
        <button
          type="button"
          onClick={() => onRename(folder)}
          className="inline-flex items-center gap-1 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          Renomear
        </button>
        <button
          type="button"
          onClick={() => onDelete(folder)}
          className="inline-flex items-center gap-1 font-medium text-[var(--text-secondary)] hover:text-[var(--status-incorrect-fg)]"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          Excluir
        </button>
      </div>
    </article>
  );
});
