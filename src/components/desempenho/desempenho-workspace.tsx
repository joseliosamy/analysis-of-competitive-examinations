'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  BookOpenCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Filter,
  Loader2,
  Plus,
  RotateCcw,
  Star,
  Target,
  XCircle,
} from 'lucide-react';
import { SegmentedStatusBar, StatusCountersRow } from '@/components/results/result-status';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatPctHuman, normalizeSubjectDisplayName } from '@/lib/human-formatters';
import { cn } from '@/lib/utils';
import type {
  PlatformQuestionsAnalyticsDto,
  PlatformSubjectBreakdownItem,
} from '@/modules/analytics/platform-questions-service';
import type { PlatformPeriodValue } from '@/modules/analytics/schemas';
import type { DashboardAnalyticsDto } from '@/modules/analytics/service';
import type { SubjectPerformanceNode, TopicPerformanceNode } from '@/modules/assessment/rollup';

const DistributionDonutChart = dynamic(
  () =>
    import('@/components/dashboard/distribution-donut-chart').then((m) => m.DistributionDonutChart),
  { loading: () => <Skeleton className="h-56 w-full" /> },
);

const SubjectRadarChart = dynamic(
  () => import('./subject-radar-chart').then((m) => m.SubjectRadarChart),
  { loading: () => <Skeleton className="h-64 w-full" /> },
);

interface DesempenhoWorkspaceProps {
  initialData: DashboardAnalyticsDto;
  initialPlatformData: PlatformQuestionsAnalyticsDto;
}

type ActiveTab = 'EXAMS' | 'PLATFORM';
type SubjectSort = 'lowest' | 'highest' | 'most';

const PERIOD_OPTIONS: Array<{ id: PlatformPeriodValue; label: string }> = [
  { id: '7d', label: '7 dias' },
  { id: '30d', label: '30 dias' },
  { id: '90d', label: '90 dias' },
  { id: 'all', label: 'Tudo' },
];

function TopicRow({ node, depth }: { node: TopicPerformanceNode; depth: number }) {
  const [expanded, setExpanded] = React.useState(false);
  const children = node.children.filter((c) => c.summary.totalQuestions > 0);
  const hasChildren = children.length > 0;
  const counts = {
    correctCount: node.summary.correctCount,
    incorrectCount: node.summary.incorrectCount,
    blankCount: node.summary.blankCount,
    voidCount: node.summary.voidCount,
    pendingCount: node.summary.pendingCount,
  };

  return (
    <div className="border-t border-[var(--border-subtle)] first:border-t-0">
      <div
        className="flex flex-col gap-2 py-2.5 pr-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
        style={{ paddingLeft: `${Math.min(depth * 16 + 12, 64)}px` }}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          {hasChildren ? (
            <button
              type="button"
              onClick={() => setExpanded((p) => !p)}
              aria-expanded={expanded}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)]"
            >
              {expanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
          ) : (
            <span className="inline-block w-6 shrink-0" />
          )}
          <span className="truncate text-sm text-[var(--text-primary)]">{node.name}</span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 pl-7 sm:shrink-0 sm:flex-nowrap sm:justify-end sm:pl-0">
          <StatusCountersRow counts={counts} compact />
          <div className="flex items-center gap-3">
            <SegmentedStatusBar counts={counts} className="hidden h-2 w-28 sm:flex lg:w-32" />
            <span className="w-12 text-right text-xs font-semibold text-[var(--text-primary)] tabular-nums">
              {formatPctHuman(node.summary.overallAccuracyPct)}
            </span>
          </div>
        </div>
      </div>
      {hasChildren && expanded ? (
        <div>
          {children.map((c) => (
            <TopicRow key={c.id} node={c} depth={depth + 1} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function SubjectRow({ subject }: { subject: SubjectPerformanceNode }) {
  const [expanded, setExpanded] = React.useState(false);
  const nodes = subject.topics.filter((n) => n.summary.totalQuestions > 0);
  const hasChildren = nodes.length > 0;
  const counts = {
    correctCount: subject.summary.correctCount,
    incorrectCount: subject.summary.incorrectCount,
    blankCount: subject.summary.blankCount,
    voidCount: subject.summary.voidCount,
    pendingCount: subject.summary.pendingCount,
  };

  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <button
        type="button"
        onClick={() => hasChildren && setExpanded((p) => !p)}
        aria-expanded={hasChildren ? expanded : undefined}
        className="flex w-full flex-col gap-2 p-4 text-left sm:flex-row sm:items-center sm:justify-between sm:gap-4"
      >
        <div className="flex min-w-0 items-center gap-2">
          {hasChildren ? (
            expanded ? (
              <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
            )
          ) : (
            <span className="inline-block w-4 shrink-0" />
          )}
          <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
            {normalizeSubjectDisplayName(subject.name)}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 pl-6 sm:shrink-0 sm:flex-nowrap sm:justify-end sm:pl-0">
          <StatusCountersRow counts={counts} />
          <div className="flex items-center gap-3">
            <SegmentedStatusBar counts={counts} className="hidden h-2 w-28 sm:flex lg:w-32" />
            <span className="w-12 text-right text-sm font-semibold text-[var(--text-primary)] tabular-nums">
              {formatPctHuman(subject.summary.overallAccuracyPct)}
            </span>
          </div>
        </div>
      </button>

      {hasChildren && expanded ? (
        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/40">
          {nodes.map((node) => (
            <TopicRow key={node.id} node={node} depth={1} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function PlatformSubjectRow({ subject }: { subject: PlatformSubjectBreakdownItem }) {
  const [expanded, setExpanded] = React.useState(false);
  const hasTopics = subject.topics.length > 0;
  const pctBar = subject.accuracyPct ?? 0;

  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <button
        type="button"
        onClick={() => hasTopics && setExpanded((v) => !v)}
        aria-expanded={hasTopics ? expanded : undefined}
        className="flex w-full flex-col gap-2 p-4 text-left sm:flex-row sm:items-center sm:justify-between sm:gap-4"
      >
        <div className="flex min-w-0 items-center gap-2">
          {hasTopics ? (
            expanded ? (
              <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
            )
          ) : (
            <span className="inline-block w-4 shrink-0" />
          )}
          <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
            {subject.subjectName}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 pl-6 text-xs sm:shrink-0 sm:flex-nowrap sm:justify-end sm:pl-0">
          <span className="inline-flex items-center gap-1 font-medium text-[var(--status-correct-fg)] tabular-nums">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            {subject.correctCount}
          </span>
          <span className="inline-flex items-center gap-1 font-medium text-[var(--status-incorrect-fg)] tabular-nums">
            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
            {subject.incorrectCount}
          </span>
          <span className="text-[var(--text-secondary)] tabular-nums">
            {subject.resolvedCount} res.
          </span>
          <div className="flex items-center gap-2.5">
            <div className="hidden h-2 w-24 overflow-hidden rounded-full bg-[var(--bg-surface-subtle)] sm:block">
              <div
                className="h-full rounded-full bg-[var(--status-correct-fg)]"
                style={{ width: `${pctBar}%` }}
              />
            </div>
            <span className="w-12 text-right text-sm font-semibold text-[var(--text-primary)] tabular-nums">
              {formatPctHuman(subject.accuracyPct)}
            </span>
          </div>
        </div>
      </button>

      {hasTopics && expanded ? (
        <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/40">
          {subject.topics.map((topic) => (
            <div
              key={topic.topicName}
              className="flex flex-col gap-1.5 px-6 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
            >
              <span className="truncate text-[var(--text-primary)]">{topic.topicName}</span>
              <div className="flex items-center gap-4 tabular-nums">
                <span className="text-[var(--status-correct-fg)]">{topic.correctCount} ac.</span>
                <span className="text-[var(--status-incorrect-fg)]">{topic.incorrectCount} er.</span>
                <span className="w-12 text-right font-semibold text-[var(--text-primary)]">
                  {formatPctHuman(topic.accuracyPct)}
                </span>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function DesempenhoWorkspace({
  initialData,
  initialPlatformData,
}: DesempenhoWorkspaceProps) {
  const [activeTab, setActiveTab] = React.useState<ActiveTab>('EXAMS');
  const [isPending, startTransition] = React.useTransition();

  // Estado da aba "Provas Corrigidas"
  const [data, setData] = React.useState<DashboardAnalyticsDto>(initialData);
  const [examId, setExamId] = React.useState(initialData.activeFilters.examId ?? '');
  const [board, setBoard] = React.useState(initialData.activeFilters.board ?? '');
  const [contest, setContest] = React.useState(initialData.activeFilters.contest ?? '');
  const [showMoreFilters, setShowMoreFilters] = React.useState(false);
  const [subjectSort, setSubjectSort] = React.useState<SubjectSort>('lowest');
  const [isLoadingExams, setIsLoadingExams] = React.useState(false);
  const [examsError, setExamsError] = React.useState<string | null>(null);

  // Estado da aba "Questoes da Plataforma"
  const [platformData, setPlatformData] =
    React.useState<PlatformQuestionsAnalyticsDto>(initialPlatformData);
  const [prevInitialPlatformData, setPrevInitialPlatformData] =
    React.useState<PlatformQuestionsAnalyticsDto>(initialPlatformData);
  if (prevInitialPlatformData !== initialPlatformData) {
    setPrevInitialPlatformData(initialPlatformData);
    setPlatformData(initialPlatformData);
  }
  const [period, setPeriod] = React.useState<PlatformPeriodValue>(
    initialPlatformData.activeFilters.period,
  );
  const [folderId, setFolderId] = React.useState(initialPlatformData.activeFilters.folderId ?? '');
  const [notebookId, setNotebookId] = React.useState(
    initialPlatformData.activeFilters.notebookId ?? '',
  );
  const [isLoadingPlatform, setIsLoadingPlatform] = React.useState(false);
  const [platformError, setPlatformError] = React.useState<string | null>(null);

  async function applyExamFilters(next: { examId: string; board: string; contest: string }) {
    setExamId(next.examId);
    setBoard(next.board);
    setContest(next.contest);
    setIsLoadingExams(true);
    setExamsError(null);

    const params = new URLSearchParams();
    if (next.examId) params.set('examId', next.examId);
    if (next.board) params.set('board', next.board);
    if (next.contest) params.set('contest', next.contest);

    try {
      const res = await fetch(`/api/analytics/dashboard${params.toString() ? `?${params}` : ''}`, {
        cache: 'no-store',
      });
      const payload = (await res.json()) as {
        ok: boolean;
        data?: { dashboard: DashboardAnalyticsDto };
        error?: { message: string };
      };
      if (!res.ok || !payload.ok || !payload.data) {
        setExamsError(payload.error?.message ?? 'Não foi possível atualizar o desempenho.');
        return;
      }
      setData(payload.data.dashboard);
    } catch {
      setExamsError('Erro de comunicação ao carregar seu desempenho.');
    } finally {
      setIsLoadingExams(false);
    }
  }

  async function applyPlatformFilters(next: {
    period: PlatformPeriodValue;
    folderId: string;
    notebookId: string;
  }) {
    setPeriod(next.period);
    setFolderId(next.folderId);
    setNotebookId(next.notebookId);
    setIsLoadingPlatform(true);
    setPlatformError(null);

    const params = new URLSearchParams();
    params.set('period', next.period);
    if (next.folderId) params.set('folderId', next.folderId);
    if (next.notebookId) params.set('notebookId', next.notebookId);

    try {
      const res = await fetch(`/api/analytics/platform-questions?${params.toString()}`, {
        cache: 'no-store',
      });
      const payload = (await res.json()) as {
        ok: boolean;
        data?: { platform: PlatformQuestionsAnalyticsDto };
        error?: { message: string };
      };
      if (!res.ok || !payload.ok || !payload.data) {
        setPlatformError(
          payload.error?.message ?? 'Não foi possível carregar estatísticas dos cadernos.',
        );
        return;
      }
      setPlatformData(payload.data.platform);
    } catch {
      setPlatformError('Erro de comunicação ao carregar estatísticas da plataforma.');
    } finally {
      setIsLoadingPlatform(false);
    }
  }

  const hasExamFilters = Boolean(examId || board || contest);
  const { overview, taxonomyRollup, availableFilters, scoreSummary } = data;

  const sortedSubjects = React.useMemo(() => {
    const valid = taxonomyRollup.subjects.filter((s) => s.summary.totalQuestions > 0);
    return [...valid].sort((a, b) => {
      if (subjectSort === 'highest') {
        return (b.summary.overallAccuracyPct ?? -1) - (a.summary.overallAccuracyPct ?? -1);
      }
      if (subjectSort === 'most') {
        return b.summary.totalQuestions - a.summary.totalQuestions;
      }
      return (a.summary.overallAccuracyPct ?? 999) - (b.summary.overallAccuracyPct ?? 999);
    });
  }, [taxonomyRollup.subjects, subjectSort]);

  const radarSubjects = React.useMemo(
    () =>
      sortedSubjects
        .filter((s) => s.summary.overallAccuracyPct !== null)
        .map((s) => ({
          id: s.id,
          name: s.name,
          accuracyPct: s.summary.overallAccuracyPct ?? 0,
        })),
    [sortedSubjects],
  );

  const notebooksForFolder = React.useMemo(() => {
    if (!folderId) return platformData.availableFilters.notebooks;
    return platformData.availableFilters.notebooks.filter((n) => n.folderId === folderId);
  }, [folderId, platformData.availableFilters.notebooks]);

  const maxDailyVolume = React.useMemo(() => {
    let max = 1;
    for (const pt of platformData.dailyVolume) {
      if (pt.resolved > max) max = pt.resolved;
    }
    return max;
  }, [platformData.dailyVolume]);

  const busy = isPending || isLoadingExams || isLoadingPlatform;

  return (
    <div className="scroll-stable space-y-6">
      {/* Cabecalho + Controle Segmentado (Provas Corrigidas vs Questoes da Plataforma) */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Desempenho
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Acompanhe separadamente suas provas corrigidas e seus treinos em cadernos de questões.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Fonte das estatísticas"
          className="inline-flex w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-1 sm:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'EXAMS'}
            onClick={() => startTransition(() => setActiveTab('EXAMS'))}
            className={cn(
              'inline-flex flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] px-3.5 py-2 text-xs font-semibold transition-colors sm:flex-initial',
              activeTab === 'EXAMS'
                ? 'bg-[var(--bg-surface-solid)] text-[var(--text-primary)] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
            )}
          >
            <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
            Provas Corrigidas
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'PLATFORM'}
            onClick={() => {
              startTransition(() => setActiveTab('PLATFORM'));
              void applyPlatformFilters({ period, folderId, notebookId });
            }}
            className={cn(
              'inline-flex flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] px-3.5 py-2 text-xs font-semibold transition-colors sm:flex-initial',
              activeTab === 'PLATFORM'
                ? 'bg-[var(--bg-surface-solid)] text-[var(--text-primary)] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
            )}
          >
            <BookOpenCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Questões da Plataforma
          </button>
        </div>
      </div>

      {busy ? (
        <div
          role="status"
          aria-live="polite"
          className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-secondary)]"
        >
          <Loader2
            className="h-3.5 w-3.5 animate-spin text-[var(--brand-primary)]"
            aria-hidden="true"
          />
          Atualizando indicadores...
        </div>
      ) : null}

      {/* ================================================================== */}
      {/* ABA 1 — PROVAS CORRIGIDAS (EXCLUSIVO)                              */}
      {/* ================================================================== */}
      {activeTab === 'EXAMS' ? (
        <div
          aria-busy={isLoadingExams || undefined}
          className={cn(
            'space-y-6 transition-opacity duration-150',
            isLoadingExams && 'opacity-60',
          )}
        >
          <div className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
              <label
                htmlFor="perf-exam-selector"
                className="shrink-0 text-xs font-semibold text-[var(--text-primary)]"
              >
                Filtrar por prova
              </label>
              <select
                id="perf-exam-selector"
                aria-label="Filtrar por prova"
                value={examId}
                onChange={(e) =>
                  void applyExamFilters({ examId: e.target.value, board, contest })
                }
                className="h-9 w-full max-w-md rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-xs font-medium text-[var(--text-primary)]"
              >
                <option value="">Todas as provas corrigidas</option>
                {availableFilters.exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setShowMoreFilters((p) => !p)}
              >
                <Filter className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                Mais filtros
              </Button>

              {hasExamFilters ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void applyExamFilters({ examId: '', board: '', contest: '' })}
                >
                  <RotateCcw className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                  Limpar
                </Button>
              ) : null}
            </div>
          </div>

          {showMoreFilters ? (
            <div className="grid grid-cols-1 gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="perf-contest" className="block text-xs font-medium">
                  Concurso
                </label>
                <select
                  id="perf-contest"
                  value={contest}
                  onChange={(e) =>
                    void applyExamFilters({ examId, board, contest: e.target.value })
                  }
                  className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs"
                >
                  <option value="">Todos os concursos</option>
                  {availableFilters.contests.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="perf-board" className="block text-xs font-medium">
                  Banca
                </label>
                <select
                  id="perf-board"
                  value={board}
                  onChange={(e) =>
                    void applyExamFilters({ examId, board: e.target.value, contest })
                  }
                  className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs"
                >
                  <option value="">Todas as bancas</option>
                  {availableFilters.boards.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : null}

          {examsError ? <Alert variant="error">{examsError}</Alert> : null}

          {overview.totalExamsCount === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-14 text-center">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Ainda não há provas corrigidas
                </h2>
                <p className="mt-1 max-w-md text-sm text-[var(--text-secondary)]">
                  Adicione sua primeira prova para acompanhar seu aproveitamento por matéria e
                  assunto.
                </p>
                <Link
                  href="/provas/nova"
                  className="mt-5 inline-flex h-10 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-4 text-sm font-medium text-white hover:bg-[var(--brand-primary-hover)]"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Adicionar Prova
                </Link>
              </CardContent>
            </Card>
          ) : (
            <>
              {/* KPIs rapidos exclusivos das provas corrigidas */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="prism-surface rounded-[var(--radius-lg)] p-4">
                  <p className="text-xs font-medium text-[var(--text-secondary)]">
                    Aproveitamento geral
                  </p>
                  <p className="mt-1 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                    {formatPctHuman(overview.overallAccuracyPct)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                    Precisão nas respondidas: {formatPctHuman(overview.answeredPrecisionPct)}
                  </p>
                </div>

                <div className="prism-surface rounded-[var(--radius-lg)] p-4">
                  <p className="text-xs font-medium text-[var(--text-secondary)]">Nota líquida</p>
                  <p className="mt-1 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                    {scoreSummary.isComparable && scoreSummary.netScore !== null
                      ? scoreSummary.netScore.toFixed(2).replace('.', ',')
                      : '—'}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                    {scoreSummary.isComparable && scoreSummary.maxPossibleScore !== null
                      ? `de ${scoreSummary.maxPossibleScore.toFixed(2).replace('.', ',')} pts`
                      : 'Selecione uma prova individual'}
                  </p>
                </div>

                <div className="prism-surface rounded-[var(--radius-lg)] p-4">
                  <p className="inline-flex items-center gap-1 text-xs font-medium text-[var(--status-correct-fg)]">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Acertos / Erros
                  </p>
                  <p className="mt-1 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                    <span className="text-[var(--status-correct-fg)]">{overview.correctCount}</span>
                    <span className="mx-1 text-sm font-normal text-[var(--text-muted)]">/</span>
                    <span className="text-[var(--status-incorrect-fg)]">
                      {overview.incorrectCount}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                    Branco: {overview.blankCount} • Anuladas: {overview.voidCount}
                  </p>
                </div>

                <div className="prism-surface rounded-[var(--radius-lg)] p-4">
                  <p className="text-xs font-medium text-[var(--text-secondary)]">
                    Provas no recorte
                  </p>
                  <p className="mt-1 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                    {overview.totalExamsCount}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                    {overview.validQuestions} questões válidas
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <DistributionDonutChart
                  totalQuestions={overview.totalQuestions}
                  correctCount={overview.correctCount}
                  incorrectCount={overview.incorrectCount}
                  blankCount={overview.blankCount}
                  voidCount={overview.voidCount}
                  pendingCount={overview.pendingCount}
                  overallAccuracyPct={overview.overallAccuracyPct}
                />

                {radarSubjects.length >= 3 && radarSubjects.length <= 10 ? (
                  <SubjectRadarChart subjects={radarSubjects} />
                ) : (
                  <div className="prism-surface flex flex-col justify-center rounded-[var(--radius-lg)] p-6">
                    <p className="text-xs font-medium text-[var(--text-secondary)]">
                      Resumo do recorte selecionado
                    </p>
                    <p className="mt-2 text-sm text-[var(--text-primary)]">
                      {examId
                        ? 'Exibindo exclusivamente os resultados da prova selecionada acima, sem misturar resoluções avulsas de cadernos.'
                        : 'Exibindo o consolidado de todas as suas provas corrigidas. Escolha uma prova individual em "Filtrar por prova" para ver indicadores e nota líquida isolados.'}
                    </p>
                  </div>
                )}
              </div>

              <section aria-labelledby="subjects-heading" className="space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <h2
                    id="subjects-heading"
                    className="text-base font-semibold text-[var(--text-primary)]"
                  >
                    Por Matéria e Assunto
                  </h2>
                  <select
                    aria-label="Ordenar matérias"
                    value={subjectSort}
                    onChange={(e) => setSubjectSort(e.target.value as SubjectSort)}
                    className="h-9 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)]"
                  >
                    <option value="lowest">Menor aproveitamento</option>
                    <option value="highest">Maior aproveitamento</option>
                    <option value="most">Mais questões</option>
                  </select>
                </div>

                {sortedSubjects.length === 0 ? (
                  <Card>
                    <CardContent className="py-10 text-center text-sm text-[var(--text-secondary)]">
                      Nenhuma matéria classificada nas provas selecionadas.
                    </CardContent>
                  </Card>
                ) : (
                  <div className="space-y-2.5">
                    {sortedSubjects.map((subject) => (
                      <SubjectRow key={subject.id} subject={subject} />
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      ) : (
        /* ================================================================== */
        /* ABA 2 — QUESTOES DA PLATAFORMA (CADERNOS / TREINOS)                */
        /* ================================================================== */
        <div
          aria-busy={isLoadingPlatform || undefined}
          className={cn(
            'space-y-6 transition-opacity duration-150',
            isLoadingPlatform && 'opacity-60',
          )}
        >
          {/* Filtros de periodo, pasta e caderno */}
          <div className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Período">
              {PERIOD_OPTIONS.map((opt) => {
                const active = period === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      void applyPlatformFilters({ period: opt.id, folderId, notebookId })
                    }
                    className={cn(
                      'rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                      active
                        ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filtrar por pasta"
                value={folderId}
                onChange={(e) =>
                  void applyPlatformFilters({
                    period,
                    folderId: e.target.value,
                    notebookId: '',
                  })
                }
                className="h-9 max-w-[200px] rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-xs text-[var(--text-primary)]"
              >
                <option value="">Todas as pastas</option>
                {platformData.availableFilters.folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filtrar por caderno"
                value={notebookId}
                onChange={(e) =>
                  void applyPlatformFilters({ period, folderId, notebookId: e.target.value })
                }
                className="h-9 max-w-[220px] rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-xs text-[var(--text-primary)]"
              >
                <option value="">Todos os cadernos</option>
                {notebooksForFolder.map((nb) => (
                  <option key={nb.id} value={nb.id}>
                    {nb.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {platformError ? <Alert variant="error">{platformError}</Alert> : null}

          {/* KPIs proprios das Questoes da Plataforma */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="prism-surface rounded-[var(--radius-lg)] p-4">
              <p className="text-xs font-medium text-[var(--text-secondary)]">
                Questões resolvidas
              </p>
              <p className="mt-1 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                {platformData.overview.totalResolved}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                {platformData.overview.totalAttempts} tentativas registradas
              </p>
            </div>

            <div className="prism-surface rounded-[var(--radius-lg)] p-4">
              <p className="inline-flex items-center gap-1 text-xs font-medium text-[var(--status-correct-fg)]">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Acertos
              </p>
              <p className="mt-1 text-2xl font-bold text-[var(--status-correct-fg)] tabular-nums">
                {platformData.overview.correctCount}
              </p>
            </div>

            <div className="prism-surface rounded-[var(--radius-lg)] p-4">
              <p className="inline-flex items-center gap-1 text-xs font-medium text-[var(--status-incorrect-fg)]">
                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Erros
              </p>
              <p className="mt-1 text-2xl font-bold text-[var(--status-incorrect-fg)] tabular-nums">
                {platformData.overview.incorrectCount}
              </p>
            </div>

            <div className="prism-surface rounded-[var(--radius-lg)] p-4">
              <p className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
                <Target className="h-3.5 w-3.5" aria-hidden="true" />
                Aproveitamento
              </p>
              <p className="mt-1 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                {formatPctHuman(platformData.overview.accuracyPct)}
              </p>
              <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                <Star className="h-3 w-3 text-amber-500" aria-hidden="true" />
                {platformData.overview.favoritesCount} favoritas
              </p>
            </div>
          </div>

          {platformData.overview.totalResolved === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-14 text-center">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Nenhuma questão resolvida neste filtro
                </h2>
                <p className="mt-1 max-w-md text-sm text-[var(--text-secondary)]">
                  Resolva questões nos seus cadernos em Questões para acompanhar aqui sua evolução
                  separada das provas corrigidas.
                </p>
                <Link
                  href="/questoes"
                  className="mt-5 inline-flex h-10 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-4 text-sm font-medium text-white hover:bg-[var(--brand-primary-hover)]"
                >
                  Ir para Questões
                </Link>
              </CardContent>
            </Card>
          ) : (
            <>
              {/* Volume por periodo (barras responsivas) */}
              {platformData.dailyVolume.length > 0 ? (
                <section className="prism-surface rounded-[var(--radius-lg)] p-5">
                  <h2 className="mb-4 text-sm font-semibold text-[var(--text-primary)]">
                    Volume de questões resolvidas por dia
                  </h2>
                  <div className="flex h-36 items-end gap-2">
                    {platformData.dailyVolume.map((pt) => {
                      const heightPct = Math.max(8, Math.round((pt.resolved / maxDailyVolume) * 100));
                      return (
                        <div
                          key={pt.date}
                          className="flex h-full flex-1 flex-col items-center justify-end gap-1"
                          title={`${pt.date}: ${pt.resolved} resolvidas (${pt.correct} acertos, ${pt.incorrect} erros)`}
                        >
                          <span className="text-[10px] font-medium text-[var(--text-secondary)] tabular-nums">
                            {pt.resolved}
                          </span>
                          <div
                            className="w-full max-w-[36px] rounded-t-sm bg-[var(--brand-primary)]/85 transition-all"
                            style={{ height: `${heightPct}%` }}
                          />
                          <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
                            {pt.date.slice(5)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {/* Breakdown por Materia e Assunto */}
              <section className="space-y-3">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Por Matéria e Assunto (Cadernos)
                </h2>
                <div className="space-y-2.5">
                  {platformData.subjects.map((sub) => (
                    <PlatformSubjectRow key={sub.subjectName} subject={sub} />
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
      )}
    </div>
  );
}
