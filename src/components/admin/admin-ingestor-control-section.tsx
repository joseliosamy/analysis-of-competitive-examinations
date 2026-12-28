'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  HelpCircle,
  Layers,
  Loader2,
  PauseCircle,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldAlert,
  Square,
  Terminal,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { LoadingButton } from '@/components/ui/loading-button';
import { AdminManualLinksCard } from './admin-manual-links-card';
import type {
  IngestorControlStateDto,
  IngestorRemoteRunDetailDto,
  IngestorRemoteRunSummaryDto,
} from '@/modules/governance/remote-ingestor.types';
import type {
  IngestorRemoteCommand,
  IngestorRemoteRunStatus,
  IngestorWorkerStatus,
} from '@/server/db/schema/ingestor-control';
import {
  ALLOWED_SPIDER_KEYS,
  classifyLogLine,
  COMMAND_META,
  formatDateTimeShortPtBr,
  formatDurationMs,
  formatElapsedHm,
  formatRelativeTimePtBr,
  MARATHON_PHASE_LABELS,
  MARATHON_STOP_REASON_LABELS,
  parseMarathonProgress,
  parseOperationalSnapshot,
  parseStandbyProgress,
  RUN_STATUS_LABELS,
  SPIDER_LABELS,
  STANDBY_PHASE_LABELS,
  WORKER_STATUS_LABELS,
  type AllowedSpiderKey,
  type LogLineTone,
  type ParsedSpiderHealth,
} from './ingestor-control.utils';

const IngestorHelpModal = dynamic(
  () => import('./ingestor-help-modal').then((m) => m.IngestorHelpModal),
  { ssr: false },
);

const LAUNCHABLE_COMMANDS: readonly IngestorRemoteCommand[] = [
  'MARATHON_COLLECT',
  'RUN_CYCLE',
  'SPIDER_CANARY',
  'PROMOTE_MEDIA',
  'RECONCILE_TAXONOMY',
  'SPIDER_RESUME',
] as const;

const MARATHON_DURATION_PRESETS: ReadonlyArray<{ label: string; minutes: number }> = [
  { label: '2h', minutes: 120 },
  { label: '4h', minutes: 240 },
  { label: '6h', minutes: 360 },
  { label: '8h', minutes: 480 },
  { label: '10h', minutes: 600 },
  { label: '12h', minutes: 720 },
];

const ACTIVE_POLL_MS = 3000;
const IDLE_POLL_MS = 15000;

function getWorkerBadge(status: IngestorWorkerStatus | 'NOT_CONNECTED'): {
  className: string;
  icon: React.ReactNode;
  label: string;
} {
  switch (status) {
    case 'ONLINE':
      return {
        label: WORKER_STATUS_LABELS.ONLINE,
        className:
          'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-300',
        icon: <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />,
      };
    case 'BUSY':
      return {
        label: WORKER_STATUS_LABELS.BUSY,
        className:
          'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:border-sky-400/30 dark:bg-sky-500/15 dark:text-sky-300',
        icon: <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />,
      };
    case 'OFFLINE':
      return {
        label: WORKER_STATUS_LABELS.OFFLINE,
        className:
          'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:border-rose-400/30 dark:bg-rose-500/15 dark:text-rose-300',
        icon: <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />,
      };
    default:
      return {
        label: WORKER_STATUS_LABELS.NOT_CONNECTED,
        className:
          'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]',
        icon: <Server className="h-3.5 w-3.5" aria-hidden="true" />,
      };
  }
}

function getRunStatusBadge(status: IngestorRemoteRunStatus): {
  className: string;
  icon: React.ReactNode;
  label: string;
} {
  switch (status) {
    case 'SUCCEEDED':
      return {
        label: RUN_STATUS_LABELS.SUCCEEDED,
        className:
          'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-300',
        icon: <CheckCircle2 className="h-3 w-3" aria-hidden="true" />,
      };
    case 'RUNNING':
      return {
        label: RUN_STATUS_LABELS.RUNNING,
        className:
          'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:border-sky-400/30 dark:bg-sky-500/15 dark:text-sky-300',
        icon: <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />,
      };
    case 'PENDING':
      return {
        label: RUN_STATUS_LABELS.PENDING,
        className:
          'border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:border-indigo-400/30 dark:bg-indigo-500/15 dark:text-indigo-300',
        icon: <Clock className="h-3 w-3" aria-hidden="true" />,
      };
    case 'CANCEL_REQUESTED':
      return {
        label: RUN_STATUS_LABELS.CANCEL_REQUESTED,
        className:
          'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-300',
        icon: <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />,
      };
    case 'CANCELLED':
      return {
        label: RUN_STATUS_LABELS.CANCELLED,
        className:
          'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:border-slate-400/30 dark:bg-slate-500/15 dark:text-slate-300',
        icon: <Square className="h-3 w-3" aria-hidden="true" />,
      };
    case 'TIMED_OUT':
      return {
        label: RUN_STATUS_LABELS.TIMED_OUT,
        className:
          'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-300',
        icon: <AlertTriangle className="h-3 w-3" aria-hidden="true" />,
      };
    default:
      return {
        label: RUN_STATUS_LABELS.FAILED,
        className:
          'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:border-rose-400/30 dark:bg-rose-500/15 dark:text-rose-300',
        icon: <XCircle className="h-3 w-3" aria-hidden="true" />,
      };
  }
}

function getLogToneClass(tone: LogLineTone): string {
  switch (tone) {
    case 'worker':
      return 'text-sky-300';
    case 'error':
      return 'text-rose-300';
    case 'warn':
      return 'text-amber-300';
    case 'success':
      return 'text-emerald-300';
    default:
      return 'text-slate-200';
  }
}

function isActiveStatus(status: IngestorRemoteRunStatus | undefined): boolean {
  return status === 'PENDING' || status === 'RUNNING' || status === 'CANCEL_REQUESTED';
}

interface SpiderCardProps {
  spider: ParsedSpiderHealth;
  disabled: boolean;
  resumingKey: string | null;
  onResume: (spiderKey: AllowedSpiderKey) => void;
}

const SpiderHealthCard = React.memo(function SpiderHealthCard({
  spider,
  disabled,
  resumingKey,
  onResume,
}: SpiderCardProps) {
  const meta = SPIDER_LABELS[spider.spiderKey];
  const canResume = spider.status === 'PAUSED' || spider.status === 'DEGRADED';

  let badgeClass =
    'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]';
  let badgeLabel = 'Sem registro';
  let badgeIcon = <Clock className="h-3 w-3" aria-hidden="true" />;

  if (spider.status === 'ACTIVE') {
    badgeClass =
      'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-300';
    badgeLabel = 'Ativo';
    badgeIcon = <CheckCircle2 className="h-3 w-3" aria-hidden="true" />;
  } else if (spider.status === 'DEGRADED') {
    badgeClass =
      'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-300';
    badgeLabel = 'Degradado';
    badgeIcon = <AlertTriangle className="h-3 w-3" aria-hidden="true" />;
  } else if (spider.status === 'PAUSED') {
    badgeClass =
      'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:border-rose-400/30 dark:bg-rose-500/15 dark:text-rose-300';
    badgeLabel = 'Pausado';
    badgeIcon = <PauseCircle className="h-3 w-3" aria-hidden="true" />;
  }

  return (
    <div className="flex flex-col justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-[var(--text-primary)]">{meta.label}</p>
          <p className="text-[11px] text-[var(--text-secondary)]">
            {meta.tier === 'OFFICIAL' ? 'Banca oficial' : 'Agregador'}
          </p>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badgeClass}`}
        >
          {badgeIcon}
          {badgeLabel}
        </span>
      </div>

      <div className="space-y-0.5 text-[11px] text-[var(--text-secondary)] tabular-nums">
        <p>Último OK: {formatRelativeTimePtBr(spider.lastSuccessAt)}</p>
        {spider.consecutiveFailures > 0 ? (
          <p className="text-rose-600 dark:text-rose-300">
            Falhas seguidas: {spider.consecutiveFailures}
          </p>
        ) : null}
        {spider.pausedReason ? (
          <p className="line-clamp-2 text-[10px] text-amber-700 dark:text-amber-300" title={spider.pausedReason}>
            {spider.pausedReason}
          </p>
        ) : null}
      </div>

      {canResume ? (
        <LoadingButton
          type="button"
          variant="secondary"
          size="sm"
          loading={resumingKey === spider.spiderKey}
          disabled={disabled || (resumingKey !== null && resumingKey !== spider.spiderKey)}
          loadingText="Reativando..."
          onClick={() => onResume(spider.spiderKey)}
          className="h-7 w-full text-[11px]"
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          Reativar
        </LoadingButton>
      ) : null}
    </div>
  );
});

interface RunHistoryRowProps {
  run: IngestorRemoteRunSummaryDto;
  isSelected: boolean;
  loadingRunId: string | null;
  onSelect: (runId: string) => void;
}

const RunHistoryRow = React.memo(function RunHistoryRow({
  run,
  isSelected,
  loadingRunId,
  onSelect,
}: RunHistoryRowProps) {
  const badge = getRunStatusBadge(run.status);
  const meta = COMMAND_META[run.command];

  return (
    <tr
      className={`border-b border-[var(--border-subtle)] last:border-b-0 ${
        isSelected ? 'bg-[var(--brand-primary)]/5' : ''
      }`}
    >
      <td className="py-2.5 pr-3">
        <div className="flex flex-col">
          <span className="text-xs font-semibold text-[var(--text-primary)]">{meta.label}</span>
          <span className="font-mono text-[10px] text-[var(--text-secondary)]">{run.command}</span>
        </div>
      </td>
      <td className="py-2.5 pr-3">
        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badge.className}`}
        >
          {badge.icon}
          {badge.label}
        </span>
      </td>
      <td className="py-2.5 pr-3 text-xs text-[var(--text-secondary)] tabular-nums">
        {formatDateTimeShortPtBr(run.createdAt)}
      </td>
      <td className="py-2.5 pr-3 text-xs text-[var(--text-secondary)] tabular-nums">
        {formatDurationMs(run.startedAt, run.finishedAt)}
      </td>
      <td className="py-2.5 pr-3 font-mono text-xs text-[var(--text-secondary)] tabular-nums">
        {run.exitCode !== null ? run.exitCode : '—'}
      </td>
      <td className="py-2.5 text-right">
        <button
          type="button"
          onClick={() => onSelect(run.id)}
          className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
        >
          {loadingRunId === run.id ? (
            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
          ) : (
            <Terminal className="h-3 w-3" aria-hidden="true" />
          )}
          {isSelected ? 'Exibindo' : 'Ver log'}
        </button>
      </td>
    </tr>
  );
});

export function AdminIngestorControlSection() {
  const [state, setState] = React.useState<IngestorControlStateDto | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = React.useState<string | null>(null);
  const [helpOpen, setHelpOpen] = React.useState(false);

  // Selecao de execucao no console
  const [inspectedRun, setInspectedRun] = React.useState<IngestorRemoteRunDetailDto | null>(null);
  const [loadingRunId, setLoadingRunId] = React.useState<string | null>(null);
  const [logFilter, setLogFilter] = React.useState('');
  const [autoScroll, setAutoScroll] = React.useState(true);
  const [copiedLog, setCopiedLog] = React.useState(false);
  const terminalRef = React.useRef<HTMLDivElement | null>(null);
  const lastActiveRunIdRef = React.useRef<string | null>(null);
  const autoPinnedRunIdRef = React.useRef<string | null>(null);

  // Formulario do lancador de comandos
  const [selectedCommand, setSelectedCommand] = React.useState<IngestorRemoteCommand>('MARATHON_COLLECT');
  const [selectedBoards, setSelectedBoards] = React.useState<AllowedSpiderKey[]>([]);
  const [maxExams, setMaxExams] = React.useState('10');
  const [maxAiCalls, setMaxAiCalls] = React.useState('40');
  const [sinceYear, setSinceYear] = React.useState('');
  const [discoverLimit, setDiscoverLimit] = React.useState('');
  const [autoPublish, setAutoPublish] = React.useState(false);
  const [promoteMedia, setPromoteMedia] = React.useState(false);
  const [dryRun, setDryRun] = React.useState(false);
  const [dryAi, setDryAi] = React.useState(false);
  // Estado especifico do modo Maratona (defaults seguros: 10h, 0 IA, somente PC local)
  const [marathonDurationMinutes, setMarathonDurationMinutes] = React.useState(600);
  const [marathonBatchMaxExams, setMarathonBatchMaxExams] = React.useState('10');
  const [marathonBatchTimeoutMinutes, setMarathonBatchTimeoutMinutes] = React.useState('20');
  const [marathonCooldownSeconds, setMarathonCooldownSeconds] = React.useState('60');
  const [marathonMaxEmptyBatches, setMarathonMaxEmptyBatches] = React.useState('3');
  const [marathonMinDiskGb, setMarathonMinDiskGb] = React.useState('5');
  const [marathonDiscoverLimit, setMarathonDiscoverLimit] = React.useState('30');
  const [marathonDryAi, setMarathonDryAi] = React.useState(true);
  const [marathonMaxAiPerBatch, setMarathonMaxAiPerBatch] = React.useState('0');
  const [marathonAutoPublish, setMarathonAutoPublish] = React.useState(false);
  const [marathonPromoteMedia, setMarathonPromoteMedia] = React.useState(false);
  const [marathonDryRun, setMarathonDryRun] = React.useState(false);
  const [canaryLive, setCanaryLive] = React.useState(false);
  const [canaryAutoPause, setCanaryAutoPause] = React.useState(true);
  const [mediaExamKey, setMediaExamKey] = React.useState('');
  const [mediaLimit, setMediaLimit] = React.useState('20');
  const [resumeSpiderKey, setResumeSpiderKey] = React.useState<AllowedSpiderKey>('cebraspe');
  const [resumeAll, setResumeAll] = React.useState(false);

  const [submitting, setSubmitting] = React.useState(false);
  const [standbySubmitting, setStandbySubmitting] = React.useState(false);
  const [reprocessSubmitting, setReprocessSubmitting] = React.useState(false);
  const [catalogSubmitting, setCatalogSubmitting] = React.useState(false);
  const [dropzoneSubmitting, setDropzoneSubmitting] = React.useState(false);
  const [standbyDryAi, setStandbyDryAi] = React.useState(false);
  const [cancelling, setCancelling] = React.useState(false);
  const [resumingKey, setResumingKey] = React.useState<string | null>(null);
  const [exceptionTab, setExceptionTab] = React.useState<'review' | 'dlq'>('review');

  const pinRunDetail = React.useCallback(async (runId: string) => {
    try {
      const resp = await fetch(`/api/admin/ingestor/runs/${runId}`, { cache: 'no-store' });
      const json = (await resp.json()) as {
        ok?: boolean;
        data?: IngestorRemoteRunDetailDto;
      };
      if (resp.ok && json.ok && json.data) {
        setInspectedRun(json.data);
      }
    } catch {
      // Silencioso — usuario ainda pode abrir manualmente pelo historico
    }
  }, []);

  const fetchControlState = React.useCallback(async (opts?: { manual?: boolean; signal?: AbortSignal }) => {
    if (opts?.manual) setRefreshing(true);
    try {
      const resp = await fetch('/api/admin/ingestor/state?limit=15', {
        cache: 'no-store',
        signal: opts?.signal,
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        data?: IngestorControlStateDto;
        error?: string;
      };
      if (!resp.ok || !json.ok || !json.data) {
        throw new Error(json.error || 'Falha ao consultar estado do ingestor remoto.');
      }
      const nextData = json.data;
      setState(nextData);
      setErrorMsg(null);

      if (nextData.activeRun) {
        lastActiveRunIdRef.current = nextData.activeRun.id;
      } else if (lastActiveRunIdRef.current) {
        // Execucao ativa acabou de finalizar -> fixa automaticamente o log final no terminal
        const finishedId = lastActiveRunIdRef.current;
        lastActiveRunIdRef.current = null;
        autoPinnedRunIdRef.current = finishedId;
        void pinRunDetail(finishedId);
      }
    } catch (err) {
      if (opts?.signal?.aborted) return;
      const msg = err instanceof Error ? err.message : 'Erro ao consultar ingestor remoto.';
      setErrorMsg(msg);
    } finally {
      if (!opts?.signal?.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [pinRunDetail]);

  // Carga inicial + polling adaptativo (3s ativo / 15s ocioso, pausado em aba oculta)
  const hasActiveRun = Boolean(state?.activeRun && isActiveStatus(state.activeRun.status));

  React.useEffect(() => {
    const controller = new AbortController();
    fetch('/api/admin/ingestor/state?limit=15', {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (resp) => {
        const json = (await resp.json()) as {
          ok?: boolean;
          data?: IngestorControlStateDto;
          error?: string;
        };
        if (!resp.ok || !json.ok || !json.data) {
          throw new Error(json.error || 'Falha ao consultar estado do ingestor remoto.');
        }
        if (!controller.signal.aborted) {
          const nextData = json.data;
          setState(nextData);
          setErrorMsg(null);
          if (nextData.activeRun) {
            lastActiveRunIdRef.current = nextData.activeRun.id;
          } else if (!autoPinnedRunIdRef.current && nextData.recentRuns.length > 0) {
            const latestId = nextData.recentRuns[0]!.id;
            autoPinnedRunIdRef.current = latestId;
            void pinRunDetail(latestId);
          }
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setErrorMsg(
          err instanceof Error ? err.message : 'Erro ao consultar ingestor remoto.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [pinRunDetail]);

  React.useEffect(() => {
    const intervalMs = hasActiveRun ? ACTIVE_POLL_MS : IDLE_POLL_MS;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void fetchControlState();
    }, intervalMs);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchControlState();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [hasActiveRun, fetchControlState]);

  const displayedRun = inspectedRun ?? state?.activeRun ?? null;
  const displayedLogTail = displayedRun?.logTail ?? '';

  React.useEffect(() => {
    if (!autoScroll) return;
    const node = terminalRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [displayedLogTail, autoScroll, displayedRun?.id]);

  const enqueueCommand = React.useCallback(
    async (payload: { command: IngestorRemoteCommand; args: Record<string, unknown> }, okText: string) => {
      setErrorMsg(null);
      setFeedbackMsg(null);
      const resp = await fetch('/api/admin/ingestor/runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        data?: IngestorRemoteRunDetailDto;
        error?: string;
      };
      if (!resp.ok || !json.ok || !json.data) {
        throw new Error(json.error || 'Não foi possível enfileirar o comando.');
      }
      setInspectedRun(null);
      setFeedbackMsg(okText);
      await fetchControlState();
    },
    [fetchControlState],
  );

  const handleLaunchSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      let args: Record<string, unknown> = {};
      if (selectedCommand === 'MARATHON_COLLECT') {
        args = {
          maxDurationMinutes: marathonDurationMinutes,
          batchMaxExams: Math.min(25, Math.max(1, Number(marathonBatchMaxExams) || 10)),
          batchTimeoutMinutes: Math.min(45, Math.max(5, Number(marathonBatchTimeoutMinutes) || 20)),
          cooldownSeconds: Math.min(300, Math.max(10, Number(marathonCooldownSeconds) || 60)),
          maxConsecutiveEmptyBatches: Math.min(10, Math.max(1, Number(marathonMaxEmptyBatches) || 3)),
          minFreeDiskGb: Math.min(50, Math.max(1, Number(marathonMinDiskGb) || 5)),
          ...(selectedBoards.length > 0 ? { boards: selectedBoards } : {}),
          ...(sinceYear.trim() ? { since: Number(sinceYear.trim()) } : {}),
          discoverLimit: Math.min(100, Math.max(1, Number(marathonDiscoverLimit) || 30)),
          maxAiCallsPerBatch: marathonDryAi
            ? 0
            : Math.min(100, Math.max(0, Number(marathonMaxAiPerBatch) || 0)),
          dryAi: marathonDryAi,
          autoPublish: marathonAutoPublish,
          promoteMedia: marathonPromoteMedia,
          dryRun: marathonDryRun,
        };
      } else if (selectedCommand === 'RUN_CYCLE') {
        args = {
          ...(selectedBoards.length > 0 ? { boards: selectedBoards } : {}),
          ...(sinceYear.trim() ? { since: Number(sinceYear.trim()) } : {}),
          ...(discoverLimit.trim() ? { discoverLimit: Number(discoverLimit.trim()) } : {}),
          maxExams: Number(maxExams) || 10,
          maxAiCalls: Number(maxAiCalls) || 0,
          autoPublish,
          promoteMedia,
          dryRun,
          dryAi,
        };
      } else if (selectedCommand === 'SPIDER_CANARY') {
        args = {
          ...(selectedBoards.length > 0 ? { boards: selectedBoards } : {}),
          live: canaryLive,
          autoPause: canaryAutoPause,
        };
      } else if (selectedCommand === 'PROMOTE_MEDIA') {
        args = {
          ...(mediaExamKey.trim() ? { examKey: mediaExamKey.trim() } : {}),
          limit: Number(mediaLimit) || 20,
          dryRun,
        };
      } else if (selectedCommand === 'RECONCILE_TAXONOMY') {
        args = { dryRun };
      } else if (selectedCommand === 'SPIDER_RESUME') {
        args = resumeAll ? { all: true } : { spiderKey: resumeSpiderKey, all: false };
      }

      await enqueueCommand(
        { command: selectedCommand, args },
        `Comando "${COMMAND_META[selectedCommand].label}" enviado para a fila do worker.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao enviar comando.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleProcessStandby = React.useCallback(async () => {
    setStandbySubmitting(true);
    try {
      await enqueueCommand(
        {
          command: 'PROCESS_STANDBY',
          args: {
            limitExams: 50,
            maxAiCalls: standbyDryAi ? 0 : 40,
            dryAi: standbyDryAi,
            autoPublish: true,
            promoteMedia: false,
            qualityGate: true,
          },
        },
        'Processamento e publicação das provas em stand-by enviado para a fila do worker.',
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao iniciar processamento das provas em stand-by.',
      );
    } finally {
      setStandbySubmitting(false);
    }
  }, [enqueueCommand, standbyDryAi]);

  const handleReprocessReview = React.useCallback(async () => {
    setReprocessSubmitting(true);
    try {
      await enqueueCommand(
        {
          command: 'REPROCESS_REVIEW',
          args: {
            includeFailed: true,
            limitExams: 20,
            maxAiCalls: 40,
            dryAi: false,
            autoPublish: true,
            promoteMedia: false,
          },
        },
        'Reprocessamento das provas retidas (Revisão/DLQ) enviado para a fila do worker.',
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao iniciar reprocessamento das provas retidas.',
      );
    } finally {
      setReprocessSubmitting(false);
    }
  }, [enqueueCommand]);

  const handleCatalogLinks = React.useCallback(
    async (boards: AllowedSpiderKey[], includePciFallback: boolean) => {
      setCatalogSubmitting(true);
      try {
        await enqueueCommand(
          {
            command: 'CATALOG_LINKS',
            args: {
              boards,
              since: 2018,
              limit: 25,
              includePciFallback,
            },
          },
          'Catalogação de links para download manual enviada para a fila do worker.',
        );
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Erro ao catalogar links para download manual.',
        );
      } finally {
        setCatalogSubmitting(false);
      }
    },
    [enqueueCommand],
  );

  const handleScanDropzone = React.useCallback(async () => {
    setDropzoneSubmitting(true);
    try {
      await enqueueCommand(
        {
          command: 'SCAN_DROPZONE',
          args: { move: true },
        },
        'Escaneamento da pasta dropzone enviado para a fila do worker.',
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao escanear a pasta dropzone.',
      );
    } finally {
      setDropzoneSubmitting(false);
    }
  }, [enqueueCommand]);

  const handleSnapshotSync = React.useCallback(async () => {
    setSubmitting(true);
    try {
      await enqueueCommand(
        { command: 'REPORT_SNAPSHOT', args: {} },
        'Solicitação de sincronização do snapshot enviada ao worker.',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao solicitar snapshot.');
    } finally {
      setSubmitting(false);
    }
  }, [enqueueCommand]);

  const handleResumeSpider = React.useCallback(
    async (spiderKey: AllowedSpiderKey) => {
      setResumingKey(spiderKey);
      try {
        await enqueueCommand(
          { command: 'SPIDER_RESUME', args: { spiderKey, all: false } },
          `Comando de reativação enviado para o spider "${SPIDER_LABELS[spiderKey].label}".`,
        );
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Erro ao reativar spider.');
      } finally {
        setResumingKey(null);
      }
    },
    [enqueueCommand],
  );

  const handleResumeAllPaused = React.useCallback(async () => {
    setResumingKey('__ALL__');
    try {
      await enqueueCommand(
        { command: 'SPIDER_RESUME', args: { all: true } },
        'Comando enviado para reativar todos os spiders pausados/degradados.',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao reativar spiders.');
    } finally {
      setResumingKey(null);
    }
  }, [enqueueCommand]);

  const handleCancelActiveRun = React.useCallback(async () => {
    const activeId = state?.activeRun?.id;
    if (!activeId) return;
    setCancelling(true);
    setErrorMsg(null);
    try {
      const resp = await fetch(`/api/admin/ingestor/runs/${activeId}/cancel`, {
        method: 'POST',
      });
      const json = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || 'Falha ao cancelar execução.');
      }
      setFeedbackMsg('Cancelamento solicitado. O worker encerrará o processo no próximo ciclo (~3s).');
      await fetchControlState();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao cancelar execução.');
    } finally {
      setCancelling(false);
    }
  }, [state?.activeRun?.id, fetchControlState]);

  const handleSelectHistoryRun = React.useCallback(async (runId: string) => {
    if (state?.activeRun?.id === runId) {
      setInspectedRun(null);
      return;
    }
    setLoadingRunId(runId);
    setErrorMsg(null);
    try {
      const resp = await fetch(`/api/admin/ingestor/runs/${runId}`, { cache: 'no-store' });
      const json = (await resp.json()) as {
        ok?: boolean;
        data?: IngestorRemoteRunDetailDto;
        error?: string;
      };
      if (!resp.ok || !json.ok || !json.data) {
        throw new Error(json.error || 'Falha ao carregar log da execução.');
      }
      setInspectedRun(json.data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao carregar log.');
    } finally {
      setLoadingRunId(null);
    }
  }, [state?.activeRun?.id]);

  const handleCopyLog = React.useCallback(async () => {
    if (!displayedLogTail) return;
    try {
      await navigator.clipboard.writeText(displayedLogTail);
      setCopiedLog(true);
      window.setTimeout(() => setCopiedLog(false), 1800);
    } catch {
      setCopiedLog(false);
    }
  }, [displayedLogTail]);

  const toggleBoard = React.useCallback((key: AllowedSpiderKey) => {
    setSelectedBoards((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
  }, []);

  const filteredLogLines = React.useMemo(() => {
    if (!displayedLogTail) return [];
    const lines = displayedLogTail.replace(/\r\n/g, '\n').split('\n');
    const query = logFilter.trim().toLowerCase();
    const out = query ? lines.filter((line) => line.toLowerCase().includes(query)) : lines;
    return out;
  }, [displayedLogTail, logFilter]);

  const snapshot = React.useMemo(
    () => parseOperationalSnapshot(state?.worker?.lastReportJson),
    [state?.worker?.lastReportJson],
  );

  const workerStatus: IngestorWorkerStatus | 'NOT_CONNECTED' = state?.worker?.status ?? 'NOT_CONNECTED';
  const workerBadge = getWorkerBadge(workerStatus);
  const commandsBlocked =
    hasActiveRun ||
    submitting ||
    standbySubmitting ||
    reprocessSubmitting ||
    catalogSubmitting ||
    dropzoneSubmitting;
  const activeRunBadge = displayedRun ? getRunStatusBadge(displayedRun.status) : null;

  // Só exibe "Processadas" após o processamento stand-by/reprocessamento ter sido iniciado
  const activeRun = state?.activeRun ?? null;
  const standbyProgress = React.useMemo(() => {
    if (
      displayedRun?.command === 'PROCESS_STANDBY' ||
      displayedRun?.command === 'REPROCESS_REVIEW'
    ) {
      return parseStandbyProgress(displayedRun.summaryJson);
    }
    if (
      activeRun?.command === 'PROCESS_STANDBY' ||
      activeRun?.command === 'REPROCESS_REVIEW'
    ) {
      return parseStandbyProgress(activeRun.summaryJson);
    }
    return null;
  }, [displayedRun, activeRun]);

  const standbyActionCount = snapshot
    ? snapshot.standbyTotal + snapshot.readyToPublish
    : 0;
  const standbyRunActive = Boolean(
    (activeRun?.command === 'PROCESS_STANDBY' || activeRun?.command === 'REPROCESS_REVIEW') &&
      isActiveStatus(activeRun.status),
  );
  const showStandbyProcessed = standbyRunActive || standbyProgress !== null;

  return (
    <div className="space-y-6">
      {/* Barra de Status do Worker Local */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
                <Server className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
                Controle Remoto do Local Ingestor
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${workerBadge.className}`}
              >
                {workerBadge.icon}
                {workerBadge.label}
              </span>
            </div>

            {state?.worker ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)] tabular-nums">
                <span>
                  PC: <strong className="text-[var(--text-primary)]">{state.worker.hostname}</strong>
                </span>
                <span>
                  Heartbeat: <strong className="text-[var(--text-primary)]">{formatRelativeTimePtBr(state.worker.lastHeartbeatAt)}</strong>
                </span>
                {state.worker.appVersion ? <span>Versão: {state.worker.appVersion}</span> : null}
                {snapshot ? (
                  <span>
                    IA hoje (PC):{' '}
                    <strong className={snapshot.todayCircuitOpen ? 'text-rose-600 dark:text-rose-300' : 'text-[var(--text-primary)]'}>
                      {snapshot.todayRequestsUsed} req{snapshot.todayCircuitOpen ? ' (Circuit Aberto)' : ''}
                    </strong>
                  </span>
                ) : null}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-secondary)]">
                {loading
                  ? 'Verificando conexão com o daemon local...'
                  : 'Nenhum worker conectado ainda. Clique em "? Ajuda" para iniciar o daemon no seu PC.'}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <LoadingButton
              type="button"
              variant="secondary"
              size="sm"
              loading={submitting && !hasActiveRun}
              disabled={commandsBlocked}
              loadingText="Solicitando..."
              onClick={() => void handleSnapshotSync()}
            >
              <Activity className="h-3.5 w-3.5" aria-hidden="true" />
              Sincronizar Snapshot
            </LoadingButton>
            <LoadingButton
              type="button"
              variant="secondary"
              size="sm"
              loading={refreshing}
              loadingText="Atualizando..."
              onClick={() => void fetchControlState({ manual: true })}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Atualizar
            </LoadingButton>
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
            >
              <HelpCircle className="h-3.5 w-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
              Ajuda
            </button>
          </div>
        </div>

        {workerStatus === 'OFFLINE' || workerStatus === 'NOT_CONNECTED' ? (
          <div className="mt-3 flex items-start gap-2 rounded-[var(--radius-md)] border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              Comandos disparados agora ficam em <strong>Na fila (PENDING)</strong> e começam
              automaticamente assim que o daemon local voltar a ficar <strong>Online</strong>.
            </span>
          </div>
        ) : null}

        {state?.staleRunsExpired ? (
          <div className="mt-2 rounded-[var(--radius-md)] border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
            {state.staleRunsExpired} execução(ões) antiga(s) sem heartbeat foram marcadas como{' '}
            <strong>Expirada (TIMED_OUT)</strong>.
          </div>
        ) : null}

        {errorMsg ? (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2 rounded-[var(--radius-md)] border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:border-rose-400/30 dark:bg-rose-500/15 dark:text-rose-300"
          >
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        ) : null}

        {feedbackMsg ? (
          <div
            role="status"
            className="mt-3 rounded-[var(--radius-md)] border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-200"
          >
            {feedbackMsg}
          </div>
        ) : null}
      </section>

      {/* Card Dedicado: Provas em Stand-by (Baixadas no PC) */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                <Layers className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
                Provas em Stand-by (Baixadas no PC)
              </h3>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
                  snapshot && standbyActionCount > 0
                    ? 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:border-sky-400/30 dark:bg-sky-500/15 dark:text-sky-300'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                {snapshot ? `${snapshot.standbyTotal} em stand-by` : 'Aguardando snapshot'}
              </span>
              {snapshot && snapshot.readyToPublish > 0 ? (
                <span className="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 tabular-nums dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                  {snapshot.readyToPublish} pronta(s) p/ publicar
                </span>
              ) : null}
            </div>

            <p className="text-xs text-[var(--text-secondary)] tabular-nums">
              {snapshot ? (
                <>
                  Apenas baixadas (<strong className="text-[var(--text-primary)]">{snapshot.standbyDownloaded}</strong>)
                  {snapshot.standbyInProgress > 0 ? (
                    <>
                      {' '}· Em andamento (<strong className="text-[var(--text-primary)]">{snapshot.standbyInProgress}</strong>)
                    </>
                  ) : null}
                  {snapshot.readyToPublish > 0 ? (
                    <>
                      {' '}· Prontas para publicar (<strong className="text-[var(--text-primary)]">{snapshot.readyToPublish}</strong>)
                    </>
                  ) : null}
                  . Este botão processa apenas a fila local já baixada e publica no GitOps, sem buscar novas provas.
                </>
              ) : (
                'Clique em "Sincronizar Snapshot" para carregar quantas provas estão baixadas em stand-by no PC.'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={standbyDryAi}
                onChange={(e) => setStandbyDryAi(e.target.checked)}
                disabled={standbySubmitting || standbyRunActive}
                className="h-3.5 w-3.5 accent-[var(--brand-primary)]"
              />
              Sem IA (0 Gemini)
            </label>

            <LoadingButton
              type="button"
              variant="primary"
              loading={standbySubmitting}
              disabled={commandsBlocked || !snapshot || standbyActionCount === 0}
              loadingText="Enviando..."
              onClick={() => void handleProcessStandby()}
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Processar e Publicar
            </LoadingButton>
          </div>
        </div>

        {showStandbyProcessed ? (
          <div className="mt-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--text-primary)]">
                {standbyProgress
                  ? STANDBY_PHASE_LABELS[standbyProgress.phase]
                  : 'Iniciando processamento'}
                {standbyProgress?.currentExamKey ? (
                  <span className="ml-2 font-mono text-[11px] font-normal text-[var(--text-secondary)]">
                    {standbyProgress.currentExamKey}
                  </span>
                ) : null}
              </span>
              <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                Processadas:{' '}
                {standbyProgress
                  ? `${standbyProgress.processedCount} / ${standbyProgress.totalQueued}`
                  : '0'}
              </span>
            </div>

            {standbyProgress && standbyProgress.totalQueued > 0 ? (
              <div
                role="progressbar"
                aria-valuenow={standbyProgress.processedCount}
                aria-valuemin={0}
                aria-valuemax={standbyProgress.totalQueued}
                aria-label="Progresso de processamento das provas em stand-by"
                className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface-solid)]"
              >
                <div
                  className="h-full rounded-full bg-[var(--brand-primary)] transition-[width] duration-300"
                  style={{ width: `${standbyProgress.progressPct}%` }}
                />
              </div>
            ) : null}

            {standbyProgress ? (
              <div className="mt-2.5 flex flex-wrap gap-2 text-[11px] tabular-nums">
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                  Publicadas: {standbyProgress.publishedCount}
                </span>
                <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-medium text-sky-700 dark:border-sky-400/30 dark:bg-sky-500/15 dark:text-sky-300">
                  Prontas: {standbyProgress.readyToPublishCount}
                </span>
                {standbyProgress.needsReviewCount > 0 ? (
                  <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-medium text-amber-700 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-300">
                    Em revisão: {standbyProgress.needsReviewCount}
                  </span>
                ) : null}
                {standbyProgress.failedCount > 0 ? (
                  <span className="rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 font-medium text-rose-700 dark:border-rose-400/30 dark:bg-rose-500/15 dark:text-rose-300">
                    Falhas: {standbyProgress.failedCount}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Lancador de Comandos + Terminal ao Vivo */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Lancador */}
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm lg:col-span-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <Play className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
            Executar comando no PC
          </h3>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Escolha uma ação da whitelist segura (apenas 1 execução ativa por vez).
          </p>

          <form onSubmit={(e) => void handleLaunchSubmit(e)} className="mt-4 space-y-4">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Selecionar comando">
              {LAUNCHABLE_COMMANDS.map((cmd) => {
                const active = selectedCommand === cmd;
                return (
                  <button
                    key={cmd}
                    type="button"
                    onClick={() => setSelectedCommand(cmd)}
                    className={`rounded-[var(--radius-md)] border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none ${
                      active
                        ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white shadow-sm'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {COMMAND_META[cmd].shortLabel}
                  </button>
                );
              })}
            </div>

            <p className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]">
              <strong className="text-[var(--text-primary)]">
                {COMMAND_META[selectedCommand].label}:
              </strong>{' '}
              {COMMAND_META[selectedCommand].description}
            </p>

            {/* Campos por comando */}
            {selectedCommand === 'MARATHON_COLLECT' ? (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-[var(--text-secondary)]">
                    Duração máxima da maratona
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {MARATHON_DURATION_PRESETS.map((preset) => {
                      const active = marathonDurationMinutes === preset.minutes;
                      return (
                        <button
                          key={preset.minutes}
                          type="button"
                          onClick={() => setMarathonDurationMinutes(preset.minutes)}
                          aria-pressed={active}
                          className={`rounded-[var(--radius-sm)] border px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors ${
                            active
                              ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/15 text-[var(--brand-primary)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-[var(--text-secondary)]">Provas / lote</span>
                    <input
                      type="number"
                      min={1}
                      max={25}
                      value={marathonBatchMaxExams}
                      onChange={(e) => setMarathonBatchMaxExams(e.target.value)}
                      className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] tabular-nums focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-[var(--text-secondary)]">Pausa (seg.)</span>
                    <input
                      type="number"
                      min={10}
                      max={300}
                      value={marathonCooldownSeconds}
                      onChange={(e) => setMarathonCooldownSeconds(e.target.value)}
                      className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] tabular-nums focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-[var(--text-secondary)]">Timeout / lote (min)</span>
                    <input
                      type="number"
                      min={5}
                      max={45}
                      value={marathonBatchTimeoutMinutes}
                      onChange={(e) => setMarathonBatchTimeoutMinutes(e.target.value)}
                      className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] tabular-nums focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-[var(--text-secondary)]">Disco mín. (GB)</span>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={marathonMinDiskGb}
                      onChange={(e) => setMarathonMinDiskGb(e.target.value)}
                      className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] tabular-nums focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-[var(--text-secondary)]">Lotes vazios (parar)</span>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={marathonMaxEmptyBatches}
                      onChange={(e) => setMarathonMaxEmptyBatches(e.target.value)}
                      className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] tabular-nums focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-[var(--text-secondary)]">Limite desc. / lote</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={marathonDiscoverLimit}
                      onChange={(e) => setMarathonDiscoverLimit(e.target.value)}
                      className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] tabular-nums focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                    />
                  </label>
                </div>

                <label className="block space-y-1 text-xs">
                  <span className="font-medium text-[var(--text-secondary)]">Ano mín. (opc.)</span>
                  <input
                    type="number"
                    min={1990}
                    max={2100}
                    placeholder="Ex.: 2018 (vazio = todos)"
                    value={sinceYear}
                    onChange={(e) => setSinceYear(e.target.value)}
                    className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] tabular-nums focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                  />
                </label>

                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-[var(--text-secondary)]">
                    Rodízio de bancas (vazio = todas ativas)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {ALLOWED_SPIDER_KEYS.map((key) => {
                      const checked = selectedBoards.includes(key);
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => toggleBoard(key)}
                          aria-pressed={checked}
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                            checked
                              ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/15 text-[var(--brand-primary)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {SPIDER_LABELS[key].label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs text-[var(--text-primary)]">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={marathonDryAi}
                      onChange={(e) => setMarathonDryAi(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--brand-primary)]"
                    />
                    Coleta bruta (0 IA)
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={marathonAutoPublish}
                      onChange={(e) => setMarathonAutoPublish(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--brand-primary)]"
                    />
                    Auto-publicar GitOps
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={marathonPromoteMedia}
                      onChange={(e) => setMarathonPromoteMedia(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--brand-primary)]"
                    />
                    Promover R2
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={marathonDryRun}
                      onChange={(e) => setMarathonDryRun(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--brand-primary)]"
                    />
                    Dry-run (simular)
                  </label>
                </div>

                {!marathonDryAi ? (
                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-[var(--text-secondary)]">Teto IA por lote</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={marathonMaxAiPerBatch}
                      onChange={(e) => setMarathonMaxAiPerBatch(e.target.value)}
                      className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] tabular-nums focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                    />
                  </label>
                ) : (
                  <p className="rounded-[var(--radius-sm)] border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-500/10 dark:text-emerald-200">
                    Padrão recomendado: <strong>0 chamadas ao Gemini</strong> e{' '}
                    <strong>{marathonAutoPublish ? 'publicando no site' : 'salvando só no PC'}</strong> para classificar depois em IA externa.
                  </p>
                )}
              </div>
            ) : null}

            {selectedCommand === 'RUN_CYCLE' ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-[var(--text-secondary)]">Máx. provas</span>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={maxExams}
                      onChange={(e) => setMaxExams(e.target.value)}
                      className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] tabular-nums focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-[var(--text-secondary)]">Teto IA</span>
                    <input
                      type="number"
                      min={0}
                      max={150}
                      value={maxAiCalls}
                      onChange={(e) => setMaxAiCalls(e.target.value)}
                      className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] tabular-nums focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-[var(--text-secondary)]">Ano mín. (opc.)</span>
                    <input
                      type="number"
                      min={1990}
                      max={2100}
                      placeholder="Ex.: 2020"
                      value={sinceYear}
                      onChange={(e) => setSinceYear(e.target.value)}
                      className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] tabular-nums focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-[var(--text-secondary)]">Limite desc. (opc.)</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      placeholder="Ex.: 20"
                      value={discoverLimit}
                      onChange={(e) => setDiscoverLimit(e.target.value)}
                      className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] tabular-nums focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                    />
                  </label>
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-[var(--text-secondary)]">
                    Bancas (vazio = todas ativas)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {ALLOWED_SPIDER_KEYS.map((key) => {
                      const checked = selectedBoards.includes(key);
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => toggleBoard(key)}
                          aria-pressed={checked}
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                            checked
                              ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/15 text-[var(--brand-primary)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {SPIDER_LABELS[key].label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs text-[var(--text-primary)]">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={autoPublish}
                      onChange={(e) => setAutoPublish(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--brand-primary)]"
                    />
                    Auto-publicar GitOps
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={promoteMedia}
                      onChange={(e) => setPromoteMedia(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--brand-primary)]"
                    />
                    Promover R2
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={dryRun}
                      onChange={(e) => setDryRun(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--brand-primary)]"
                    />
                    Dry-run (simular)
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={dryAi}
                      onChange={(e) => setDryAi(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--brand-primary)]"
                    />
                    Dry-AI (sem Gemini)
                  </label>
                </div>
              </div>
            ) : null}

            {selectedCommand === 'SPIDER_CANARY' ? (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {ALLOWED_SPIDER_KEYS.map((key) => {
                    const checked = selectedBoards.includes(key);
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => toggleBoard(key)}
                        aria-pressed={checked}
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          checked
                            ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/15 text-[var(--brand-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {SPIDER_LABELS[key].label}
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap gap-4 text-xs text-[var(--text-primary)]">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={canaryLive}
                      onChange={(e) => setCanaryLive(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--brand-primary)]"
                    />
                    Testar ao vivo (Live)
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={canaryAutoPause}
                      onChange={(e) => setCanaryAutoPause(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--brand-primary)]"
                    />
                    Auto-pausar se falhar
                  </label>
                </div>
              </div>
            ) : null}

            {selectedCommand === 'PROMOTE_MEDIA' ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-[var(--text-secondary)]">Exam Key (opc.)</span>
                    <input
                      type="text"
                      placeholder="cebraspe:2024:..."
                      value={mediaExamKey}
                      onChange={(e) => setMediaExamKey(e.target.value)}
                      className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-[var(--text-secondary)]">Limite provas</span>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={mediaLimit}
                      onChange={(e) => setMediaLimit(e.target.value)}
                      className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] tabular-nums focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                    />
                  </label>
                </div>
                <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    checked={dryRun}
                    onChange={(e) => setDryRun(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[var(--brand-primary)]"
                  />
                  Dry-run (não envia arquivos ao R2)
                </label>
              </div>
            ) : null}

            {selectedCommand === 'RECONCILE_TAXONOMY' ? (
              <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={dryRun}
                  onChange={(e) => setDryRun(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[var(--brand-primary)]"
                />
                Dry-run (apenas simular sem alterar o SQLite)
              </label>
            ) : null}

            {selectedCommand === 'SPIDER_RESUME' ? (
              <div className="space-y-2.5">
                <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    checked={resumeAll}
                    onChange={(e) => setResumeAll(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[var(--brand-primary)]"
                  />
                  Reativar todos os spiders pausados/degradados
                </label>
                {!resumeAll ? (
                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-[var(--text-secondary)]">Spider</span>
                    <select
                      value={resumeSpiderKey}
                      onChange={(e) => setResumeSpiderKey(e.target.value as AllowedSpiderKey)}
                      className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                    >
                      {ALLOWED_SPIDER_KEYS.map((key) => (
                        <option key={key} value={key}>
                          {SPIDER_LABELS[key].label} ({key})
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-col gap-2 pt-1">
              <LoadingButton
                type="submit"
                variant="primary"
                loading={submitting}
                disabled={commandsBlocked}
                loadingText="Enviando comando..."
                className="w-full"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                {selectedCommand === 'MARATHON_COLLECT'
                  ? `Iniciar Maratona (${Math.round(marathonDurationMinutes / 60)}h)`
                  : 'Enviar comando ao worker'}
              </LoadingButton>
              {hasActiveRun ? (
                <p className="text-center text-[11px] text-amber-700 dark:text-amber-300">
                  Já existe uma execução ativa. Aguarde terminar ou cancele no terminal.
                </p>
              ) : null}
            </div>
          </form>
        </section>

        {/* Console / Terminal ao Vivo */}
        <section className="flex min-w-0 flex-col rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                <Terminal className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
                Terminal ao Vivo
              </h3>
              {displayedRun && activeRunBadge ? (
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${activeRunBadge.className}`}
                >
                  {activeRunBadge.icon}
                  {COMMAND_META[displayedRun.command].shortLabel} · {activeRunBadge.label}
                </span>
              ) : null}
              {inspectedRun && state?.activeRun ? (
                <button
                  type="button"
                  onClick={() => setInspectedRun(null)}
                  className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--brand-primary)] hover:underline"
                >
                  Voltar para ativa
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {hasActiveRun && !inspectedRun && state?.activeRun?.status !== 'CANCEL_REQUESTED' ? (
                <LoadingButton
                  type="button"
                  variant="danger"
                  size="sm"
                  loading={cancelling}
                  loadingText="Cancelando..."
                  onClick={() => void handleCancelActiveRun()}
                  className="h-7 text-[11px]"
                >
                  <Square className="h-3 w-3" aria-hidden="true" />
                  Cancelar
                </LoadingButton>
              ) : null}
              <button
                type="button"
                disabled={!displayedLogTail}
                onClick={() => void handleCopyLog()}
                className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:opacity-50"
              >
                {copiedLog ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-500" aria-hidden="true" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" aria-hidden="true" />
                    Copiar
                  </>
                )}
              </button>
            </div>
          </div>

          {(() => {
            const marathon =
              displayedRun?.command === 'MARATHON_COLLECT'
                ? parseMarathonProgress(displayedRun.summaryJson)
                : null;
            if (!marathon) return null;
            const stopLabel = marathon.stopReason
              ? (MARATHON_STOP_REASON_LABELS[marathon.stopReason] ?? marathon.stopReason)
              : null;
            const boardLabel = marathon.currentBoard
              ? (SPIDER_LABELS[marathon.currentBoard as AllowedSpiderKey]?.label ?? marathon.currentBoard)
              : '—';
            return (
              <div className="mt-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[var(--text-primary)]">
                    Progresso da Maratona · {MARATHON_PHASE_LABELS[marathon.phase]}
                  </span>
                  <span className="font-medium text-[var(--text-secondary)] tabular-nums">
                    {formatElapsedHm(marathon.elapsedSeconds)} / {formatElapsedHm(marathon.maxDurationSeconds)} ({Math.round(marathon.progressPct)}%)
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={Math.round(marathon.progressPct)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Progresso temporal da Maratona"
                  className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface-solid)]"
                >
                  <div
                    className="h-full rounded-full bg-[var(--brand-primary)] transition-[width] duration-300"
                    style={{ width: `${marathon.progressPct}%` }}
                  />
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-2 text-[11px] tabular-nums sm:grid-cols-4">
                  <div>
                    <span className="block text-[var(--text-secondary)]">Lote atual</span>
                    <strong className="text-[var(--text-primary)]">
                      #{marathon.currentBatch || marathon.batchesCompleted} · {boardLabel}
                    </strong>
                  </div>
                  <div>
                    <span className="block text-[var(--text-secondary)]">Restante</span>
                    <strong className="text-[var(--text-primary)]">
                      {marathon.phase === 'COOLDOWN' && marathon.nextBatchInSeconds !== null
                        ? `${formatElapsedHm(marathon.remainingSeconds)} (pausa ${marathon.nextBatchInSeconds}s)`
                        : formatElapsedHm(marathon.remainingSeconds)}
                    </strong>
                  </div>
                  <div>
                    <span className="block text-[var(--text-secondary)]">Coletado</span>
                    <strong className="text-[var(--text-primary)]">
                      {marathon.examsProcessed} prova(s) · +{marathon.questionsExtracted} q.
                    </strong>
                  </div>
                  <div>
                    <span className="block text-[var(--text-secondary)]">Disco livre</span>
                    <strong className="text-[var(--text-primary)]">
                      {marathon.freeDiskGb !== null
                        ? `${marathon.freeDiskGb.toFixed(1).replace('.', ',')} GB`
                        : '—'}
                    </strong>
                  </div>
                </div>
                {stopLabel ? (
                  <p className="mt-2 text-[11px] text-[var(--text-secondary)]">
                    Motivo de encerramento: <strong className="text-[var(--text-primary)]">{stopLabel}</strong>
                  </p>
                ) : null}
              </div>
            );
          })()}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="relative min-w-[180px] flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={logFilter}
                onChange={(e) => setLogFilter(e.target.value)}
                placeholder="Filtrar linhas do log..."
                aria-label="Filtrar linhas do log"
                className="h-8 w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] pr-2.5 pl-8 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
              />
            </div>

            <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={autoScroll}
                onChange={(e) => setAutoScroll(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--brand-primary)]"
              />
              Auto-scroll
            </label>
          </div>

          {displayedRun ? (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-secondary)] tabular-nums">
              <span>Início: {formatDateTimeShortPtBr(displayedRun.startedAt ?? displayedRun.createdAt)}</span>
              <span>Duração: {formatDurationMs(displayedRun.startedAt, displayedRun.finishedAt)}</span>
              {displayedRun.exitCode !== null ? <span>Exit: {displayedRun.exitCode}</span> : null}
              {displayedRun.logTruncated ? (
                <span className="text-amber-600 dark:text-amber-300">
                  Buffer truncado (últimos 64 KB)
                </span>
              ) : null}
            </div>
          ) : null}

          <div
            ref={terminalRef}
            className="scroll-stable mt-3 h-[340px] w-full overflow-y-auto rounded-[var(--radius-md)] border border-slate-700/70 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed"
            role="log"
            aria-live={hasActiveRun && !inspectedRun ? 'polite' : 'off'}
            aria-label="Saída do terminal do Local Ingestor"
          >
            {!displayedRun ? (
              <p className="text-slate-400">
                Nenhuma execução selecionada. Envie um comando ao lado ou clique em &ldquo;Ver log&rdquo; no
                histórico abaixo.
              </p>
            ) : filteredLogLines.length === 0 ? (
              <p className="text-slate-400">
                {displayedLogTail
                  ? 'Nenhuma linha corresponde ao filtro atual.'
                  : displayedRun.status === 'PENDING'
                    ? 'Aguardando o worker do seu PC buscar este comando na fila...'
                    : 'Sem linhas de log registradas para esta execução.'}
              </p>
            ) : (
              filteredLogLines.map((line, idx) => (
                <div
                  key={`${displayedRun.id}-${idx}`}
                  className={`whitespace-pre-wrap break-words ${getLogToneClass(classifyLogLine(line))}`}
                >
                  {line || ' '}
                </div>
              ))
            )}
          </div>

          {displayedRun?.errorMessage ? (
            <div className="mt-2 rounded-[var(--radius-md)] border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              <strong>Erro:</strong> {displayedRun.errorMessage}
            </div>
          ) : null}
        </section>
      </div>

      {/* Grade dos 10 Spiders */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <Activity className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
              Saúde dos 10 Spiders (SQLite Local)
            </h3>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Espelhamento do último snapshot enviado pelo worker (auto-pausa após 2 falhas consecutivas).
            </p>
          </div>
          {snapshot && snapshot.pausedOrDegradedCount > 0 ? (
            <LoadingButton
              type="button"
              variant="secondary"
              size="sm"
              loading={resumingKey === '__ALL__'}
              disabled={commandsBlocked || (resumingKey !== null && resumingKey !== '__ALL__')}
              loadingText="Reativando..."
              onClick={() => void handleResumeAllPaused()}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reativar pausados ({snapshot.pausedOrDegradedCount})
            </LoadingButton>
          ) : null}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {(snapshot?.spiders ??
            ALLOWED_SPIDER_KEYS.map((spiderKey) => ({
              spiderKey,
              board: SPIDER_LABELS[spiderKey].label.toUpperCase(),
              tier: SPIDER_LABELS[spiderKey].tier,
              status: 'UNKNOWN' as const,
              consecutiveFailures: 0,
              lastCheckedAt: null,
              lastSuccessAt: null,
              lastError: null,
              pausedReason: null,
              pausedUntil: null,
            }))
          ).map((spider) => (
            <SpiderHealthCard
              key={spider.spiderKey}
              spider={spider}
              disabled={commandsBlocked}
              resumingKey={resumingKey}
              onResume={handleResumeSpider}
            />
          ))}
        </div>
      </section>

      {/* Resumo de Excecoes do Snapshot Local */}
      {snapshot ? (
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Fila Local & Exceções (Snapshot)
              </h3>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Resumo consolidado do SQLite no PC ({snapshot.totalExams} prova(s) catalogada(s)).
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs tabular-nums">
              <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-2.5 py-1 font-medium text-[var(--text-primary)]">
                Revisão: {snapshot.needsReviewExams.length}
              </span>
              <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-2.5 py-1 font-medium text-[var(--text-primary)]">
                DLQ: {snapshot.dlqExams.length}
              </span>
              <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-2.5 py-1 font-medium text-[var(--text-primary)]">
                Quarentena WebP: {snapshot.quarantinedQuestions}
              </span>
              <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-2.5 py-1 font-medium text-[var(--text-primary)]">
                Taxonomia local: {snapshot.pendingTaxonomySuggestions}
              </span>
              {snapshot.needsReviewExams.length + snapshot.dlqExams.length > 0 ? (
                <LoadingButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  loading={reprocessSubmitting}
                  disabled={commandsBlocked}
                  loadingText="Enviando..."
                  onClick={() => void handleReprocessReview()}
                  className="h-7 text-[11px]"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  Reprocessar Retidas ({snapshot.needsReviewExams.length + snapshot.dlqExams.length})
                </LoadingButton>
              ) : null}
            </div>
          </div>

          <div className="mt-4 flex gap-2 border-b border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => setExceptionTab('review')}
              className={`border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
                exceptionTab === 'review'
                  ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Em revisão ({snapshot.needsReviewExams.length})
            </button>
            <button
              type="button"
              onClick={() => setExceptionTab('dlq')}
              className={`border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
                exceptionTab === 'dlq'
                  ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              DLQ / Falhas ({snapshot.dlqExams.length})
            </button>
          </div>

          {exceptionTab === 'review' ? (
            snapshot.needsReviewExams.length === 0 ? (
              <p className="mt-3 text-xs text-[var(--text-secondary)]">
                Nenhuma prova aguardando revisão manual no snapshot atual.
              </p>
            ) : (
              <div className="scroll-stable mt-3 overflow-x-auto">
                <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                      <th className="py-2 pr-3 font-medium">Exam Key</th>
                      <th className="py-2 pr-3 font-medium">Banca</th>
                      <th className="py-2 pr-3 font-medium">Score</th>
                      <th className="py-2 pr-3 font-medium">Figuras</th>
                      <th className="py-2 font-medium">Motivo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {snapshot.needsReviewExams.slice(0, 12).map((row) => (
                      <tr key={row.examKey} className="border-b border-[var(--border-subtle)] last:border-b-0">
                        <td className="py-2 pr-3 font-mono text-[var(--text-primary)]">{row.examKey}</td>
                        <td className="py-2 pr-3 text-[var(--text-secondary)]">{row.board}</td>
                        <td className="py-2 pr-3 text-[var(--text-secondary)] tabular-nums">
                          {row.qualityScore !== null ? `${row.qualityScore}/100` : '—'}
                        </td>
                        <td className="py-2 pr-3 text-[var(--text-secondary)] tabular-nums">
                          {row.quarantinedMediaCount}
                        </td>
                        <td className="max-w-[260px] truncate py-2 text-[var(--text-secondary)]" title={row.errorMessage ?? ''}>
                          {row.errorMessage ?? 'Abaixo do corte AUTO_PUBLISH'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : snapshot.dlqExams.length === 0 ? (
            <p className="mt-3 text-xs text-[var(--text-secondary)]">
              Fila DLQ limpa — nenhuma falha pendente no snapshot atual.
            </p>
          ) : (
            <div className="scroll-stable mt-3 overflow-x-auto">
              <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                    <th className="py-2 pr-3 font-medium">Exam Key</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 pr-3 font-medium">Tentativas</th>
                    <th className="py-2 pr-3 font-medium">Etapa</th>
                    <th className="py-2 font-medium">Erro</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.dlqExams.slice(0, 12).map((row) => (
                    <tr key={row.examKey} className="border-b border-[var(--border-subtle)] last:border-b-0">
                      <td className="py-2 pr-3 font-mono text-[var(--text-primary)]">{row.examKey}</td>
                      <td className="py-2 pr-3 font-semibold text-rose-600 dark:text-rose-300">
                        {row.status}
                      </td>
                      <td className="py-2 pr-3 text-[var(--text-secondary)] tabular-nums">
                        {row.retryCount}
                      </td>
                      <td className="py-2 pr-3 font-mono text-[var(--text-secondary)]">
                        {row.errorStage ?? '—'}
                      </td>
                      <td className="max-w-[260px] truncate py-2 text-[var(--text-secondary)]" title={row.errorMessage ?? ''}>
                        {row.errorMessage ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {/* Catalogo de Links (Download em 1 Clique) & Dropzone */}
      <AdminManualLinksCard
        links={snapshot?.manualLinks ?? []}
        summary={
          snapshot?.manualLinksSummary ?? {
            total: 0,
            directPdf: 0,
            contestPage: 0,
            aggregatorPage: 0,
            downloaded: 0,
            byBoard: {},
          }
        }
        lakeRoot={state?.worker?.lakeRoot ?? null}
        disabled={commandsBlocked}
        catalogSubmitting={catalogSubmitting}
        dropzoneSubmitting={dropzoneSubmitting}
        onCatalogLinks={(boards, includePciFallback) =>
          void handleCatalogLinks(boards, includePciFallback)
        }
        onScanDropzone={() => void handleScanDropzone()}
      />

      {/* Historico de Execucoes Remotas */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          Histórico de Execuções Remotas
        </h3>
        {!state || state.recentRuns.length === 0 ? (
          <p className="mt-3 text-xs text-[var(--text-secondary)]">
            Nenhuma execução remota registrada ainda.
          </p>
        ) : (
          <div className="scroll-stable mt-3 overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)]">
                  <th className="py-2 pr-3">Comando</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Criada em</th>
                  <th className="py-2 pr-3">Duração</th>
                  <th className="py-2 pr-3">Exit</th>
                  <th className="py-2 text-right">Log</th>
                </tr>
              </thead>
              <tbody>
                {state.recentRuns.map((run) => (
                  <RunHistoryRow
                    key={run.id}
                    run={run}
                    isSelected={displayedRun?.id === run.id}
                    loadingRunId={loadingRunId}
                    onSelect={(id) => void handleSelectHistoryRun(id)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {helpOpen ? <IngestorHelpModal open={helpOpen} onClose={() => setHelpOpen(false)} /> : null}
    </div>
  );
}
