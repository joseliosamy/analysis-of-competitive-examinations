'use client';

import * as React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ListX,
  Loader2,
  Star,
  Target,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { formatAccuracyPct, type NotebookSummaryDto } from './player-types';

interface NotebookSummaryModalProps {
  open: boolean;
  notebookId: string;
  notebookName: string;
  onClose: () => void;
  onOpenWrongModal: () => void;
}

function NotebookSummaryContent({
  notebookId,
  onClose,
  onOpenWrongModal,
}: {
  notebookId: string;
  onClose: () => void;
  onOpenWrongModal: () => void;
}) {
  const [summary, setSummary] = React.useState<NotebookSummaryDto | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function load() {
      try {
        const res = await fetch(`/api/study-notebooks/${notebookId}/summary`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          data?: { summary?: NotebookSummaryDto };
          error?: { message?: string };
        } | null;

        if (!active) return;

        if (!res.ok || !json?.ok || !json.data?.summary) {
          setError(json?.error?.message ?? 'Não foi possível carregar o resumo do caderno.');
          return;
        }
        setSummary(json.data.summary);
      } catch (err) {
        if (!active || (err instanceof Error && err.name === 'AbortError')) return;
        setError('Falha de conexão ao carregar o resumo.');
      }
    }

    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [notebookId]);

  if (error) {
    return (
      <div className="space-y-4">
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--status-incorrect-border)] bg-[var(--status-incorrect-bg)] p-3.5 text-sm text-[var(--status-incorrect-fg)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose}>
            Fechar
          </Button>
        </div>
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-10 text-sm text-[var(--text-secondary)]">
        <Loader2 className="h-5 w-5 animate-spin text-[var(--brand-primary)]" aria-hidden="true" />
        <span>Calculando resumo do caderno...</span>
      </div>
    );
  }

  const progressPct =
    summary.totalQuestions > 0
      ? Math.round(((summary.solvedCount + summary.voidCount) / summary.totalQuestions) * 100)
      : 0;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
          <p className="text-[11px] font-medium text-[var(--text-secondary)]">Resolvidas</p>
          <p className="mt-1 text-lg font-bold text-[var(--text-primary)] tabular-nums">
            {summary.solvedCount}
            <span className="text-xs font-normal text-[var(--text-muted)]">
              /{summary.totalQuestions}
            </span>
          </p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-[var(--status-correct-border)] bg-[var(--status-correct-bg)] p-3">
          <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--status-correct-fg)]">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            Acertos
          </p>
          <p className="mt-1 text-lg font-bold text-[var(--status-correct-fg)] tabular-nums">
            {summary.correctCount}
          </p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-[var(--status-incorrect-border)] bg-[var(--status-incorrect-bg)] p-3">
          <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--status-incorrect-fg)]">
            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
            Erros
          </p>
          <p className="mt-1 text-lg font-bold text-[var(--status-incorrect-fg)] tabular-nums">
            {summary.incorrectCount}
          </p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
          <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)]">
            <Target className="h-3.5 w-3.5" aria-hidden="true" />
            Aproveitamento
          </p>
          <p className="mt-1 text-lg font-bold text-[var(--text-primary)] tabular-nums">
            {formatAccuracyPct(summary.accuracyPct)}
          </p>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
          <span>Progresso do caderno</span>
          <span className="font-semibold text-[var(--text-primary)] tabular-nums">
            {progressPct}%
          </span>
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-[var(--bg-surface-subtle)]">
          <div
            className="h-full rounded-full bg-[var(--brand-primary)] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--text-muted)]">
          <span className="tabular-nums">Não resolvidas: {summary.unsolvedCount}</span>
          <span className="tabular-nums">Anuladas: {summary.voidCount}</span>
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Star className="h-3 w-3 text-amber-500" aria-hidden="true" />
            Favoritas: {summary.favoritesCount}
          </span>
        </div>
      </div>

      {summary.subjects.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
            Desempenho por matéria
          </h3>
          <div className="scroll-stable max-h-56 overflow-y-auto rounded-[var(--radius-md)] border border-[var(--border-subtle)]">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]">
                <tr>
                  <th className="px-3 py-2 font-medium">Matéria</th>
                  <th className="px-2 py-2 text-right font-medium">Res.</th>
                  <th className="px-2 py-2 text-right font-medium">Acertos</th>
                  <th className="px-2 py-2 text-right font-medium">Erros</th>
                  <th className="px-3 py-2 text-right font-medium">%</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {summary.subjects.map((sub) => (
                  <tr key={sub.subjectName} className="bg-[var(--bg-surface)]">
                    <td className="max-w-[200px] truncate px-3 py-2 font-medium text-[var(--text-primary)]">
                      {sub.subjectName}
                    </td>
                    <td className="px-2 py-2 text-right text-[var(--text-secondary)] tabular-nums">
                      {sub.solved}/{sub.total}
                    </td>
                    <td className="px-2 py-2 text-right font-medium text-[var(--status-correct-fg)] tabular-nums">
                      {sub.correct}
                    </td>
                    <td className="px-2 py-2 text-right font-medium text-[var(--status-incorrect-fg)] tabular-nums">
                      {sub.incorrect}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold text-[var(--text-primary)] tabular-nums">
                      {formatAccuracyPct(sub.accuracyPct)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col-reverse gap-2 border-t border-[var(--border-subtle)] pt-4 sm:flex-row sm:items-center sm:justify-between">
        <Button variant="secondary" onClick={onClose}>
          Continuar resolvendo
        </Button>
        <Button
          variant="primary"
          disabled={summary.incorrectCount === 0}
          onClick={() => {
            onClose();
            onOpenWrongModal();
          }}
        >
          <ListX className="h-4 w-4" aria-hidden="true" />
          Gerar caderno só com as erradas ({summary.incorrectCount})
        </Button>
      </div>
    </div>
  );
}

export function NotebookSummaryModal({
  open,
  notebookId,
  notebookName,
  onClose,
  onOpenWrongModal,
}: NotebookSummaryModalProps) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Resumo do caderno"
      description={notebookName}
      className="max-w-xl"
    >
      {open ? (
        <NotebookSummaryContent
          key={notebookId}
          notebookId={notebookId}
          onClose={onClose}
          onOpenWrongModal={onOpenWrongModal}
        />
      ) : null}
    </Dialog>
  );
}
