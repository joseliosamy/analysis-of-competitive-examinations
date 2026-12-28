import type {
  IngestorRemoteCommand,
  IngestorRemoteRunStatus,
  IngestorWorkerStatus,
} from '@/server/db/schema/ingestor-control';

export const ALLOWED_SPIDER_KEYS = [
  'cebraspe',
  'fgv',
  'fcc',
  'vunesp',
  'cesgranrio',
  'ibfc',
  'aocp',
  'quadrix',
  'pci_public',
  'gov_archive',
] as const;

export type AllowedSpiderKey = (typeof ALLOWED_SPIDER_KEYS)[number];

export interface ParsedSpiderHealth {
  spiderKey: AllowedSpiderKey;
  board: string;
  tier: string;
  status: 'ACTIVE' | 'DEGRADED' | 'PAUSED' | 'UNKNOWN';
  consecutiveFailures: number;
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  pausedReason: string | null;
  pausedUntil: string | null;
}

export interface ParsedExceptionExam {
  examKey: string;
  board: string;
  title: string;
  status: string;
  qualityScore: number | null;
  quarantinedMediaCount: number;
  retryCount: number;
  nextRetryAt: string | null;
  errorStage: string | null;
  errorMessage: string | null;
}

export interface ParsedManualDownloadLink {
  linkKey: string;
  board: string;
  examKey: string;
  title: string;
  year: number | null;
  sourceTier: string;
  sourceName: string;
  linkKind: 'DIRECT_PDF' | 'CONTEST_PAGE' | 'AGGREGATOR_PAGE';
  fileRole: string;
  url: string;
  label: string | null;
  note: string | null;
  downloaded: boolean;
}

export interface ParsedManualLinksSummary {
  total: number;
  directPdf: number;
  contestPage: number;
  aggregatorPage: number;
  downloaded: number;
  byBoard: Record<string, number>;
}

export interface ParsedOperationalSnapshot {
  totalExams: number;
  byStatus: Record<string, number>;
  standbyDownloaded: number;
  standbyInProgress: number;
  readyToPublish: number;
  standbyTotal: number;
  quarantinedQuestions: number;
  pendingTaxonomySuggestions: number;
  lastPublishedAt: string | null;
  todayRequestsUsed: number;
  todayTokensEstimated: number;
  todayCircuitOpen: boolean;
  spiders: ParsedSpiderHealth[];
  pausedOrDegradedCount: number;
  needsReviewExams: ParsedExceptionExam[];
  dlqExams: ParsedExceptionExam[];
  manualLinksSummary: ParsedManualLinksSummary;
  manualLinks: ParsedManualDownloadLink[];
}

export const SPIDER_LABELS: Record<AllowedSpiderKey, { label: string; tier: 'OFFICIAL' | 'AGGREGATOR' }> = {
  cebraspe: { label: 'Cebraspe', tier: 'OFFICIAL' },
  fgv: { label: 'FGV', tier: 'OFFICIAL' },
  fcc: { label: 'FCC', tier: 'OFFICIAL' },
  vunesp: { label: 'VUNESP', tier: 'OFFICIAL' },
  cesgranrio: { label: 'Cesgranrio', tier: 'OFFICIAL' },
  ibfc: { label: 'IBFC', tier: 'OFFICIAL' },
  aocp: { label: 'AOCP', tier: 'OFFICIAL' },
  quadrix: { label: 'Quadrix', tier: 'OFFICIAL' },
  pci_public: { label: 'PCI Concursos', tier: 'AGGREGATOR' },
  gov_archive: { label: 'Arquivo Gov', tier: 'AGGREGATOR' },
};

export const COMMAND_META: Record<
  IngestorRemoteCommand,
  { label: string; shortLabel: string; description: string }
> = {
  RUN_CYCLE: {
    label: 'Executar ciclo completo',
    shortLabel: 'Ciclo',
    description: 'Descobre novas provas, baixa PDFs, extrai, enriquece e valida no Quality Gate.',
  },
  MARATHON_COLLECT: {
    label: 'Maratona contínua',
    shortLabel: 'Maratona',
    description: 'Executa micro-lotes isolados em rodízio por horas com reciclagem de RAM e 0 IA por padrão.',
  },
  PROCESS_STANDBY: {
    label: 'Processar stand-by e publicar',
    shortLabel: 'Stand-by',
    description: 'Extrai, enriquece, valida e publica apenas as provas já baixadas em stand-by no PC.',
  },
  REPROCESS_REVIEW: {
    label: 'Reprocessar retidas (Revisão/DLQ)',
    shortLabel: 'Reprocessar',
    description: 'Re-extrai direto dos PDFs locais as provas em revisão/falha usando o AI Layout Scout e publica as aprovadas.',
  },
  CATALOG_LINKS: {
    label: 'Catalogar links para download manual',
    shortLabel: 'Links',
    description: 'Mapeia PDFs diretos nos sites oficiais das bancas (ou páginas oficiais/PCI quando robots.txt bloqueia PDFs).',
  },
  SCAN_DROPZONE: {
    label: 'Escanear pasta Dropzone',
    shortLabel: 'Dropzone',
    description: 'Detecta e pareia PDFs baixados manualmente em dropzone/ e envia para a fila Stand-by.',
  },
  SPIDER_CANARY: {
    label: 'Testar spiders (Canary)',
    shortLabel: 'Canary',
    description: 'Valida seletores dos spiders e auto-pausa fontes quebradas para isolar falhas.',
  },
  PROMOTE_MEDIA: {
    label: 'Promover figuras para R2',
    shortLabel: 'Mídia R2',
    description: 'Envia recortes WebP em quarentena para o Cloudflare R2 e atualiza o JSON v2.0.',
  },
  RECONCILE_TAXONOMY: {
    label: 'Reconciliar taxonomia',
    shortLabel: 'Taxonomia',
    description: 'Faz auto-merge contra o catálogo canônico e consolida sugestões duplicadas.',
  },
  SPIDER_RESUME: {
    label: 'Reativar spiders',
    shortLabel: 'Reativar',
    description: 'Volta para ACTIVE spiders que foram pausados ou degradados automaticamente.',
  },
  REPORT_SNAPSHOT: {
    label: 'Sincronizar snapshot',
    shortLabel: 'Snapshot',
    description: 'Coleta o estado atual do SQLite local (spiders, fila DLQ e métricas) sem rodar coleta.',
  },
};

export const WORKER_STATUS_LABELS: Record<IngestorWorkerStatus | 'NOT_CONNECTED', string> = {
  ONLINE: 'Online',
  BUSY: 'Executando',
  OFFLINE: 'Offline',
  NOT_CONNECTED: 'Não conectado',
};

export const RUN_STATUS_LABELS: Record<IngestorRemoteRunStatus, string> = {
  PENDING: 'Na fila',
  RUNNING: 'Executando',
  CANCEL_REQUESTED: 'Cancelando...',
  SUCCEEDED: 'Concluída',
  FAILED: 'Falhou',
  CANCELLED: 'Cancelada',
  TIMED_OUT: 'Expirada',
};

function asRecord(val: unknown): Record<string, unknown> | null {
  return val !== null && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function asString(val: unknown): string | null {
  if (typeof val === 'string' && val.trim().length > 0) return val;
  return null;
}

function asNumber(val: unknown, fallback = 0): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function asNullableNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return null;
}

function parseExceptionRow(raw: unknown, defaultStatus: string): ParsedExceptionExam | null {
  const row = asRecord(raw);
  if (!row) return null;
  const examKey = asString(row.exam_key) ?? '—';
  return {
    examKey,
    board: asString(row.board) ?? '—',
    title: asString(row.title_raw) ?? asString(row.title) ?? examKey,
    status: asString(row.status) ?? defaultStatus,
    qualityScore: asNullableNumber(row.quality_score),
    quarantinedMediaCount: asNumber(row.quarantined_media_count, 0),
    retryCount: asNumber(row.retry_count, 0),
    nextRetryAt: asString(row.next_retry_at),
    errorStage: asString(row.error_stage),
    errorMessage: asString(row.error_message),
  };
}

export function parseOperationalSnapshot(
  raw: Record<string, unknown> | null | undefined,
): ParsedOperationalSnapshot | null {
  if (!raw) return null;
  const summary = asRecord(raw.summary);
  if (!summary && !Array.isArray(raw.spider_health)) return null;

  const byStatusRaw = asRecord(summary?.by_status);
  const byStatus: Record<string, number> = {};
  if (byStatusRaw) {
    for (const [k, v] of Object.entries(byStatusRaw)) {
      byStatus[k] = asNumber(v, 0);
    }
  }

  const spiderHealthMap = new Map<string, Record<string, unknown>>();
  if (Array.isArray(raw.spider_health)) {
    for (const entry of raw.spider_health) {
      const rec = asRecord(entry);
      const key = asString(rec?.spider_key)?.toLowerCase();
      if (key && rec) spiderHealthMap.set(key, rec);
    }
  }

  const spiders: ParsedSpiderHealth[] = ALLOWED_SPIDER_KEYS.map((spiderKey) => {
    const rec = spiderHealthMap.get(spiderKey);
    const meta = SPIDER_LABELS[spiderKey];
    const rawStatus = asString(rec?.status)?.toUpperCase();
    const status: ParsedSpiderHealth['status'] =
      rawStatus === 'ACTIVE' || rawStatus === 'DEGRADED' || rawStatus === 'PAUSED'
        ? rawStatus
        : 'UNKNOWN';
    return {
      spiderKey,
      board: asString(rec?.board) ?? meta.label.toUpperCase(),
      tier: asString(rec?.tier) ?? meta.tier,
      status,
      consecutiveFailures: asNumber(rec?.consecutive_failures, 0),
      lastCheckedAt: asString(rec?.last_checked_at),
      lastSuccessAt: asString(rec?.last_success_at),
      lastError: asString(rec?.last_error),
      pausedReason: asString(rec?.paused_reason),
      pausedUntil: asString(rec?.paused_until),
    };
  });

  const pausedOrDegradedCount = spiders.filter(
    (s) => s.status === 'PAUSED' || s.status === 'DEGRADED',
  ).length;

  const needsReviewExams = Array.isArray(raw.needs_review_exams)
    ? raw.needs_review_exams
        .map((r) => parseExceptionRow(r, 'NEEDS_REVIEW'))
        .filter((r): r is ParsedExceptionExam => r !== null)
    : [];

  const dlqExams = Array.isArray(raw.dlq_exams)
    ? raw.dlq_exams
        .map((r) => parseExceptionRow(r, 'FAILED'))
        .filter((r): r is ParsedExceptionExam => r !== null)
    : [];

  const mlSumRaw = asRecord(raw.manual_links_summary);
  const mlByBoardRaw = asRecord(mlSumRaw?.by_board);
  const mlByBoard: Record<string, number> = {};
  if (mlByBoardRaw) {
    for (const [k, v] of Object.entries(mlByBoardRaw)) {
      mlByBoard[k] = asNumber(v, 0);
    }
  }
  const manualLinksSummary: ParsedManualLinksSummary = {
    total: asNumber(mlSumRaw?.total, 0),
    directPdf: asNumber(mlSumRaw?.direct_pdf, 0),
    contestPage: asNumber(mlSumRaw?.contest_page, 0),
    aggregatorPage: asNumber(mlSumRaw?.aggregator_page, 0),
    downloaded: asNumber(mlSumRaw?.downloaded, 0),
    byBoard: mlByBoard,
  };

  const manualLinks: ParsedManualDownloadLink[] = Array.isArray(raw.manual_links)
    ? raw.manual_links
        .map((entry): ParsedManualDownloadLink | null => {
          const rec = asRecord(entry);
          const url = asString(rec?.url);
          const linkKey = asString(rec?.link_key);
          if (!rec || !url || !linkKey) return null;
          const rk = asString(rec.link_kind)?.toUpperCase();
          const linkKind: ParsedManualDownloadLink['linkKind'] =
            rk === 'DIRECT_PDF' || rk === 'CONTEST_PAGE' || rk === 'AGGREGATOR_PAGE'
              ? rk
              : 'CONTEST_PAGE';
          return {
            linkKey,
            board: asString(rec.board) ?? '—',
            examKey: asString(rec.exam_key) ?? '—',
            title: asString(rec.title) ?? url,
            year: asNullableNumber(rec.year),
            sourceTier: asString(rec.source_tier) ?? 'OFFICIAL',
            sourceName: asString(rec.source_name) ?? '',
            linkKind,
            fileRole: asString(rec.file_role) ?? 'CONTEST_PAGE',
            url,
            label: asString(rec.label),
            note: asString(rec.note),
            downloaded: Boolean(rec.downloaded),
          };
        })
        .filter((r): r is ParsedManualDownloadLink => r !== null)
    : [];

  const standbyDownloaded = byStatus.DOWNLOADED ?? 0;
  const standbyInProgress = (byStatus.EXTRACTED ?? 0) + (byStatus.ENRICHED ?? 0);
  const readyToPublish = byStatus.READY_TO_PUBLISH ?? 0;

  return {
    totalExams: asNumber(summary?.total_exams, 0),
    byStatus,
    standbyDownloaded,
    standbyInProgress,
    readyToPublish,
    standbyTotal: standbyDownloaded + standbyInProgress,
    quarantinedQuestions: asNumber(summary?.quarantined_questions, 0),
    pendingTaxonomySuggestions: asNumber(summary?.pending_taxonomy_suggestions, 0),
    lastPublishedAt: asString(summary?.last_published_at),
    todayRequestsUsed: asNumber(summary?.today_requests_used, 0),
    todayTokensEstimated: asNumber(summary?.today_tokens_estimated, 0),
    todayCircuitOpen: Boolean(summary?.today_circuit_open),
    spiders,
    pausedOrDegradedCount,
    needsReviewExams,
    dlqExams,
    manualLinksSummary,
    manualLinks,
  };
}

export function formatRelativeTimePtBr(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return '—';
  const parsed = new Date(iso).getTime();
  if (Number.isNaN(parsed)) return '—';
  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
  if (diffSec < 10) return 'agora mesmo';
  if (diffSec < 60) return `há ${diffSec}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `há ${diffHours}h`;
  const diffDays = Math.floor(diffHours / 24);
  return `há ${diffDays}d`;
}

export function formatDurationMs(startedAt: string | null, finishedAt: string | null, nowMs = Date.now()): string {
  if (!startedAt) return '—';
  const start = new Date(startedAt).getTime();
  if (Number.isNaN(start)) return '—';
  const end = finishedAt ? new Date(finishedAt).getTime() : nowMs;
  if (Number.isNaN(end) || end < start) return '—';
  const totalSec = Math.floor((end - start) / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}m ${sec.toString().padStart(2, '0')}s`;
}

export function formatDateTimeShortPtBr(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export type MarathonPhase =
  | 'RUNNING_BATCH'
  | 'COOLDOWN'
  | 'WAITING_NETWORK'
  | 'STOPPING'
  | 'DONE';

export interface ParsedMarathonProgress {
  batchesCompleted: number;
  currentBatch: number;
  currentBoard: string | null;
  elapsedSeconds: number;
  remainingSeconds: number;
  maxDurationSeconds: number;
  progressPct: number;
  examsProcessed: number;
  questionsExtracted: number;
  emptyBatchesStreak: number;
  freeDiskGb: number | null;
  nextBatchInSeconds: number | null;
  phase: MarathonPhase;
  stopReason: string | null;
}

export const MARATHON_PHASE_LABELS: Record<MarathonPhase, string> = {
  RUNNING_BATCH: 'Executando lote',
  COOLDOWN: 'Em pausa',
  WAITING_NETWORK: 'Aguardando rede',
  STOPPING: 'Encerrando...',
  DONE: 'Concluída',
};

export const MARATHON_STOP_REASON_LABELS: Record<string, string> = {
  DURATION_LIMIT_REACHED: 'Tempo máximo atingido',
  EMPTY_STREAK: 'Sem novas provas disponíveis',
  LOW_DISK_SPACE: 'Espaço em disco abaixo do mínimo',
  ALL_BOARDS_PAUSED: 'Todas as bancas pausadas',
  CANCELLED_BY_ADMIN: 'Cancelada pelo administrador',
};

export function parseMarathonProgress(
  raw: Record<string, unknown> | null | undefined,
): ParsedMarathonProgress | null {
  if (!raw) return null;
  const cmd = asString(raw.command)?.toUpperCase();
  const hasMarathonField =
    cmd === 'MARATHON_COLLECT' ||
    typeof raw.batchesCompleted === 'number' ||
    typeof raw.maxDurationSeconds === 'number' ||
    typeof raw.phase === 'string';
  if (!hasMarathonField) return null;

  const rawPhase = asString(raw.phase)?.toUpperCase();
  const phase: MarathonPhase =
    rawPhase === 'RUNNING_BATCH' ||
    rawPhase === 'COOLDOWN' ||
    rawPhase === 'WAITING_NETWORK' ||
    rawPhase === 'STOPPING' ||
    rawPhase === 'DONE'
      ? rawPhase
      : 'RUNNING_BATCH';

  const maxDurationSeconds = asNumber(raw.maxDurationSeconds, 0);
  const elapsedSeconds = asNumber(raw.elapsedSeconds, 0);
  const remainingSeconds =
    raw.remainingSeconds !== undefined
      ? asNumber(raw.remainingSeconds, 0)
      : Math.max(0, maxDurationSeconds - elapsedSeconds);
  const progressPct =
    phase === 'DONE' && raw.stopReason === 'DURATION_LIMIT_REACHED'
      ? 100
      : maxDurationSeconds > 0
        ? Math.min(100, Math.max(0, (elapsedSeconds / maxDurationSeconds) * 100))
        : 0;

  return {
    batchesCompleted: asNumber(raw.batchesCompleted, 0),
    currentBatch: asNumber(raw.currentBatch, 0),
    currentBoard: asString(raw.currentBoard),
    elapsedSeconds,
    remainingSeconds,
    maxDurationSeconds,
    progressPct,
    examsProcessed: asNumber(raw.examsProcessed, 0),
    questionsExtracted: asNumber(raw.questionsExtracted, 0),
    emptyBatchesStreak: asNumber(raw.emptyBatchesStreak, 0),
    freeDiskGb: asNullableNumber(raw.freeDiskGb),
    nextBatchInSeconds: asNullableNumber(raw.nextBatchInSeconds),
    phase,
    stopReason: asString(raw.stopReason),
  };
}

export function formatElapsedHm(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${m.toString().padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${s.toString().padStart(2, '0')}s`;
  return `${s}s`;
}

export type StandbyPhase = 'PROCESSING' | 'PUBLISHING' | 'DONE' | 'FAILED' | 'CANCELLED';

export interface ParsedStandbyProgress {
  phase: StandbyPhase;
  totalQueued: number;
  processedCount: number;
  readyToPublishCount: number;
  publishedCount: number;
  needsReviewCount: number;
  failedCount: number;
  currentExamKey: string | null;
  publishStatus: string | null;
  progressPct: number;
}

export const STANDBY_PHASE_LABELS: Record<StandbyPhase, string> = {
  PROCESSING: 'Processando provas',
  PUBLISHING: 'Publicando via GitOps',
  DONE: 'Concluído',
  FAILED: 'Falhou',
  CANCELLED: 'Cancelado',
};

export function parseStandbyProgress(
  raw: Record<string, unknown> | null | undefined,
): ParsedStandbyProgress | null {
  if (!raw) return null;
  const cmd = asString(raw.command)?.toUpperCase();
  const hasStandbyField =
    cmd === 'PROCESS_STANDBY' ||
    cmd === 'REPROCESS_REVIEW' ||
    typeof raw.totalQueued === 'number' ||
    typeof raw.processedCount === 'number';
  if (!hasStandbyField) return null;

  const rawPhase = asString(raw.phase)?.toUpperCase();
  const phase: StandbyPhase =
    rawPhase === 'PROCESSING' ||
    rawPhase === 'PUBLISHING' ||
    rawPhase === 'DONE' ||
    rawPhase === 'FAILED' ||
    rawPhase === 'CANCELLED'
      ? rawPhase
      : 'PROCESSING';

  const totalQueued = asNumber(raw.totalQueued, 0);
  const processedCount = asNumber(raw.processedCount, 0);
  const progressPct =
    phase === 'DONE'
      ? 100
      : totalQueued > 0
        ? Math.min(100, Math.max(0, (processedCount / totalQueued) * 100))
        : 0;

  return {
    phase,
    totalQueued,
    processedCount,
    readyToPublishCount: asNumber(raw.readyToPublishCount, 0),
    publishedCount: asNumber(raw.publishedCount, 0),
    needsReviewCount: asNumber(raw.needsReviewCount, 0),
    failedCount: asNumber(raw.failedCount, 0),
    currentExamKey: asString(raw.currentExamKey),
    publishStatus: asString(raw.publishStatus),
    progressPct,
  };
}

export type LogLineTone = 'worker' | 'error' | 'warn' | 'success' | 'default';

export function classifyLogLine(line: string): LogLineTone {
  const lower = line.toLowerCase();
  if (
    lower.includes('traceback') ||
    lower.includes('error') ||
    lower.includes('erro ') ||
    lower.includes('failed') ||
    lower.includes('falhou') ||
    lower.includes('exception')
  ) {
    return 'error';
  }
  if (
    lower.includes('warning') ||
    lower.includes('aviso') ||
    lower.includes('pausado') ||
    lower.includes('paused') ||
    lower.includes('degraded') ||
    lower.includes('cancelamento') ||
    lower.includes('cancelled')
  ) {
    return 'warn';
  }
  if (lower.startsWith('[worker')) {
    return 'worker';
  }
  if (
    lower.includes('succeeded') ||
    lower.includes('concluido') ||
    lower.includes('concluído') ||
    lower.includes(' pass') ||
    lower.includes('[ok]') ||
    lower.includes('auto_publish')
  ) {
    return 'success';
  }
  return 'default';
}
