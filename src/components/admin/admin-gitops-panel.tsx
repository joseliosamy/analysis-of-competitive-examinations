'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  FileArchive,
  GitBranch,
  Image as ImageIcon,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { LoadingButton } from '@/components/ui/loading-button';
import { CardBlockSkeleton } from '@/components/ui/skeleton';
import type {
  GitOpsHealthSummaryDto,
  NeonStorageStatus,
  TelemetryPruneResultDto,
} from '@/modules/governance/types';

const AdminIngestorControlSection = dynamic(
  () => import('./admin-ingestor-control-section').then((m) => m.AdminIngestorControlSection),
  { loading: () => <CardBlockSkeleton /> },
);

interface AdminGitOpsPanelProps {
  initialSummary?: GitOpsHealthSummaryDto;
}

const RETENTION_OPTIONS = [90, 180, 365] as const;

function getStorageBadge(status: NeonStorageStatus): {
  label: string;
  className: string;
  barClassName: string;
  icon: React.ReactNode;
} {
  switch (status) {
    case 'CRITICAL':
      return {
        label: 'Crítico',
        className:
          'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:border-rose-400/30 dark:bg-rose-500/15 dark:text-rose-300',
        barClassName: 'bg-rose-500',
        icon: <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />,
      };
    case 'WARNING':
      return {
        label: 'Atenção',
        className:
          'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-300',
        barClassName: 'bg-amber-500',
        icon: <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />,
      };
    case 'OK':
      return {
        label: 'Saudável',
        className:
          'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-300',
        barClassName: 'bg-emerald-500',
        icon: <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />,
      };
    default:
      return {
        label: 'Indisponível',
        className:
          'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]',
        barClassName: 'bg-slate-400',
        icon: <Database className="h-3.5 w-3.5" aria-hidden="true" />,
      };
  }
}

function formatDatePtBr(iso: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminGitOpsPanel({ initialSummary }: AdminGitOpsPanelProps) {
  const [summary, setSummary] = React.useState<GitOpsHealthSummaryDto | null>(
    initialSummary ?? null,
  );
  const [retentionDays, setRetentionDays] = React.useState<number>(
    initialSummary?.pruningCandidates.retentionDays ?? 90,
  );
  const [loading, setLoading] = React.useState(!initialSummary);
  const [simulating, setSimulating] = React.useState(false);
  const [pruning, setPruning] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [lastPruneResult, setLastPruneResult] = React.useState<TelemetryPruneResultDto | null>(
    null,
  );

  const loadSummary = React.useCallback(async (days: number) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const resp = await fetch(`/api/admin/governance?retentionDays=${days}`, {
        cache: 'no-store',
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        data?: GitOpsHealthSummaryDto;
        error?: string;
      };
      if (!resp.ok || !json.ok || !json.data) {
        throw new Error(json.error || 'Falha ao carregar métricas GitOps.');
      }
      setSummary(json.data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao carregar governança.');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (initialSummary) return;
    let cancelled = false;
    fetch(`/api/admin/governance?retentionDays=${retentionDays}`, { cache: 'no-store' })
      .then(async (resp) => {
        const json = (await resp.json()) as {
          ok?: boolean;
          data?: GitOpsHealthSummaryDto;
          error?: string;
        };
        if (!resp.ok || !json.ok || !json.data) {
          throw new Error(json.error || 'Falha ao carregar métricas GitOps.');
        }
        if (!cancelled) {
          setSummary(json.data);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Erro ao carregar governança.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [initialSummary, retentionDays]);

  const handleRetentionChange = (nextDays: number) => {
    setRetentionDays(nextDays);
    setLastPruneResult(null);
    void loadSummary(nextDays);
  };

  const handlePrune = async (dryRun: boolean) => {
    setErrorMsg(null);
    setLastPruneResult(null);
    if (dryRun) setSimulating(true);
    else setPruning(true);

    try {
      const resp = await fetch('/api/admin/governance/prune', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ retentionDays, dryRun }),
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        data?: TelemetryPruneResultDto;
        error?: string;
      };
      if (!resp.ok || !json.ok || !json.data) {
        throw new Error(json.error || 'Falha ao executar pruning de telemetria.');
      }
      setLastPruneResult(json.data);
      if (!dryRun) {
        await loadSummary(retentionDays);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro inesperado no pruning.');
    } finally {
      setSimulating(false);
      setPruning(false);
    }
  };

  if (loading && !summary) {
    return <CardBlockSkeleton />;
  }

  if (!summary) {
    return (
      <div
        role="alert"
        className="rounded-[var(--radius-lg)] border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-700 dark:text-rose-300"
      >
        {errorMsg ?? 'Não foi possível carregar o painel GitOps & Escala.'}
      </div>
    );
  }

  const badge = getStorageBadge(summary.neonStorageStatus);
  const progressPct =
    summary.neonStoragePct !== null ? Math.min(100, Math.max(0, summary.neonStoragePct)) : 0;

  return (
    <div className="space-y-6">
      {/* Plano de Controle Remoto do Local Ingestor (Etapa 3) */}
      <AdminIngestorControlSection />

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-[var(--radius-md)] border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300"
        >
          {errorMsg}
        </div>
      ) : null}

      {/* Card Armazenamento Neon Free Tier (512 MB) */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
              <Database className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
              Armazenamento Neon PostgreSQL
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Monitoramento do limite de {summary.neonStorageLimitMb} MB do banco relacional
              (apenas texto e URLs R2).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${badge.className}`}
            >
              {badge.icon}
              {badge.label}
            </span>
            <LoadingButton
              type="button"
              variant="secondary"
              size="sm"
              loading={loading}
              onClick={() => void loadSummary(retentionDays)}
              loadingText="Atualizando..."
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Atualizar
            </LoadingButton>
          </div>
        </div>

        <div className="mt-4 space-y-2">
          <div className="flex items-baseline justify-between gap-2 text-sm tabular-nums">
            <span className="font-semibold text-[var(--text-primary)]">
              {summary.neonStorageUsedMb !== null
                ? `${summary.neonStorageUsedMb.toFixed(2).replace('.', ',')} MB usados`
                : '—'}
            </span>
            <span className="text-xs text-[var(--text-secondary)]">
              {summary.neonStoragePct !== null
                ? `${summary.neonStoragePct.toFixed(1).replace('.', ',')}% de ${summary.neonStorageLimitMb} MB`
                : `Limite: ${summary.neonStorageLimitMb} MB`}
            </span>
          </div>
          <div
            role="progressbar"
            aria-valuenow={summary.neonStoragePct ?? 0}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Uso de armazenamento do banco Neon"
            className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface-subtle)]"
          >
            <div
              className={`h-full rounded-full transition-[width] duration-300 ${badge.barClassName}`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </section>

      {/* KPIs de Escala GitOps */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-sm">
          <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <GitBranch className="h-3.5 w-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
            Provas GitOps
          </p>
          <p className="mt-2 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
            {summary.gitopsExamsCount}
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)] tabular-nums">
            de {summary.totalExams} provas no total
          </p>
        </div>

        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-sm">
          <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <Database className="h-3.5 w-3.5 text-indigo-500" aria-hidden="true" />
            Questões no Banco
          </p>
          <p className="mt-2 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
            {summary.totalQbQuestions}
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">Deduplicadas por fingerprint</p>
        </div>

        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-sm">
          <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <ImageIcon className="h-3.5 w-3.5 text-sky-500" aria-hidden="true" />
            Figuras R2 (IMAGE_REF)
          </p>
          <p className="mt-2 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
            {summary.imageRefMaterialsCount}
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">Hospedadas fora do Postgres</p>
        </div>

        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-sm">
          <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <FileArchive className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
            Última Coleta GitOps
          </p>
          <p className="mt-2 text-sm font-semibold text-[var(--text-primary)] tabular-nums">
            {formatDatePtBr(summary.lastCollectedAt)}
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)] tabular-nums">
            {summary.pendingTaxonomySuggestionsCount} sugestões IA pendentes
          </p>
        </div>
      </section>

      {/* Retencao e Pruning de Telemetria (> 90 dias) */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
              <Trash2 className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
              Retenção & Pruning de Telemetria
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Remove logs antigos e compacta <code>draft_payload_json</code> de jobs finalizados
              para manter o Neon dentro do plano gratuito.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor="governance-retention-select"
              className="text-xs font-medium text-[var(--text-secondary)]"
            >
              Retenção:
            </label>
            <select
              id="governance-retention-select"
              value={retentionDays}
              onChange={(e) => handleRetentionChange(Number(e.target.value))}
              className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
            >
              {RETENTION_OPTIONS.map((days) => (
                <option key={days} value={days}>
                  {days} dias
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
            <p className="text-xs text-[var(--text-secondary)]">Eventos de integração</p>
            <p className="mt-1 text-lg font-bold text-[var(--text-primary)] tabular-nums">
              {summary.pruningCandidates.usageEventsCount}
            </p>
          </div>
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
            <p className="text-xs text-[var(--text-secondary)]">Eventos de acesso</p>
            <p className="mt-1 text-lg font-bold text-[var(--text-primary)] tabular-nums">
              {summary.pruningCandidates.pageAccessEventsCount}
            </p>
          </div>
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
            <p className="text-xs text-[var(--text-secondary)]">Rascunhos JSONB (jobs)</p>
            <p className="mt-1 text-lg font-bold text-[var(--text-primary)] tabular-nums">
              {summary.pruningCandidates.processingJobDraftsCount}
            </p>
          </div>
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
            <p className="text-xs text-[var(--text-secondary)]">Execuções remotas</p>
            <p className="mt-1 text-lg font-bold text-[var(--text-primary)] tabular-nums">
              {summary.pruningCandidates.remoteRunsCount}
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <LoadingButton
            type="button"
            variant="secondary"
            loading={simulating}
            disabled={pruning}
            loadingText="Simulando..."
            onClick={() => void handlePrune(true)}
          >
            Simular Pruning
          </LoadingButton>
          <LoadingButton
            type="button"
            variant="danger"
            loading={pruning}
            disabled={simulating || summary.pruningCandidates.totalEligible === 0}
            loadingText="Executando..."
            onClick={() => void handlePrune(false)}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Executar Pruning ({summary.pruningCandidates.totalEligible})
          </LoadingButton>
        </div>

        {lastPruneResult ? (
          <div
            role="status"
            className="mt-4 rounded-[var(--radius-md)] border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-200"
          >
            <strong>
              {lastPruneResult.dryRun ? 'Simulação concluída:' : 'Pruning concluído:'}
            </strong>{' '}
            {lastPruneResult.usageEventsDeleted} evento(s) de uso,{' '}
            {lastPruneResult.pageAccessEventsDeleted} acesso(s),{' '}
            {lastPruneResult.processingJobDraftsCompacted} payload(s) de job e{' '}
            {lastPruneResult.remoteRunsDeleted} execução(ões) remota(s){' '}
            {lastPruneResult.dryRun ? 'seriam processados' : 'processados'} (corte &lt;{' '}
            {formatDatePtBr(lastPruneResult.cutoffIso)}).
          </div>
        ) : null}
      </section>

      {/* Ultimas Provas Ingeridas via GitOps */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm">
        <h2 className="text-base font-semibold text-[var(--text-primary)]">
          Últimas Provas Ingeridas (GitOps)
        </h2>
        {summary.recentGitOpsExams.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--text-secondary)]">
            Nenhuma prova ingerida via <code>/api/internal/ingest-v2</code> ainda.
          </p>
        ) : (
          <div className="scroll-stable mt-3 overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)]">
                  <th className="py-2 pr-4">Exam Key</th>
                  <th className="py-2 pr-4">Banca</th>
                  <th className="py-2 pr-4">Ano</th>
                  <th className="py-2">Coletada em</th>
                </tr>
              </thead>
              <tbody>
                {summary.recentGitOpsExams.map((exam) => (
                  <tr
                    key={exam.id}
                    className="border-b border-[var(--border-subtle)] last:border-b-0"
                  >
                    <td className="py-2.5 pr-4 font-mono text-xs text-[var(--text-primary)]">
                      {exam.examKey}
                    </td>
                    <td className="py-2.5 pr-4 text-xs text-[var(--text-secondary)]">
                      {exam.board}
                    </td>
                    <td className="py-2.5 pr-4 text-xs text-[var(--text-secondary)] tabular-nums">
                      {exam.year ?? '—'}
                    </td>
                    <td className="py-2.5 text-xs text-[var(--text-secondary)] tabular-nums">
                      {formatDatePtBr(exam.collectedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
