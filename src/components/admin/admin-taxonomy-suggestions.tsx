'use client';

import * as React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  GitMerge,
  Loader2,
  Tags,
  XCircle,
} from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import type {
  AdminSuggestionItemDto,
  AdminSuggestionsListResultDto,
  SuggestionStatus,
} from '@/modules/taxonomy/admin-suggestions.service';

const STATUS_TABS: Array<{ key: SuggestionStatus; label: string }> = [
  { key: 'PENDING', label: 'Pendentes' },
  { key: 'APPROVED', label: 'Aprovadas' },
  { key: 'MERGED', label: 'Mescladas' },
  { key: 'REJECTED', label: 'Rejeitadas' },
];

interface AdminTaxonomySuggestionsProps {
  initialData: AdminSuggestionsListResultDto;
  onPendingCountChange?: (count: number) => void;
}

export function AdminTaxonomySuggestions({
  initialData,
  onPendingCountChange,
}: AdminTaxonomySuggestionsProps) {
  const [statusFilter, setStatusFilter] = React.useState<SuggestionStatus>('PENDING');
  const [data, setData] = React.useState<AdminSuggestionsListResultDto>(initialData);
  const [isLoading, setIsLoading] = React.useState(false);
  const [actingId, setActingId] = React.useState<string | null>(null);
  const [mergeTargetById, setMergeTargetById] = React.useState<Record<string, string>>({});
  const [mergeOpenId, setMergeOpenId] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadList = React.useCallback(
    async (status: SuggestionStatus, page = 1) => {
      setIsLoading(true);
      setFeedback(null);
      try {
        const res = await fetch(
          `/api/admin/taxonomy-suggestions?status=${status}&page=${page}&pageSize=20`,
          { cache: 'no-store' },
        );
        const json = (await res.json()) as {
          ok: boolean;
          data?: AdminSuggestionsListResultDto;
          error?: { message: string };
        };
        if (!res.ok || !json.ok || !json.data) {
          setFeedback({
            type: 'error',
            message: json.error?.message ?? 'Erro ao carregar sugestões.',
          });
          return;
        }
        setData(json.data);
        onPendingCountChange?.(json.data.pendingCount);
      } catch {
        setFeedback({ type: 'error', message: 'Erro de comunicação ao carregar sugestões.' });
      } finally {
        setIsLoading(false);
      }
    },
    [onPendingCountChange],
  );

  async function handleAction(
    item: AdminSuggestionItemDto,
    action: 'approve' | 'merge' | 'reject',
  ) {
    setActingId(item.id);
    setFeedback(null);
    try {
      let body: Record<string, unknown> | undefined;
      if (action === 'merge') {
        const targetCanonicalNodeId = mergeTargetById[item.id];
        if (!targetCanonicalNodeId) {
          setFeedback({ type: 'error', message: 'Selecione um nó canônico para mesclar.' });
          setActingId(null);
          return;
        }
        body = { targetCanonicalNodeId };
      }

      const res = await fetch(`/api/admin/taxonomy-suggestions/${item.id}/${action}`, {
        method: 'POST',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = (await res.json()) as { ok: boolean; error?: { message: string } };
      if (!res.ok || !json.ok) {
        setFeedback({
          type: 'error',
          message: json.error?.message ?? 'Não foi possível concluir a ação.',
        });
        return;
      }

      setMergeOpenId(null);
      setFeedback({
        type: 'success',
        message:
          action === 'approve'
            ? 'Sugestão aprovada e promovida ao catálogo canônico.'
            : action === 'merge'
              ? 'Sugestão mesclada ao nó canônico selecionado.'
              : 'Sugestão rejeitada com sucesso.',
      });
      await loadList(statusFilter, data.page);
    } catch {
      setFeedback({ type: 'error', message: 'Erro de comunicação ao executar ação.' });
    } finally {
      setActingId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setStatusFilter(tab.key);
                  void loadList(tab.key, 1);
                }}
                className={`inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] border px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
                {tab.key === 'PENDING' ? (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-[var(--bg-surface-subtle)] text-[var(--text-primary)]'
                    }`}
                  >
                    {data.pendingCount}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {feedback ? (
        <Alert
          variant={feedback.type === 'success' ? 'success' : 'error'}
          className="flex items-start gap-2"
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.message}</span>
        </Alert>
      ) : null}

      {isLoading ? (
        <Card>
          <CardContent className="flex items-center justify-center py-10 text-sm text-[var(--text-secondary)]">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
            Carregando sugestões...
          </CardContent>
        </Card>
      ) : data.items.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-[var(--text-secondary)]">
            <Tags className="mx-auto mb-2 h-7 w-7 opacity-40" aria-hidden="true" />
            Nenhuma sugestão encontrada para o filtro selecionado.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {data.items.map((item) => {
            const busy = actingId === item.id;
            const mergeOpen = mergeOpenId === item.id;
            return (
              <Card key={item.id}>
                <CardContent className="space-y-3 pt-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[var(--text-primary)]">
                          {item.suggestedSubject}
                          {item.suggestedPath.length > 0
                            ? ` › ${item.suggestedPath.join(' › ')}`
                            : ''}
                        </span>
                        <Badge
                          variant={
                            item.confidence === 'HIGH'
                              ? 'correct'
                              : item.confidence === 'LOW'
                                ? 'incorrect'
                                : 'pending'
                          }
                        >
                          Confiança: {item.confidence}
                        </Badge>
                        <Badge variant="neutral">Q#{item.questionNumber}</Badge>
                      </div>
                      {item.sampleStatement ? (
                        <p className="text-xs text-[var(--text-secondary)]">
                          {item.sampleStatement}
                        </p>
                      ) : null}
                      {item.rejectionReason ? (
                        <p className="text-xs text-[var(--status-incorrect-fg)]">
                          Motivo: {item.rejectionReason}
                        </p>
                      ) : null}
                    </div>

                    {item.status === 'PENDING' ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          disabled={busy}
                          onClick={() => handleAction(item, 'approve')}
                        >
                          {busy ? (
                            <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <CheckCircle2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          Aprovar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => setMergeOpenId(mergeOpen ? null : item.id)}
                        >
                          <GitMerge className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                          Mesclar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => handleAction(item, 'reject')}
                        >
                          <XCircle className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                          Rejeitar
                        </Button>
                      </div>
                    ) : (
                      <Badge
                        variant={
                          item.status === 'APPROVED'
                            ? 'correct'
                            : item.status === 'MERGED'
                              ? 'info'
                              : 'neutral'
                        }
                      >
                        {item.status}
                      </Badge>
                    )}
                  </div>

                  {mergeOpen && item.status === 'PENDING' ? (
                    <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
                      <select
                        aria-label={`Selecionar nó canônico para mesclar sugestão ${item.id}`}
                        value={mergeTargetById[item.id] ?? ''}
                        onChange={(e) =>
                          setMergeTargetById((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        className="h-9 min-w-0 flex-1 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)]"
                      >
                        <option value="">Escolha um nó canônico existente...</option>
                        {data.canonicalCatalog.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.subjectName} › {c.topicPath.join(' › ')}
                          </option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy || !mergeTargetById[item.id]}
                        onClick={() => handleAction(item, 'merge')}
                      >
                        Confirmar mescla
                      </Button>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
