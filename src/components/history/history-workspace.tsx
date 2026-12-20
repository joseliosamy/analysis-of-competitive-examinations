'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Edit3,
  Eye,
  FileSpreadsheet,
  Filter,
  GitCompare,
  History,
  LineChart,
  Loader2,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatPctOrDash, formatScorePtBr } from '@/components/exams/formatters';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  HISTORY_PERIODS,
  HISTORY_SORT_OPTIONS,
  HISTORY_STATUS_FILTERS,
  type HistoryPeriod,
  type HistorySortOption,
  type HistoryStatusFilter,
  MAX_COMPARE_EXAMS,
  MIN_COMPARE_EXAMS,
} from '@/modules/history/schemas';
import type { HistoryListItemDto, HistoryOverviewDto } from '@/modules/history/service';
import { EXAM_ORIGIN_TYPES } from '@/modules/imports/contract';
import { EvolutionChartPanel } from './evolution-chart-panel';
import {
  EXAM_ORIGIN_LABELS,
  formatIsoDatePtBr,
  formatIsoDateTimePtBr,
  HISTORY_PERIOD_LABELS,
  HISTORY_SORT_LABELS,
  HISTORY_VISUAL_STATE_META,
} from './history-formatters';
import {
  DeleteHistoryExamModal,
  type EditableExamMetaTarget,
  EditHistoryMetadataModal,
  ResetPersonalEvaluationModal,
} from './history-manage-modals';
import { RecurringDifficultiesPanel } from './recurring-difficulties-panel';

interface HistoryWorkspaceProps {
  initialOverview: HistoryOverviewDto;
}

type HistorySectionTab = 'records' | 'evolution' | 'difficulties';

interface FilterFormState {
  q: string;
  period: HistoryPeriod;
  dateFrom: string;
  dateTo: string;
  contest: string;
  board: string;
  institution: string;
  originType: string;
  subjectId: string;
  status: HistoryStatusFilter;
  minAccuracy: string;
  maxAccuracy: string;
  includeArchived: boolean;
  sortBy: HistorySortOption;
  page: number;
  pageSize: number;
}

function buildFilterStateFromOverview(ov: HistoryOverviewDto): FilterFormState {
  return {
    q: ov.activeFilters.q ?? '',
    period: ov.activeFilters.period,
    dateFrom: ov.activeFilters.period === 'CUSTOM' ? (ov.activeFilters.dateFrom ?? '') : '',
    dateTo: ov.activeFilters.period === 'CUSTOM' ? (ov.activeFilters.dateTo ?? '') : '',
    contest: ov.activeFilters.contest ?? '',
    board: ov.activeFilters.board ?? '',
    institution: ov.activeFilters.institution ?? '',
    originType: ov.activeFilters.originType ?? '',
    subjectId: ov.activeFilters.subjectId ?? '',
    status: ov.activeFilters.status,
    minAccuracy: ov.activeFilters.minAccuracy !== null ? String(ov.activeFilters.minAccuracy) : '',
    maxAccuracy: ov.activeFilters.maxAccuracy !== null ? String(ov.activeFilters.maxAccuracy) : '',
    includeArchived: ov.activeFilters.includeArchived,
    sortBy: ov.activeFilters.sortBy,
    page: ov.pagination.page,
    pageSize: ov.pagination.pageSize,
  };
}

function buildSearchParamsFromFilters(state: FilterFormState): URLSearchParams {
  const sp = new URLSearchParams();
  if (state.q.trim()) sp.set('q', state.q.trim());
  if (state.period !== 'ALL') sp.set('period', state.period);
  if (state.period === 'CUSTOM') {
    if (state.dateFrom) sp.set('dateFrom', state.dateFrom);
    if (state.dateTo) sp.set('dateTo', state.dateTo);
  }
  if (state.contest) sp.set('contest', state.contest);
  if (state.board) sp.set('board', state.board);
  if (state.institution) sp.set('institution', state.institution);
  if (state.originType) sp.set('originType', state.originType);
  if (state.subjectId) sp.set('subjectId', state.subjectId);
  if (state.status !== 'ALL') sp.set('status', state.status);
  if (state.minAccuracy.trim() !== '') sp.set('minAccuracy', state.minAccuracy.trim());
  if (state.maxAccuracy.trim() !== '') sp.set('maxAccuracy', state.maxAccuracy.trim());
  if (state.includeArchived) sp.set('includeArchived', 'true');
  if (state.sortBy !== 'RECENT_FIRST') sp.set('sortBy', state.sortBy);
  if (state.page > 1) sp.set('page', String(state.page));
  if (state.pageSize !== 10) sp.set('pageSize', String(state.pageSize));
  return sp;
}

function countActiveFilters(state: FilterFormState): number {
  let count = 0;
  if (state.q.trim()) count += 1;
  if (state.period !== 'ALL') count += 1;
  if (state.contest) count += 1;
  if (state.board) count += 1;
  if (state.institution) count += 1;
  if (state.originType) count += 1;
  if (state.subjectId) count += 1;
  if (state.status !== 'ALL') count += 1;
  if (state.minAccuracy.trim() !== '' || state.maxAccuracy.trim() !== '') count += 1;
  if (state.includeArchived) count += 1;
  return count;
}

export function HistoryWorkspace({ initialOverview }: HistoryWorkspaceProps) {
  const router = useRouter();
  const [overview, setOverview] = React.useState<HistoryOverviewDto>(initialOverview);
  const [filters, setFilters] = React.useState<FilterFormState>(() =>
    buildFilterStateFromOverview(initialOverview),
  );
  const [activeTab, setActiveTab] = React.useState<HistorySectionTab>('records');
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [isLoading, setIsLoading] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = React.useState<string | null>(null);

  // Modais de gerenciamento seguro
  const [editTarget, setEditTarget] = React.useState<EditableExamMetaTarget | null>(null);
  const [resetTarget, setResetTarget] = React.useState<EditableExamMetaTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<EditableExamMetaTarget | null>(null);

  const activeFiltersCount = countActiveFilters(filters);

  const fetchOverview = React.useCallback(
    async (nextState: FilterFormState, syncUrl = true) => {
      setIsLoading(true);
      setLoadError(null);
      const sp = buildSearchParamsFromFilters(nextState);
      const qs = sp.toString();

      if (syncUrl) {
        router.replace(qs ? `/history?${qs}` : '/history', { scroll: false });
      }

      try {
        const res = await fetch(qs ? `/api/history?${qs}` : '/api/history', {
          cache: 'no-store',
        });
        const json = (await res.json()) as {
          ok: boolean;
          data?: { overview: HistoryOverviewDto };
          error?: { message: string };
        };
        if (!res.ok || !json.ok || !json.data) {
          setLoadError(json.error?.message ?? 'Não foi possível carregar o histórico.');
          return;
        }
        setOverview(json.data.overview);
      } catch {
        setLoadError('Falha de rede ao consultar o histórico. Tente novamente.');
      } finally {
        setIsLoading(false);
      }
    },
    [router],
  );

  function updateFilter<K extends keyof FilterFormState>(key: K, value: FilterFormState[K]) {
    const nextState: FilterFormState = {
      ...filters,
      [key]: value,
      page: key === 'page' ? (value as number) : 1,
    };
    setFilters(nextState);
    void fetchOverview(nextState, true);
  }

  function handleClearFilters() {
    const clean: FilterFormState = {
      q: '',
      period: 'ALL',
      dateFrom: '',
      dateTo: '',
      contest: '',
      board: '',
      institution: '',
      originType: '',
      subjectId: '',
      status: 'ALL',
      minAccuracy: '',
      maxAccuracy: '',
      includeArchived: false,
      sortBy: 'RECENT_FIRST',
      page: 1,
      pageSize: 10,
    };
    setFilters(clean);
    void fetchOverview(clean, true);
  }

  function toggleCompareSelection(examId: string) {
    setSelectedIds((prev) => {
      if (prev.includes(examId)) {
        return prev.filter((id) => id !== examId);
      }
      if (prev.length >= MAX_COMPARE_EXAMS) {
        return prev;
      }
      return [...prev, examId];
    });
  }

  async function handleToggleArchive(item: HistoryListItemDto) {
    setActionFeedback(null);
    const willArchive = item.archivedAt === null;
    try {
      const res = await fetch(`/api/history/${item.examId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          archived: willArchive,
          expectedVersion: item.version,
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: { message: string } };
      if (!res.ok || !json.ok) {
        setLoadError(json.error?.message ?? 'Falha ao alterar estado de arquivamento.');
        return;
      }
      setActionFeedback(
        willArchive
          ? `Avaliação "${item.name}" arquivada com segurança.`
          : `Avaliação "${item.name}" restaurada no histórico ativo.`,
      );
      void fetchOverview(filters, false);
    } catch {
      setLoadError('Falha de conexão ao arquivar/restaurar registro.');
    }
  }

  function toEditableTarget(item: HistoryListItemDto): EditableExamMetaTarget {
    return {
      examId: item.examId,
      name: item.name,
      contestName: item.contestName,
      board: item.board,
      institution: item.institution,
      examYear: item.examYear,
      takenAt: item.takenAt,
      originType: item.originType,
      version: item.version,
      totalQuestions: item.examTotalQuestions,
    };
  }

  const selectedExamNames = React.useMemo(() => {
    const map = new Map(overview.selectableExams.map((e) => [e.examId, e.name]));
    return selectedIds.map((id) => ({ id, name: map.get(id) ?? 'Avaliação' }));
  }, [overview.selectableExams, selectedIds]);

  return (
    <div className="space-y-6">
      {/* Cabecalho e acoes principais */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Histórico, Comparação e Evolução
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Consulte suas avaliações anteriores, acompanhe sua evolução cronológica, identifique
            dificuldades recorrentes e compare simulados e provas com rigor matemático.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={
              selectedIds.length >= MIN_COMPARE_EXAMS
                ? `/history/compare?ids=${selectedIds.join(',')}`
                : '/history/compare'
            }
            className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)]"
          >
            <GitCompare className="h-4 w-4" aria-hidden="true" />
            Comparador de Provas
          </Link>
          <Link
            href="/imports"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-4 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            Importar Prova (JSON)
          </Link>
        </div>
      </div>

      {actionFeedback ? (
        <Alert variant="success" className="text-xs">
          {actionFeedback}
        </Alert>
      ) : null}

      {loadError ? (
        <Alert variant="error" className="text-xs">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{loadError}</span>
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => void fetchOverview(filters, false)}
            >
              Tentar novamente
            </Button>
          </div>
        </Alert>
      ) : null}

      {/* Estado vazio de onboarding */}
      {!overview.hasAnyExams ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <FileSpreadsheet className="h-10 w-10 text-[var(--text-muted)]" aria-hidden="true" />
            <h2 className="mt-3 text-base font-semibold text-[var(--text-primary)]">
              Seu histórico ainda está vazio
            </h2>
            <p className="mt-1 max-w-md text-sm text-[var(--text-secondary)]">
              Importe sua primeira prova ou simulado em formato JSON para registrar respostas,
              acompanhar sua evolução percentual e comparar avaliações.
            </p>
            <Link
              href="/imports"
              className="mt-5 inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-4 text-sm font-medium text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              Importar Primeira Prova (JSON)
            </Link>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Painel de Filtros e Ordenacao */}
          <Card>
            <CardHeader className="flex-col items-start gap-2 border-b border-[var(--border-subtle)] pb-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <Filter className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
                <CardTitle className="text-sm">Filtros e Organização do Histórico</CardTitle>
                {activeFiltersCount > 0 ? (
                  <Badge variant="info" className="tabular-nums">
                    {activeFiltersCount} ativo(s)
                  </Badge>
                ) : null}
                {isLoading ? (
                  <span className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Atualizando...
                  </span>
                ) : null}
              </div>

              {activeFiltersCount > 0 ? (
                <Button type="button" variant="secondary" size="sm" onClick={handleClearFilters}>
                  Limpar filtros
                </Button>
              ) : null}
            </CardHeader>

            <CardContent className="space-y-3 pt-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="history-search-q"
                    className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Pesquisar registro
                  </label>
                  <div className="relative flex gap-2">
                    <div className="relative flex-1">
                      <Search
                        className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                        aria-hidden="true"
                      />
                      <Input
                        id="history-search-q"
                        type="text"
                        placeholder="Nome da prova, concurso, banca ou órgão..."
                        value={filters.q}
                        onChange={(e) => setFilters((prev) => ({ ...prev, q: e.target.value }))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            updateFilter('q', filters.q);
                          }
                        }}
                        className="pl-9"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => updateFilter('q', filters.q)}
                    >
                      Buscar
                    </Button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="history-period"
                    className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Período
                  </label>
                  <select
                    id="history-period"
                    value={filters.period}
                    onChange={(e) => updateFilter('period', e.target.value as HistoryPeriod)}
                    className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                  >
                    {HISTORY_PERIODS.map((p) => (
                      <option key={p} value={p}>
                        {HISTORY_PERIOD_LABELS[p]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="history-sort"
                    className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Ordenar por
                  </label>
                  <select
                    id="history-sort"
                    value={filters.sortBy}
                    onChange={(e) => updateFilter('sortBy', e.target.value as HistorySortOption)}
                    className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                  >
                    {HISTORY_SORT_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {HISTORY_SORT_LABELS[opt]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {filters.period === 'CUSTOM' ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label
                      htmlFor="history-date-from"
                      className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                    >
                      Data inicial
                    </label>
                    <Input
                      id="history-date-from"
                      type="date"
                      value={filters.dateFrom}
                      onChange={(e) => updateFilter('dateFrom', e.target.value)}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="history-date-to"
                      className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                    >
                      Data final
                    </label>
                    <Input
                      id="history-date-to"
                      type="date"
                      value={filters.dateTo}
                      onChange={(e) => updateFilter('dateTo', e.target.value)}
                    />
                  </div>
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <div>
                  <label
                    htmlFor="history-board"
                    className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Banca
                  </label>
                  <select
                    id="history-board"
                    value={filters.board}
                    onChange={(e) => updateFilter('board', e.target.value)}
                    className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                  >
                    <option value="">Todas as bancas</option>
                    {overview.availableFilters.boards.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="history-contest"
                    className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Concurso
                  </label>
                  <select
                    id="history-contest"
                    value={filters.contest}
                    onChange={(e) => updateFilter('contest', e.target.value)}
                    className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                  >
                    <option value="">Todos os concursos</option>
                    {overview.availableFilters.contests.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="history-origin"
                    className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Tipo de avaliação
                  </label>
                  <select
                    id="history-origin"
                    value={filters.originType}
                    onChange={(e) => updateFilter('originType', e.target.value)}
                    className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                  >
                    <option value="">Todos os tipos</option>
                    {EXAM_ORIGIN_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {EXAM_ORIGIN_LABELS[t] ?? t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="history-subject"
                    className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Matéria
                  </label>
                  <select
                    id="history-subject"
                    value={filters.subjectId}
                    onChange={(e) => updateFilter('subjectId', e.target.value)}
                    className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                  >
                    <option value="">Todas as matérias</option>
                    {overview.availableFilters.subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="history-status"
                    className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Situação
                  </label>
                  <select
                    id="history-status"
                    value={filters.status}
                    onChange={(e) => updateFilter('status', e.target.value as HistoryStatusFilter)}
                    className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                  >
                    {HISTORY_STATUS_FILTERS.map((st) => (
                      <option key={st} value={st}>
                        {st === 'ALL' ? 'Todas as situações' : HISTORY_VISUAL_STATE_META[st].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  {overview.availableFilters.institutions.length > 0 ? (
                    <div className="flex items-center gap-1.5">
                      <label htmlFor="history-institution" className="text-[var(--text-secondary)]">
                        Órgão:
                      </label>
                      <select
                        id="history-institution"
                        value={filters.institution}
                        onChange={(e) => updateFilter('institution', e.target.value)}
                        className="h-8 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)]"
                      >
                        <option value="">Todos</option>
                        {overview.availableFilters.institutions.map((inst) => (
                          <option key={inst} value={inst}>
                            {inst}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}

                  <label className="inline-flex cursor-pointer items-center gap-2 text-[var(--text-secondary)]">
                    <input
                      type="checkbox"
                      checked={filters.includeArchived}
                      onChange={(e) => updateFilter('includeArchived', e.target.checked)}
                      className="h-4 w-4 rounded border-[var(--border-strong)]"
                    />
                    <span>Incluir arquivadas ({overview.totalArchivedCount})</span>
                  </label>
                </div>

                <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                  {overview.pagination.totalItems} avaliação(ões) no filtro atual
                </span>
              </div>
            </CardContent>
          </Card>

          {overview.sorting.scoreSortNotice ? (
            <Alert variant="warning" className="text-xs">
              {overview.sorting.scoreSortNotice}
            </Alert>
          ) : null}

          {/* Barra de selecao para comparacao (2 a 4 avaliacoes) */}
          {selectedIds.length > 0 ? (
            <Card className="border-[var(--brand-primary)] bg-[var(--brand-primary-soft)]">
              <CardContent className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-[var(--text-primary)] tabular-nums">
                    {selectedIds.length} de {MAX_COMPARE_EXAMS} avaliações selecionadas para
                    comparação
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedExamNames.map((item) => (
                      <span
                        key={item.id}
                        className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs text-[var(--text-primary)]"
                      >
                        <span className="max-w-[180px] truncate">{item.name}</span>
                        <button
                          type="button"
                          onClick={() => toggleCompareSelection(item.id)}
                          aria-label={`Remover ${item.name} da comparação`}
                          className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setSelectedIds([])}
                  >
                    Limpar seleção
                  </Button>
                  {selectedIds.length >= MIN_COMPARE_EXAMS ? (
                    <Link
                      href={`/history/compare?ids=${selectedIds.join(',')}`}
                      className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-3 text-xs font-medium text-white hover:bg-[var(--brand-primary-hover)]"
                    >
                      <GitCompare className="h-3.5 w-3.5" aria-hidden="true" />
                      Comparar selecionadas ({selectedIds.length})
                    </Link>
                  ) : (
                    <span className="text-xs text-[var(--text-secondary)]">
                      Selecione ao menos {MIN_COMPARE_EXAMS} avaliações
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>
          ) : null}

          {/* Navegacao interna entre Registros, Evolucao e Dificuldades Recorrentes */}
          <div
            role="tablist"
            aria-label="Seções de análise histórica"
            className="flex flex-wrap gap-2 border-b border-[var(--border-subtle)] pb-2"
          >
            <Button
              type="button"
              role="tab"
              aria-selected={activeTab === 'records'}
              variant={activeTab === 'records' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setActiveTab('records')}
            >
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              Avaliações ({overview.pagination.totalItems})
            </Button>
            <Button
              type="button"
              role="tab"
              aria-selected={activeTab === 'evolution'}
              variant={activeTab === 'evolution' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setActiveTab('evolution')}
            >
              <LineChart className="h-3.5 w-3.5" aria-hidden="true" />
              Evolução Percentual
            </Button>
            <Button
              type="button"
              role="tab"
              aria-selected={activeTab === 'difficulties'}
              variant={activeTab === 'difficulties' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setActiveTab('difficulties')}
            >
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              Dificuldades Recorrentes (
              {overview.recurringDifficulties.counts.recurringDifficulty +
                overview.recurringDifficulties.counts.attention}
              )
            </Button>
          </div>

          {activeTab === 'evolution' ? (
            <EvolutionChartPanel evolution={overview.evolution} />
          ) : activeTab === 'difficulties' ? (
            <RecurringDifficultiesPanel report={overview.recurringDifficulties} />
          ) : overview.items.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center px-4 py-12 text-center">
                <p className="text-sm font-medium text-[var(--text-primary)]">
                  Nenhuma avaliação encontrada para os filtros selecionados.
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Ajuste os critérios de período, banca, situação ou matéria, ou limpe os filtros
                  ativos.
                </p>
                {activeFiltersCount > 0 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="mt-4"
                    onClick={handleClearFilters}
                  >
                    Limpar filtros
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-4">
              {overview.items.map((item) => {
                const visualMeta = HISTORY_VISUAL_STATE_META[item.visualState];
                const isSelected = selectedIds.includes(item.examId);
                const disableNewSelection = !isSelected && selectedIds.length >= MAX_COMPARE_EXAMS;

                const metaPieces: string[] = [];
                if (item.contestName) metaPieces.push(`Concurso: ${item.contestName}`);
                if (item.board) metaPieces.push(`Banca: ${item.board}`);
                if (item.institution) metaPieces.push(`Órgão: ${item.institution}`);
                if (item.examYear !== null) metaPieces.push(`Ano: ${item.examYear}`);
                metaPieces.push(`Tipo: ${EXAM_ORIGIN_LABELS[item.originType] ?? item.originType}`);

                return (
                  <Card key={item.examId}>
                    <CardHeader className="flex-col items-start gap-3 border-b border-[var(--border-subtle)] pb-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex min-w-0 items-start gap-3">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={disableNewSelection}
                          onChange={() => toggleCompareSelection(item.examId)}
                          aria-label={`Selecionar ${item.name} para comparação`}
                          className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-[var(--border-strong)]"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <CardTitle className="break-words">{item.name}</CardTitle>
                            <Badge variant={visualMeta.variant}>{visualMeta.label}</Badge>
                            {item.archivedAt ? <Badge variant="neutral">Arquivada</Badge> : null}
                          </div>
                          <p className="mt-1 text-xs text-[var(--text-secondary)]">
                            {metaPieces.join(' · ')}
                          </p>
                          <p className="mt-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                            Realização: {formatIsoDatePtBr(item.takenAt)}
                            {item.completedAt
                              ? ` · Conclusão: ${formatIsoDateTimePtBr(item.completedAt)}`
                              : ''}
                            {' · '}Regra: {item.ruleLabel}
                          </p>
                        </div>
                      </div>

                      <div className="flex w-full shrink-0 flex-wrap items-center gap-1.5 sm:w-auto">
                        <Link
                          href={`/history/${item.examId}`}
                          className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-3 text-xs font-medium whitespace-nowrap text-white hover:bg-[var(--brand-primary-hover)] sm:flex-initial"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          Ver Detalhes
                        </Link>
                        <Link
                          href={`/exams/${item.examId}`}
                          className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium whitespace-nowrap text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] sm:flex-initial"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          Questões / Resolver
                        </Link>
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-3 pt-4">
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
                        <div className="rounded-[var(--radius-sm)] bg-[var(--bg-surface-subtle)] p-2.5">
                          <span className="text-[11px] text-[var(--text-secondary)]">
                            Aproveitamento
                          </span>
                          <p className="mt-0.5 text-base font-bold text-[var(--text-primary)] tabular-nums">
                            {formatPctOrDash(item.summary.overallAccuracyPct)}
                          </p>
                        </div>

                        <div className="rounded-[var(--radius-sm)] bg-[var(--bg-surface-subtle)] p-2.5">
                          <span className="text-[11px] text-[var(--text-secondary)]">
                            Pontuação
                          </span>
                          <p className="mt-0.5 text-sm font-bold text-[var(--text-primary)] tabular-nums">
                            {formatScorePtBr(item.summary.netScore)} /{' '}
                            {formatScorePtBr(item.summary.maxPossibleScore)}
                          </p>
                        </div>

                        <div className="rounded-[var(--radius-sm)] bg-[var(--bg-surface-subtle)] p-2.5">
                          <span className="text-[11px] text-[var(--text-secondary)]">Questões</span>
                          <p className="mt-0.5 text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                            {item.summary.totalQuestions}
                          </p>
                        </div>

                        <div className="rounded-[var(--radius-sm)] bg-[var(--status-correct-bg)] p-2.5">
                          <span className="text-[11px] text-[var(--status-correct-fg)]">
                            Acertos
                          </span>
                          <p className="mt-0.5 text-sm font-semibold text-[var(--status-correct-fg)] tabular-nums">
                            {item.summary.correctCount}
                          </p>
                        </div>

                        <div className="rounded-[var(--radius-sm)] bg-[var(--status-incorrect-bg)] p-2.5">
                          <span className="text-[11px] text-[var(--status-incorrect-fg)]">
                            Erros
                          </span>
                          <p className="mt-0.5 text-sm font-semibold text-[var(--status-incorrect-fg)] tabular-nums">
                            {item.summary.incorrectCount}
                          </p>
                        </div>

                        <div className="rounded-[var(--radius-sm)] bg-[var(--status-blank-bg)] p-2.5">
                          <span className="text-[11px] text-[var(--status-blank-fg)]">
                            Em branco
                          </span>
                          <p className="mt-0.5 text-sm font-semibold text-[var(--status-blank-fg)] tabular-nums">
                            {item.summary.blankCount}
                          </p>
                        </div>

                        <div className="rounded-[var(--radius-sm)] bg-[var(--bg-surface-subtle)] p-2.5">
                          <span className="text-[11px] text-[var(--text-secondary)]">
                            Anuladas / Pend.
                          </span>
                          <p className="mt-0.5 text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                            {item.summary.voidCount} / {item.summary.pendingCount}
                          </p>
                        </div>
                      </div>

                      {/* Acoes de gerenciamento seguro (§13) */}
                      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-subtle)] pt-2.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setEditTarget(toEditableTarget(item))}
                        >
                          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                          Editar metadados
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => void handleToggleArchive(item)}
                        >
                          {item.archivedAt ? (
                            <>
                              <ArchiveRestore className="h-3.5 w-3.5" aria-hidden="true" />
                              Restaurar
                            </>
                          ) : (
                            <>
                              <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                              Arquivar
                            </>
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setResetTarget(toEditableTarget(item))}
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          Limpar tentativa
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="text-[var(--status-incorrect-fg)] hover:text-[var(--status-incorrect-fg)]"
                          onClick={() => setDeleteTarget(toEditableTarget(item))}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Excluir
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}

              {/* Paginacao real no backend (§5.3) */}
              {overview.pagination.totalPages > 1 ? (
                <div className="flex flex-col items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 sm:flex-row">
                  <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                    Página {overview.pagination.page} de {overview.pagination.totalPages} (
                    {overview.pagination.totalItems} registros)
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={overview.pagination.page <= 1 || isLoading}
                      onClick={() => updateFilter('page', overview.pagination.page - 1)}
                    >
                      <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      Anterior
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={
                        overview.pagination.page >= overview.pagination.totalPages || isLoading
                      }
                      onClick={() => updateFilter('page', overview.pagination.page + 1)}
                    >
                      Próxima
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </>
      )}

      {/* Modais protegidos de gerenciamento */}
      <EditHistoryMetadataModal
        target={editTarget}
        onClose={() => setEditTarget(null)}
        onSaved={() => {
          setActionFeedback('Metadados atualizados com sucesso.');
          void fetchOverview(filters, false);
        }}
      />
      <ResetPersonalEvaluationModal
        target={resetTarget}
        onClose={() => setResetTarget(null)}
        onCompleted={() => {
          setActionFeedback(
            'Tentativa pessoal limpa com segurança. O cadastro da prova e o gabarito foram preservados.',
          );
          void fetchOverview(filters, false);
        }}
      />
      <DeleteHistoryExamModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={() => {
          if (deleteTarget) {
            setSelectedIds((prev) => prev.filter((id) => id !== deleteTarget.examId));
          }
          setActionFeedback('Registro histórico excluído com segurança.');
          void fetchOverview(filters, false);
        }}
      />
    </div>
  );
}
