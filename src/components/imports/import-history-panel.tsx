'use client';

import * as React from 'react';
import { Clock, Eye, FileJson, Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import type { ImportBatchDetailDto, ImportHistoryItem } from '@/modules/imports/service';

interface ImportHistoryPanelProps {
  history: ImportHistoryItem[];
  onRefresh: () => Promise<void>;
}

const STATUS_LABELS: Record<
  string,
  { label: string; variant: 'correct' | 'incorrect' | 'pending' | 'neutral' | 'info' }
> = {
  COMMITTED: { label: 'Confirmada', variant: 'correct' },
  PREVIEWED: { label: 'Aguardando revisão', variant: 'info' },
  COMMITTING: { label: 'Gravando', variant: 'pending' },
  CANCELLED: { label: 'Cancelada', variant: 'neutral' },
  FAILED: { label: 'Falhou', variant: 'incorrect' },
};

export function ImportHistoryPanel({ history, onRefresh }: ImportHistoryPanelProps) {
  const [selectedDetail, setSelectedDetail] = React.useState<ImportBatchDetailDto | null>(null);
  const [loadingId, setLoadingId] = React.useState<string | null>(null);
  const [detailError, setDetailError] = React.useState<string | null>(null);

  async function openDetail(batchId: string) {
    setLoadingId(batchId);
    setDetailError(null);
    try {
      const res = await fetch(`/api/imports/${batchId}`, { cache: 'no-store' });
      const payload = (await res.json()) as {
        ok: boolean;
        data?: { detail: ImportBatchDetailDto };
        error?: { message: string };
      };
      if (!res.ok || !payload.ok || !payload.data) {
        setDetailError(payload.error?.message ?? 'Não foi possível carregar o relatório.');
        return;
      }
      setSelectedDetail(payload.data.detail);
    } catch {
      setDetailError('Erro de conexão ao consultar o relatório da importação.');
    } finally {
      setLoadingId(null);
    }
  }

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between border-b border-[var(--border-subtle)] pb-3">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
          <CardTitle>Histórico de Importações ({history.length})</CardTitle>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onRefresh}>
          Atualizar
        </Button>
      </CardHeader>

      <CardContent className="pt-4">
        {detailError ? (
          <p className="mb-3 text-xs text-[var(--status-incorrect-fg)]" role="alert">
            {detailError}
          </p>
        ) : null}

        {history.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)] px-4 py-10 text-center">
            <FileJson className="h-8 w-8 text-[var(--text-muted)]" aria-hidden="true" />
            <p className="mt-3 text-sm font-medium text-[var(--text-primary)]">
              Nenhuma importação registrada ainda
            </p>
            <p className="mt-1 max-w-sm text-xs text-[var(--text-secondary)]">
              Todas as pré-visualizações, confirmações e cancelamentos ficam registrados aqui para
              rastreabilidade.
            </p>
          </div>
        ) : (
          <ul className="m-0 divide-y divide-[var(--border-subtle)] p-0">
            {history.map((item) => {
              const statusMeta = STATUS_LABELS[item.status] ?? {
                label: item.status,
                variant: 'neutral' as const,
              };
              return (
                <li
                  key={item.id}
                  className="flex list-none flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                        {item.examName ?? item.fileName ?? 'Importação sem título'}
                      </span>
                      <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                      <Badge variant="neutral">v{item.schemaVersion}</Badge>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                      {item.questionCount} questão(ões) · {item.warningCount} aviso(s) ·{' '}
                      {item.errorCount} erro(s) ·{' '}
                      {item.inputMethod === 'FILE_UPLOAD'
                        ? `Arquivo (${item.fileName ?? '.json'})`
                        : 'Colagem direta'}{' '}
                      · {new Date(item.createdAt).toLocaleString('pt-BR')}
                    </p>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0 self-start sm:self-center"
                    onClick={() => openDetail(item.id)}
                    disabled={loadingId === item.id}
                  >
                    {loadingId === item.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    Ver relatório
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>

      <Dialog
        open={Boolean(selectedDetail)}
        onClose={() => setSelectedDetail(null)}
        title={`Relatório da Importação`}
        description={selectedDetail?.examName ?? selectedDetail?.fileName ?? undefined}
      >
        {selectedDetail ? (
          <div className="space-y-4 text-xs">
            <dl className="grid grid-cols-2 gap-3 rounded-[var(--radius-sm)] bg-[var(--bg-surface-subtle)] p-3">
              <div>
                <dt className="text-[var(--text-secondary)]">Status</dt>
                <dd className="mt-0.5 font-semibold text-[var(--text-primary)]">
                  {STATUS_LABELS[selectedDetail.status]?.label ?? selectedDetail.status}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-secondary)]">Questões</dt>
                <dd className="mt-0.5 font-semibold text-[var(--text-primary)] tabular-nums">
                  {selectedDetail.questionCount}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[var(--text-secondary)]">Hash SHA-256</dt>
                <dd className="font-mono-code mt-0.5 text-[11px] break-all text-[var(--text-primary)]">
                  {selectedDetail.sourceHash}
                </dd>
              </div>
              {selectedDetail.examId ? (
                <div className="col-span-2">
                  <dt className="text-[var(--text-secondary)]">ID da Prova Persistida</dt>
                  <dd className="font-mono-code mt-0.5 text-[11px] break-all text-[var(--text-primary)]">
                    {selectedDetail.examId}
                  </dd>
                </div>
              ) : null}
            </dl>

            <div className="scroll-stable max-h-60 space-y-1.5 overflow-y-auto">
              <p className="font-semibold text-[var(--text-primary)]">
                Itens ({selectedDetail.items.length})
              </p>
              {selectedDetail.items.map((it) => (
                <div
                  key={it.id}
                  className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-2.5 py-1.5"
                >
                  <span className="tabular-nums">
                    #{it.questionNumber} · {it.rawSubjectName ?? 'Sem matéria'}
                  </span>
                  <Badge variant="neutral">{it.resolutionAction}</Badge>
                </div>
              ))}
            </div>

            <div className="flex justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSelectedDetail(null)}
              >
                Fechar
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </Card>
  );
}
