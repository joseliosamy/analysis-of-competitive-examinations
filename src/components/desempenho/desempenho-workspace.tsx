'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { ChevronDown, ChevronRight, Filter, Loader2, Plus, RotateCcw } from 'lucide-react';
import { SegmentedStatusBar, StatusCountersRow } from '@/components/results/result-status';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

const DistributionDonutChart = dynamic(
  () =>
    import('@/components/dashboard/distribution-donut-chart').then((m) => m.DistributionDonutChart),
  { loading: () => <Skeleton className="h-56 w-full" /> },
);

const SubjectRadarChart = dynamic(
  () => import('./subject-radar-chart').then((m) => m.SubjectRadarChart),
  { loading: () => <Skeleton className="h-64 w-full" /> },
);
import { formatPctHuman, normalizeSubjectDisplayName } from '@/lib/human-formatters';
import type { DashboardAnalyticsDto } from '@/modules/analytics/service';
import type { SubjectPerformanceNode, TopicPerformanceNode } from '@/modules/assessment/rollup';

interface DesempenhoWorkspaceProps {
  initialData: DashboardAnalyticsDto;
}

type SubjectSort = 'lowest' | 'highest' | 'most';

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

export function DesempenhoWorkspace({ initialData }: DesempenhoWorkspaceProps) {
  const [data, setData] = React.useState<DashboardAnalyticsDto>(initialData);
  const [examId, setExamId] = React.useState(initialData.activeFilters.examId ?? '');
  const [board, setBoard] = React.useState(initialData.activeFilters.board ?? '');
  const [contest, setContest] = React.useState(initialData.activeFilters.contest ?? '');
  const [showMoreFilters, setShowMoreFilters] = React.useState(false);
  const [subjectSort, setSubjectSort] = React.useState<SubjectSort>('lowest');
  const [isLoading, setIsLoading] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  async function applyFilters(next: { examId: string; board: string; contest: string }) {
    setExamId(next.examId);
    setBoard(next.board);
    setContest(next.contest);
    setIsLoading(true);
    setErrorMessage(null);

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
        setErrorMessage(payload.error?.message ?? 'Não foi possível atualizar o desempenho.');
        return;
      }
      setData(payload.data.dashboard);
    } catch {
      setErrorMessage('Erro de comunicação ao carregar seu desempenho.');
    } finally {
      setIsLoading(false);
    }
  }

  const hasFilters = Boolean(examId || board || contest);
  const { overview, taxonomyRollup, availableFilters } = data;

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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Desempenho
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Veja seu aproveitamento consolidado por matéria, assunto e subassunto.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrar por prova"
            value={examId}
            onChange={(e) => void applyFilters({ examId: e.target.value, board, contest })}
            className="h-9 max-w-[240px] rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)]"
          >
            <option value="">Todas as provas</option>
            {availableFilters.exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.name}
              </option>
            ))}
          </select>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setShowMoreFilters((p) => !p)}
          >
            <Filter className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Filtros
          </Button>

          {hasFilters ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void applyFilters({ examId: '', board: '', contest: '' })}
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
              onChange={(e) => void applyFilters({ examId, board, contest: e.target.value })}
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
              onChange={(e) => void applyFilters({ examId, board: e.target.value, contest })}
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

      {errorMessage ? <Alert variant="error">{errorMessage}</Alert> : null}

      {isLoading ? (
        <div
          role="status"
          aria-live="polite"
          className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-secondary)]"
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--brand-primary)]" aria-hidden="true" />
          Atualizando indicadores...
        </div>
      ) : null}

      <div
        aria-busy={isLoading || undefined}
        className={isLoading ? 'space-y-6 opacity-60 transition-opacity duration-150' : 'space-y-6 transition-opacity duration-150'}
      >
      {overview.totalExamsCount === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-14 text-center">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Ainda não há dados de desempenho
            </h2>
            <p className="mt-1 max-w-md text-sm text-[var(--text-secondary)]">
              Adicione sua primeira prova para acompanhar seu aproveitamento por matéria e assunto.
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
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-1">
                <div className="prism-surface rounded-[var(--radius-lg)] p-5">
                  <p className="text-xs font-medium text-[var(--text-secondary)]">
                    Aproveitamento geral
                  </p>
                  <p className="mt-1 text-3xl font-bold text-[var(--text-primary)] tabular-nums">
                    {formatPctHuman(overview.overallAccuracyPct)}
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-secondary)] tabular-nums">
                    Precisão nas respondidas: {formatPctHuman(overview.answeredPrecisionPct)}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="prism-surface rounded-[var(--radius-lg)] p-4">
                    <p className="text-xs font-medium text-[var(--text-secondary)]">
                      Questões válidas
                    </p>
                    <p className="mt-1 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                      {overview.validQuestions.toLocaleString('pt-BR')}
                    </p>
                  </div>
                  <div className="prism-surface rounded-[var(--radius-lg)] p-4">
                    <p className="text-xs font-medium text-[var(--text-secondary)]">
                      Provas no recorte
                    </p>
                    <p className="mt-1 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                      {overview.totalExamsCount}
                    </p>
                  </div>
                </div>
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
    </div>
  );
}
