'use client';

import * as React from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Cpu,
  Database,
  ExternalLink,
  HardDrive,
  Loader2,
  Save,
  ScanText,
  Server,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import type {
  IntegrationLimitsConfigDto,
  UsageDashboardSummaryDto,
} from '@/modules/usage/types';

function trafficLightBarColor(pct: number | null): string {
  if (pct === null) return 'bg-slate-400';
  if (pct >= 90) return 'bg-rose-500';
  if (pct >= 70) return 'bg-amber-500';
  return 'bg-emerald-500';
}

function trafficLightBadgeVariant(pct: number | null): 'correct' | 'pending' | 'incorrect' | 'neutral' {
  if (pct === null) return 'neutral';
  if (pct >= 90) return 'incorrect';
  if (pct >= 70) return 'pending';
  return 'correct';
}

function ProgressBar({
  label,
  usedText,
  pct,
}: {
  label: string;
  usedText: string;
  pct: number | null;
}) {
  const clamped = pct === null ? 0 : Math.min(100, Math.max(0, pct));
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-[var(--text-secondary)]">{label}</span>
        <span className="font-medium text-[var(--text-primary)] tabular-nums">
          {usedText}{' '}
          {pct !== null ? (
            <span className="text-[var(--text-secondary)]">({pct.toFixed(1)}%)</span>
          ) : null}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/70 dark:bg-white/10">
        <div
          className={`h-full rounded-full transition-all ${trafficLightBarColor(pct)}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

const EXTERNAL_LINKS = [
  { label: 'Google AI Studio', href: 'https://aistudio.google.com/' },
  { label: 'OCR.space', href: 'https://ocr.space/ocrapi' },
  { label: 'Neon Console', href: 'https://console.neon.tech/' },
  { label: 'Cloudflare R2', href: 'https://dash.cloudflare.com/' },
  { label: 'Render Dashboard', href: 'https://dashboard.render.com/' },
  { label: 'Vercel Usage', href: 'https://vercel.com/dashboard/usage' },
];

interface AdminUsagePanelProps {
  initialSummary: UsageDashboardSummaryDto;
}

export function AdminUsagePanel({ initialSummary }: AdminUsagePanelProps) {
  const [summary, setSummary] = React.useState<UsageDashboardSummaryDto>(initialSummary);
  const [periodDays, setPeriodDays] = React.useState<1 | 7 | 30>(initialSummary.periodDays);
  const [limitsForm, setLimitsForm] = React.useState<IntegrationLimitsConfigDto>(
    initialSummary.limits,
  );
  const [isLoading, setIsLoading] = React.useState(false);
  const [isSaving, setIsSaving] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  async function loadPeriod(days: 1 | 7 | 30) {
    setPeriodDays(days);
    setIsLoading(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/usage?days=${days}`, { cache: 'no-store' });
      const json = (await res.json()) as {
        ok: boolean;
        data?: UsageDashboardSummaryDto;
        error?: { message: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setFeedback({
          type: 'error',
          message: json.error?.message ?? 'Erro ao carregar métricas.',
        });
        return;
      }
      setSummary(json.data);
      setLimitsForm(json.data.limits);
    } catch {
      setFeedback({ type: 'error', message: 'Erro de comunicação ao carregar métricas.' });
    } finally {
      setIsLoading(false);
    }
  }

  async function handleSaveLimits(e: React.FormEvent) {
    e.preventDefault();
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/usage/limits', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          geminiDailyRequestLimit: limitsForm.geminiDailyRequestLimit,
          geminiDailyTokenLimit: limitsForm.geminiDailyTokenLimit,
          geminiCircuitBreakerPct: limitsForm.geminiCircuitBreakerPct,
          geminiCircuitBreakerEnabled: limitsForm.geminiCircuitBreakerEnabled,
          neonStorageLimitMb: limitsForm.neonStorageLimitMb,
          r2StorageLimitMb: limitsForm.r2StorageLimitMb,
          r2MonthlyClassALimit: limitsForm.r2MonthlyClassALimit,
          r2MonthlyClassBLimit: limitsForm.r2MonthlyClassBLimit,
          renderMonthlyHoursLimit: limitsForm.renderMonthlyHoursLimit,
          visionMonthlyPagesLimit: limitsForm.visionMonthlyPagesLimit,
          visionCircuitBreakerPct: limitsForm.visionCircuitBreakerPct,
          ocrSpaceDailyRequestLimit: limitsForm.ocrSpaceDailyRequestLimit,
          ocrSpaceMonthlyRequestLimit: limitsForm.ocrSpaceMonthlyRequestLimit,
          ocrSpaceCircuitBreakerPct: limitsForm.ocrSpaceCircuitBreakerPct,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { limits: IntegrationLimitsConfigDto };
        error?: { message: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setFeedback({
          type: 'error',
          message: json.error?.message ?? 'Erro ao salvar limites.',
        });
        return;
      }
      setLimitsForm(json.data.limits);
      setFeedback({ type: 'success', message: 'Limites e trava de segurança atualizados.' });
      await loadPeriod(periodDays);
    } catch {
      setFeedback({ type: 'error', message: 'Erro de comunicação ao salvar limites.' });
    } finally {
      setIsSaving(false);
    }
  }

  const maxDailyGemini = Math.max(
    1,
    ...summary.dailySeries.map((d) => d.geminiRequests),
  );
  const maxDailyRender = Math.max(
    1,
    ...summary.dailySeries.map((d) => d.renderExtractions),
  );

  return (
    <div className="space-y-6">
      {/* Cabecalho com seletor de periodo e links externos */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
            {([1, 7, 30] as const).map((days) => (
              <button
                key={days}
                type="button"
                disabled={isLoading}
                onClick={() => void loadPeriod(days)}
                className={`inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] px-3 py-1 text-xs font-medium transition-colors disabled:opacity-70 ${
                  periodDays === days
                    ? 'bg-[var(--brand-primary)] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {isLoading && periodDays === days ? (
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                ) : null}
                {days === 1 ? 'Hoje' : `${days} dias`}
              </button>
            ))}
          </div>
          {isLoading ? (
            <span
              role="status"
              aria-live="polite"
              className="text-xs text-[var(--text-secondary)]"
            >
              Atualizando...
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {EXTERNAL_LINKS.map((link) => (
            <a
              key={link.label}
              href={link.href}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-[var(--radius-pill)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              {link.label}
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          ))}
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
        <div className="flex items-center justify-center py-6 text-xs text-[var(--text-secondary)]">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
          Atualizando métricas...
        </div>
      ) : null}

      {/* Card de Economia de Cache */}
      <Card className="border-[var(--status-correct-border)] bg-[var(--status-correct-bg)]/40">
        <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-5">
          <div className="flex items-center gap-3">
            <Sparkles className="h-5 w-5 shrink-0 text-[var(--status-correct-fg)]" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Economia pelo Cache de Provas (SHA-256)
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Provas idênticas reaproveitadas sem acionar extração nem Gemini API.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-5 text-right">
            <div>
              <p className="text-[11px] text-[var(--text-secondary)]">Provas reaproveitadas</p>
              <p className="text-lg font-bold text-[var(--text-primary)] tabular-nums">
                {summary.gemini.cacheHitsCount}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[var(--text-secondary)]">Chamadas economizadas</p>
              <p className="text-lg font-bold text-[var(--status-correct-fg)] tabular-nums">
                ~{summary.gemini.estimatedSavedRequests}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[var(--text-secondary)]">Tokens economizados</p>
              <p className="text-lg font-bold text-[var(--status-correct-fg)] tabular-nums">
                ~{summary.gemini.estimatedSavedTokens.toLocaleString('pt-BR')}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Cards de resumo com barras em semaforo */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* Gemini */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Cpu className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
              Gemini API
            </CardTitle>
            <Badge
              variant={trafficLightBadgeVariant(
                Math.max(summary.gemini.requestsPct, summary.gemini.tokensPct),
              )}
            >
              {summary.limits.geminiCircuitBreakerEnabled
                ? `Trava ${summary.limits.geminiCircuitBreakerPct}%`
                : 'Trava desligada'}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-3">
            <ProgressBar
              label="Requisições hoje"
              usedText={`${summary.gemini.requestsToday.toLocaleString('pt-BR')} / ${summary.limits.geminiDailyRequestLimit.toLocaleString('pt-BR')}`}
              pct={summary.gemini.requestsPct}
            />
            <ProgressBar
              label="Tokens hoje"
              usedText={`${summary.gemini.tokensToday.toLocaleString('pt-BR')} / ${summary.limits.geminiDailyTokenLimit.toLocaleString('pt-BR')}`}
              pct={summary.gemini.tokensPct}
            />
            <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-[var(--text-secondary)]">
              <span>Erros 429: {summary.gemini.rateLimitedCount}</span>
              <span>Bloqueados pela trava: {summary.gemini.blockedByLimitCount}</span>
              <span>
                Período: {summary.gemini.tokensInPeriod.toLocaleString('pt-BR')} tokens
              </span>
            </div>
          </CardContent>
        </Card>

        {/* OCR.space (Plano Grátis sem cartão) */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <ScanText className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
              OCR.space (OCR gratuito)
            </CardTitle>
            <Badge
              variant={trafficLightBadgeVariant(
                Math.max(summary.ocrSpace.dailyPct, summary.ocrSpace.monthlyPct),
              )}
            >
              Trava {summary.ocrSpace.circuitBreakerPct}%
            </Badge>
          </CardHeader>
          <CardContent className="space-y-3">
            <ProgressBar
              label="Requisições hoje (chunks ≤ 3 págs.)"
              usedText={`${summary.ocrSpace.requestsToday.toLocaleString('pt-BR')} / ${summary.ocrSpace.dailyLimit.toLocaleString('pt-BR')}`}
              pct={summary.ocrSpace.dailyPct}
            />
            <ProgressBar
              label="Requisições no mês (cota grátis)"
              usedText={`${summary.ocrSpace.requestsThisMonth.toLocaleString('pt-BR')} / ${summary.ocrSpace.monthlyLimit.toLocaleString('pt-BR')}`}
              pct={summary.ocrSpace.monthlyPct}
            />
            <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-[var(--text-secondary)]">
              <span>Período: {summary.ocrSpace.requestsInPeriod.toLocaleString('pt-BR')} reqs.</span>
              <span>Bloqueados pela trava: {summary.ocrSpace.blockedByLimitCount}</span>
              {summary.vision.pagesThisMonth > 0 ? (
                <span>Histórico Vision: {summary.vision.pagesThisMonth} págs.</span>
              ) : null}
            </div>
          </CardContent>
        </Card>

        {/* Neon */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Database className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
              Neon PostgreSQL
            </CardTitle>
            <Badge variant={trafficLightBadgeVariant(summary.neon.storagePct)}>
              {summary.neon.storageUsedMb !== null
                ? `${summary.neon.storageUsedMb.toFixed(1)} MB`
                : 'N/D'}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-3">
            <ProgressBar
              label="Armazenamento real do banco"
              usedText={
                summary.neon.storageUsedMb !== null
                  ? `${summary.neon.storageUsedMb.toFixed(1)} / ${summary.neon.storageLimitMb} MB`
                  : 'Indisponível neste driver'
              }
              pct={summary.neon.storagePct}
            />
            <div className="grid grid-cols-3 gap-2 pt-1 text-center">
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-2">
                <p className="text-[10px] text-[var(--text-secondary)]">qb_questions</p>
                <p className="text-sm font-semibold tabular-nums">
                  {summary.neon.rowCounts.qbQuestions}
                </p>
              </div>
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-2">
                <p className="text-[10px] text-[var(--text-secondary)]">exams</p>
                <p className="text-sm font-semibold tabular-nums">
                  {summary.neon.rowCounts.exams}
                </p>
              </div>
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-2">
                <p className="text-[10px] text-[var(--text-secondary)]">processing_jobs</p>
                <p className="text-sm font-semibold tabular-nums">
                  {summary.neon.rowCounts.processingJobs}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Cloudflare R2 */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <HardDrive className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
              Cloudflare R2
            </CardTitle>
            <Badge variant={trafficLightBadgeVariant(summary.r2.storagePct)}>
              {summary.r2.storageUsedMb.toFixed(2)} MB
            </Badge>
          </CardHeader>
          <CardContent className="space-y-3">
            <ProgressBar
              label="Armazenamento estimado"
              usedText={`${summary.r2.storageUsedMb.toFixed(2)} / ${summary.r2.storageLimitMb} MB`}
              pct={summary.r2.storagePct}
            />
            <ProgressBar
              label="Operações Classe A (mês)"
              usedText={`${summary.r2.classACountMonth.toLocaleString('pt-BR')} / ${summary.r2.classALimitMonth.toLocaleString('pt-BR')}`}
              pct={summary.r2.classAPct}
            />
            <ProgressBar
              label="Operações Classe B (mês)"
              usedText={`${summary.r2.classBCountMonth.toLocaleString('pt-BR')} / ${summary.r2.classBLimitMonth.toLocaleString('pt-BR')}`}
              pct={summary.r2.classBPct}
            />
          </CardContent>
        </Card>

        {/* Render + Vercel */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Server className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
              Render (Worker) & Vercel
            </CardTitle>
            <Badge variant={trafficLightBadgeVariant(summary.render.hoursPct)}>
              {summary.render.activeHoursMonth.toFixed(1)} h / mês
            </Badge>
          </CardHeader>
          <CardContent className="space-y-3">
            <ProgressBar
              label="Horas ativas estimadas (spin-down 15m)"
              usedText={`${summary.render.activeHoursMonth.toFixed(1)} / ${summary.render.hoursLimitMonth} h`}
              pct={summary.render.hoursPct}
            />
            <div className="grid grid-cols-3 gap-2 pt-1 text-center">
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-2">
                <p className="text-[10px] text-[var(--text-secondary)]">Extrações</p>
                <p className="text-sm font-semibold tabular-nums">
                  {summary.render.extractionsInPeriod}
                </p>
              </div>
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-2">
                <p className="text-[10px] text-[var(--text-secondary)]">Tempo médio</p>
                <p className="text-sm font-semibold tabular-nums">
                  {summary.render.avgDurationMs !== null
                    ? `${(summary.render.avgDurationMs / 1000).toFixed(1)}s`
                    : '—'}
                </p>
              </div>
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-2">
                <p className="text-[10px] text-[var(--text-secondary)]">Jobs Vercel</p>
                <p className="text-sm font-semibold tabular-nums">
                  {summary.vercel.jobsProcessedInPeriod}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Grafico de evolucao diaria */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <Activity className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
            Evolução diária ({periodDays === 1 ? 'Hoje' : `últimos ${periodDays} dias`})
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto pb-2">
            <div className="flex h-36 min-w-[320px] items-end gap-1.5">
              {summary.dailySeries.map((pt) => {
                const gH = Math.round((pt.geminiRequests / maxDailyGemini) * 100);
                const rH = Math.round((pt.renderExtractions / maxDailyRender) * 100);
                return (
                  <div
                    key={pt.date}
                    className="flex flex-1 flex-col items-center gap-1"
                    title={`${pt.date}: ${pt.geminiRequests} req Gemini (${pt.geminiTokens} tokens), ${pt.renderExtractions} extrações Render`}
                  >
                    <div className="flex h-28 w-full items-end justify-center gap-0.5">
                      <div
                        className="w-2 rounded-t bg-blue-500/90"
                        style={{ height: `${pt.geminiRequests > 0 ? Math.max(8, gH) : 2}%` }}
                      />
                      <div
                        className="w-2 rounded-t bg-emerald-500/80"
                        style={{ height: `${pt.renderExtractions > 0 ? Math.max(8, rH) : 2}%` }}
                      />
                    </div>
                    <span className="text-[9px] text-[var(--text-secondary)] tabular-nums">
                      {pt.date.slice(5)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-blue-500" />
              Requisições Gemini
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
              Extrações Render
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Formulario de configuracao de limites e circuit breaker */}
      <form onSubmit={handleSaveLimits}>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <ShieldAlert className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
              Configuração de Limites do Plano Gratuito & Trava de Segurança
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={limitsForm.geminiCircuitBreakerEnabled}
                onChange={(e) =>
                  setLimitsForm((prev) => ({
                    ...prev,
                    geminiCircuitBreakerEnabled: e.target.checked,
                  }))
                }
              />
              Ativar trava automática (circuit breaker) para pausar o Gemini antes de estourar a cota
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <label htmlFor="lim-gem-req" className="text-[11px] text-[var(--text-secondary)]">
                  Gemini req/dia (RPD)
                </label>
                <Input
                  id="lim-gem-req"
                  type="number"
                  value={limitsForm.geminiDailyRequestLimit}
                  onChange={(e) =>
                    setLimitsForm((prev) => ({
                      ...prev,
                      geminiDailyRequestLimit: Number(e.target.value) || 0,
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="lim-gem-tok" className="text-[11px] text-[var(--text-secondary)]">
                  Gemini tokens/dia
                </label>
                <Input
                  id="lim-gem-tok"
                  type="number"
                  value={limitsForm.geminiDailyTokenLimit}
                  onChange={(e) =>
                    setLimitsForm((prev) => ({
                      ...prev,
                      geminiDailyTokenLimit: Number(e.target.value) || 0,
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="lim-gem-pct" className="text-[11px] text-[var(--text-secondary)]">
                  Trava Gemini (%)
                </label>
                <Input
                  id="lim-gem-pct"
                  type="number"
                  min={10}
                  max={100}
                  value={limitsForm.geminiCircuitBreakerPct}
                  onChange={(e) =>
                    setLimitsForm((prev) => ({
                      ...prev,
                      geminiCircuitBreakerPct: Number(e.target.value) || 90,
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="lim-neon" className="text-[11px] text-[var(--text-secondary)]">
                  Neon limite (MB)
                </label>
                <Input
                  id="lim-neon"
                  type="number"
                  value={limitsForm.neonStorageLimitMb}
                  onChange={(e) =>
                    setLimitsForm((prev) => ({
                      ...prev,
                      neonStorageLimitMb: Number(e.target.value) || 512,
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="lim-r2-mb" className="text-[11px] text-[var(--text-secondary)]">
                  R2 limite (MB)
                </label>
                <Input
                  id="lim-r2-mb"
                  type="number"
                  value={limitsForm.r2StorageLimitMb}
                  onChange={(e) =>
                    setLimitsForm((prev) => ({
                      ...prev,
                      r2StorageLimitMb: Number(e.target.value) || 10240,
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="lim-r2-a" className="text-[11px] text-[var(--text-secondary)]">
                  R2 Classe A/mês
                </label>
                <Input
                  id="lim-r2-a"
                  type="number"
                  value={limitsForm.r2MonthlyClassALimit}
                  onChange={(e) =>
                    setLimitsForm((prev) => ({
                      ...prev,
                      r2MonthlyClassALimit: Number(e.target.value) || 1000000,
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="lim-r2-b" className="text-[11px] text-[var(--text-secondary)]">
                  R2 Classe B/mês
                </label>
                <Input
                  id="lim-r2-b"
                  type="number"
                  value={limitsForm.r2MonthlyClassBLimit}
                  onChange={(e) =>
                    setLimitsForm((prev) => ({
                      ...prev,
                      r2MonthlyClassBLimit: Number(e.target.value) || 10000000,
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="lim-render" className="text-[11px] text-[var(--text-secondary)]">
                  Render horas/mês
                </label>
                <Input
                  id="lim-render"
                  type="number"
                  value={limitsForm.renderMonthlyHoursLimit}
                  onChange={(e) =>
                    setLimitsForm((prev) => ({
                      ...prev,
                      renderMonthlyHoursLimit: Number(e.target.value) || 750,
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="lim-ocr-day" className="text-[11px] text-[var(--text-secondary)]">
                  OCR.space req/dia
                </label>
                <Input
                  id="lim-ocr-day"
                  type="number"
                  value={limitsForm.ocrSpaceDailyRequestLimit}
                  onChange={(e) =>
                    setLimitsForm((prev) => ({
                      ...prev,
                      ocrSpaceDailyRequestLimit: Number(e.target.value) || 500,
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="lim-ocr-month" className="text-[11px] text-[var(--text-secondary)]">
                  OCR.space req/mês
                </label>
                <Input
                  id="lim-ocr-month"
                  type="number"
                  value={limitsForm.ocrSpaceMonthlyRequestLimit}
                  onChange={(e) =>
                    setLimitsForm((prev) => ({
                      ...prev,
                      ocrSpaceMonthlyRequestLimit: Number(e.target.value) || 25000,
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="lim-ocr-pct" className="text-[11px] text-[var(--text-secondary)]">
                  Trava OCR.space (%)
                </label>
                <Input
                  id="lim-ocr-pct"
                  type="number"
                  min={10}
                  max={100}
                  value={limitsForm.ocrSpaceCircuitBreakerPct}
                  onChange={(e) =>
                    setLimitsForm((prev) => ({
                      ...prev,
                      ocrSpaceCircuitBreakerPct: Number(e.target.value) || 90,
                    }))
                  }
                />
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <Button type="submit" loading={isSaving} loadingText="Salvando limites...">
                <Save className="h-4 w-4" aria-hidden="true" />
                Salvar limites
              </Button>
            </div>
          </CardContent>
        </Card>
      </form>
    </div>
  );
}
