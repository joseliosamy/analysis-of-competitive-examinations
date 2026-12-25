'use client';

import * as React from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Clock,
  Globe,
  Loader2,
  RefreshCw,
  Users,
} from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  ACCESS_WINDOW_OPTIONS,
  type AccessWindowKey,
  type AdminAccessSummaryDto,
} from '@/modules/analytics/access-types';
import { cn } from '@/lib/utils';

interface AdminAccessPanelProps {
  initialSummary?: AdminAccessSummaryDto;
}

function formatNumberPt(value: number): string {
  return value.toLocaleString('pt-BR');
}

function formatDecimalPt(value: number): string {
  return value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

export function AdminAccessPanel({ initialSummary }: AdminAccessPanelProps) {
  const [selectedWindow, setSelectedWindow] = React.useState<AccessWindowKey>(
    initialSummary?.window ?? '1d',
  );
  const [summary, setSummary] = React.useState<AdminAccessSummaryDto | null>(
    initialSummary ?? null,
  );
  const [isLoading, setIsLoading] = React.useState(!initialSummary);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);

  const loadWindow = React.useCallback(async (windowKey: AccessWindowKey) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setSelectedWindow(windowKey);
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const res = await fetch(`/api/admin/access?window=${encodeURIComponent(windowKey)}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: AdminAccessSummaryDto;
        error?: { message: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setErrorMessage(json.error?.message ?? 'Não foi possível carregar os acessos.');
        return;
      }
      setSummary(json.data);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setErrorMessage('Erro de comunicação ao consultar a contagem de acessos.');
    } finally {
      if (abortRef.current === controller) {
        setIsLoading(false);
      }
    }
  }, []);

  React.useEffect(() => {
    if (initialSummary) {
      return () => {
        abortRef.current?.abort();
      };
    }

    const controller = new AbortController();
    abortRef.current = controller;

    fetch('/api/admin/access?window=1d', {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((res) =>
        res.json().then((json: { ok: boolean; data?: AdminAccessSummaryDto; error?: { message: string } }) => ({
          ok: res.ok,
          json,
        })),
      )
      .then(({ ok, json }) => {
        if (!ok || !json.ok || !json.data) {
          setErrorMessage(json.error?.message ?? 'Não foi possível carregar os acessos.');
          return;
        }
        setSummary(json.data);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setErrorMessage('Erro de comunicação ao consultar a contagem de acessos.');
      })
      .finally(() => {
        if (abortRef.current === controller) {
          setIsLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [initialSummary]);

  const maxBucketCount = React.useMemo(() => {
    if (!summary || summary.series.length === 0) return 1;
    return Math.max(1, ...summary.series.map((p) => p.count));
  }, [summary]);

  // Determina a frequência dos rótulos no eixo X para não sobrepor no mobile/desktop
  const labelStride = React.useMemo(() => {
    const len = summary?.series.length ?? 0;
    if (len <= 7) return 1;
    if (len <= 12) return 2;
    if (len <= 24) return 4;
    return 5;
  }, [summary]);

  return (
    <div className="space-y-6">
      {/* Barra de filtros de janela temporal (30m a 365d) */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="group"
          aria-label="Janela temporal de acessos"
          className="flex flex-wrap items-center gap-1.5 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5"
        >
          {ACCESS_WINDOW_OPTIONS.map((opt) => {
            const active = selectedWindow === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                aria-pressed={active}
                disabled={isLoading && active}
                onClick={() => void loadWindow(opt.key)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-[var(--radius-md)] px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none',
                  active
                    ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]',
                )}
              >
                {isLoading && active ? (
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                ) : null}
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {isLoading ? (
            <span
              role="status"
              aria-live="polite"
              className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--brand-primary)]" aria-hidden="true" />
              Atualizando...
            </span>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={isLoading}
            loadingText="Atualizando..."
            onClick={() => void loadWindow(selectedWindow)}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Atualizar
          </Button>
        </div>
      </div>

      {errorMessage ? (
        <Alert variant="error" className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </Alert>
      ) : null}

      {!summary ? (
        <Card>
          <CardContent className="flex items-center justify-center py-12 text-sm text-[var(--text-secondary)]">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-[var(--brand-primary)]" aria-hidden="true" />
            Carregando contagem de acessos...
          </CardContent>
        </Card>
      ) : (
        <div
          aria-busy={isLoading || undefined}
          className={cn(
            'space-y-6 transition-opacity duration-150',
            isLoading ? 'opacity-65' : 'opacity-100',
          )}
        >
          {/* 4 KPI Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardContent className="pt-5">
                <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                  <span>Total de acessos</span>
                  <BarChart3 className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
                </div>
                <p className="mt-2 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                  {formatNumberPt(summary.totalAccesses)}
                </p>
                <div className="mt-1.5 flex items-center gap-1 text-xs">
                  {summary.changePct === null ? (
                    <span className="text-[var(--text-secondary)]">
                      Sem base em {summary.comparisonLabel}
                    </span>
                  ) : summary.changePct >= 0 ? (
                    <span className="inline-flex items-center gap-0.5 font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />+
                      {formatDecimalPt(summary.changePct)}% vs. {summary.comparisonLabel}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-0.5 font-medium text-rose-600 dark:text-rose-400 tabular-nums">
                      <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />
                      {formatDecimalPt(summary.changePct)}% vs. {summary.comparisonLabel}
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-5">
                <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                  <span>Visitantes únicos</span>
                  <Users className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
                </div>
                <p className="mt-2 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                  {formatNumberPt(summary.uniqueVisitors)}
                </p>
                <p className="mt-1.5 text-xs text-[var(--text-secondary)] tabular-nums">
                  Janela ativa: {summary.windowLabel}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-5">
                <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                  <span>Média de tráfego</span>
                  <Clock className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
                </div>
                <p className="mt-2 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                  {formatDecimalPt(summary.averageRate.value)}
                </p>
                <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
                  {summary.averageRate.unitLabel}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-5">
                <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                  <span>Página mais acessada</span>
                  <Globe className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
                </div>
                <p
                  className="mt-2 truncate text-lg font-bold text-[var(--text-primary)]"
                  title={summary.topPage?.path ?? '—'}
                >
                  {summary.topPage ? summary.topPage.path : '—'}
                </p>
                <p className="mt-1.5 text-xs text-[var(--text-secondary)] tabular-nums">
                  {summary.topPage
                    ? `${formatNumberPt(summary.topPage.count)} acessos (${formatDecimalPt(summary.topPage.sharePct)}%)`
                    : 'Nenhum acesso no período'}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Gráfico de evolução de acessos */}
          <Card>
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">
                  Evolução de acessos ({summary.windowLabel})
                </CardTitle>
                <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                  Pico: {formatNumberPt(Math.max(0, ...summary.series.map((s) => s.count)))} acessos
                </span>
              </div>
            </CardHeader>
            <CardContent>
              {summary.totalAccesses === 0 ? (
                <div className="flex h-44 items-center justify-center rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] text-sm text-[var(--text-secondary)]">
                  Nenhum acesso registrado nos últimos {summary.windowLabel}.
                </div>
              ) : (
                <div className="space-y-2">
                  <div
                    role="img"
                    aria-label={`Gráfico de barras de acessos para a janela ${summary.windowLabel}`}
                    className="flex h-44 items-end gap-1 pt-4 sm:gap-1.5"
                  >
                    {summary.series.map((point) => {
                      const heightPct = Math.max(
                        point.count > 0 ? 8 : 2,
                        Math.round((point.count / maxBucketCount) * 100),
                      );
                      return (
                        <div
                          key={point.bucketStartIso}
                          className="group relative flex h-full flex-1 flex-col items-center justify-end"
                          title={`${point.label} (UTC): ${formatNumberPt(point.count)} acessos`}
                        >
                          <div
                            className={cn(
                              'w-full max-w-[36px] rounded-t-sm transition-all duration-200',
                              point.count > 0
                                ? 'bg-[var(--brand-primary)]/85 group-hover:bg-[var(--brand-primary)]'
                                : 'bg-slate-200/70 dark:bg-white/10',
                            )}
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex items-center justify-between gap-1 text-[10px] text-[var(--text-secondary)] tabular-nums">
                    {summary.series.map((point, idx) => {
                      const showLabel =
                        idx === 0 ||
                        idx === summary.series.length - 1 ||
                        idx % labelStride === 0;
                      return (
                        <span
                          key={point.bucketStartIso}
                          className="flex-1 truncate text-center"
                        >
                          {showLabel ? point.label : ''}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Tabela compacta de páginas mais acessadas */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Páginas mais acessadas</CardTitle>
            </CardHeader>
            <CardContent>
              {summary.topPages.length === 0 ? (
                <p className="py-6 text-center text-sm text-[var(--text-secondary)]">
                  Sem registros de páginas nesta janela temporal.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)]">
                        <th className="py-2 pr-4">Rota</th>
                        <th className="px-3 py-2 text-right">Acessos</th>
                        <th className="px-3 py-2 text-right">Únicos</th>
                        <th className="py-2 pl-3 text-right">Participação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {summary.topPages.map((page) => (
                        <tr key={page.path} className="hover:bg-[var(--bg-surface-subtle)]/50">
                          <td className="py-2.5 pr-4 font-mono-code text-xs text-[var(--text-primary)]">
                            {page.path}
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold text-[var(--text-primary)] tabular-nums">
                            {formatNumberPt(page.count)}
                          </td>
                          <td className="px-3 py-2.5 text-right text-[var(--text-secondary)] tabular-nums">
                            {formatNumberPt(page.uniqueVisitors)}
                          </td>
                          <td className="py-2.5 pl-3 text-right tabular-nums">
                            <div className="inline-flex items-center justify-end gap-2">
                              <div className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-slate-200/70 sm:block dark:bg-white/10">
                                <div
                                  className="h-full rounded-full bg-[var(--brand-primary)]"
                                  style={{ width: `${Math.min(100, page.sharePct)}%` }}
                                />
                              </div>
                              <span className="w-12 text-xs text-[var(--text-secondary)]">
                                {formatDecimalPt(page.sharePct)}%
                              </span>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
