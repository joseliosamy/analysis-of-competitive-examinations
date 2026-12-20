'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  AlertTriangle,
  ClipboardCheck,
  ExternalLink,
  Filter,
  FolderTree,
  History,
  RefreshCw,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EXAM_STATUS_META, formatPctOrDash, formatScorePtBr } from '@/components/exams/formatters';
import type { DashboardStatusScope, SubjectSortOption } from '@/modules/analytics/schemas';
import type { DashboardAnalyticsDto } from '@/modules/analytics/service';
import { DashboardTaxonomyExplorer } from './dashboard-taxonomy-explorer';
import { DistributionDonutChart } from './distribution-donut-chart';
import { SubjectAccuracyChart } from './subject-accuracy-chart';

interface DashboardWorkspaceProps {
  userName: string;
  initialData: DashboardAnalyticsDto;
}

interface FilterState {
  examId: string;
  contest: string;
  board: string;
  subjectId: string;
  statusScope: DashboardStatusScope;
}

function buildQueryString(filters: FilterState): string {
  const params = new URLSearchParams();
  if (filters.examId) params.set('examId', filters.examId);
  if (filters.contest) params.set('contest', filters.contest);
  if (filters.board) params.set('board', filters.board);
  if (filters.subjectId) params.set('subjectId', filters.subjectId);
  if (filters.statusScope && filters.statusScope !== 'ALL') {
    params.set('statusScope', filters.statusScope);
  }
  return params.toString();
}

export function DashboardWorkspace({ userName, initialData }: DashboardWorkspaceProps) {
  const [data, setData] = React.useState<DashboardAnalyticsDto>(initialData);
  const [filters, setFilters] = React.useState<FilterState>(() => ({
    examId: initialData.activeFilters.examId ?? '',
    contest: initialData.activeFilters.contest ?? '',
    board: initialData.activeFilters.board ?? '',
    subjectId: initialData.activeFilters.subjectId ?? '',
    statusScope: initialData.activeFilters.statusScope,
  }));
  const [subjectSort, setSubjectSort] = React.useState<SubjectSortOption>('lowest_accuracy');
  const [isLoading, setIsLoading] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const activeFilterCount =
    (filters.examId ? 1 : 0) +
    (filters.contest ? 1 : 0) +
    (filters.board ? 1 : 0) +
    (filters.subjectId ? 1 : 0) +
    (filters.statusScope !== 'ALL' ? 1 : 0);

  async function applyFilters(nextFilters: FilterState) {
    setFilters(nextFilters);
    setErrorMessage(null);
    setIsLoading(true);

    const qs = buildQueryString(nextFilters);
    const nextUrl = qs ? `/dashboard?${qs}` : '/dashboard';
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', nextUrl);
    }

    try {
      const response = await fetch(`/api/analytics/dashboard${qs ? `?${qs}` : ''}`, {
        cache: 'no-store',
      });
      const payload = (await response.json()) as {
        ok: boolean;
        data?: { dashboard: DashboardAnalyticsDto };
        error?: { message: string };
      };

      if (!response.ok || !payload.ok || !payload.data) {
        setErrorMessage(
          payload.error?.message ?? 'Não foi possível carregar os indicadores do dashboard.',
        );
        return;
      }

      setData(payload.data.dashboard);
    } catch {
      setErrorMessage('Erro de comunicação ao atualizar o dashboard. Tente novamente.');
    } finally {
      setIsLoading(false);
    }
  }

  function handleClearFilters() {
    void applyFilters({
      examId: '',
      contest: '',
      board: '',
      subjectId: '',
      statusScope: 'ALL',
    });
  }

  const { overview, scoreSummary, taxonomyRollup, examsBreakdown } = data;

  return (
    <div className="space-y-6">
      {/* Cabecalho */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Olá, {userName}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Dashboard de desempenho consolidado diretamente do Motor de Avaliação (v
            {data.engineVersion}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/imports"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-4 text-sm font-medium whitespace-nowrap text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            Importar Prova
          </Link>
          <Link
            href="/exams"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-medium whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)]"
          >
            <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
            Provas
          </Link>
          <Link
            href="/history"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-medium whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)]"
          >
            <History className="h-4 w-4" aria-hidden="true" />
            Histórico e Evolução
          </Link>
          <Link
            href="/taxonomy"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-medium whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)]"
          >
            <FolderTree className="h-4 w-4" aria-hidden="true" />
            Taxonomia
          </Link>
        </div>
      </div>

      {/* Estado Onboarding: Usuario ainda nao possui nenhuma prova cadastrada */}
      {!data.hasAnyExams ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <ClipboardCheck className="h-11 w-11 text-[var(--brand-primary)]" aria-hidden="true" />
            <h2 className="mt-4 text-lg font-semibold text-[var(--text-primary)]">
              Seu dashboard será preenchido assim que você importar e avaliar sua primeira prova
            </h2>
            <p className="mt-1.5 max-w-lg text-sm text-[var(--text-secondary)]">
              Importe um caderno de questões em JSON usando o Prompt Mestre, registre suas respostas
              e acompanhe aproveitamento, precisão e pontos fortes/fracos por matéria e subassunto.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                href="/imports"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-5 text-sm font-medium text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                Importar Primeira Prova (JSON)
              </Link>
              <Link
                href="/taxonomy"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)]"
              >
                <FolderTree className="h-4 w-4" aria-hidden="true" />
                Organizar Taxonomia
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Barra de Filtros Reais */}
          <Card>
            <CardHeader className="flex-row items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <div className="flex items-center gap-2">
                <Filter className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
                <CardTitle>Filtros do Dashboard</CardTitle>
                {activeFilterCount > 0 ? (
                  <Badge variant="info" className="tabular-nums">
                    {activeFilterCount} ativo(s)
                  </Badge>
                ) : null}
              </div>

              {activeFilterCount > 0 ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleClearFilters}
                  disabled={isLoading}
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Limpar filtros
                </Button>
              ) : null}
            </CardHeader>

            <CardContent className="grid grid-cols-1 gap-3 pt-4 sm:grid-cols-2 lg:grid-cols-5">
              <div className="space-y-1">
                <label
                  htmlFor="filter-exam"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Prova
                </label>
                <select
                  id="filter-exam"
                  value={filters.examId}
                  disabled={isLoading}
                  onChange={(e) => void applyFilters({ ...filters, examId: e.target.value })}
                  className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                >
                  <option value="">Todas as provas ({data.availableFilters.exams.length})</option>
                  {data.availableFilters.exams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="filter-contest"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Concurso
                </label>
                <select
                  id="filter-contest"
                  value={filters.contest}
                  disabled={isLoading}
                  onChange={(e) => void applyFilters({ ...filters, contest: e.target.value })}
                  className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                >
                  <option value="">Todos os concursos</option>
                  {data.availableFilters.contests.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="filter-board"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Banca
                </label>
                <select
                  id="filter-board"
                  value={filters.board}
                  disabled={isLoading}
                  onChange={(e) => void applyFilters({ ...filters, board: e.target.value })}
                  className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                >
                  <option value="">Todas as bancas</option>
                  {data.availableFilters.boards.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="filter-subject"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Matéria
                </label>
                <select
                  id="filter-subject"
                  value={filters.subjectId}
                  disabled={isLoading}
                  onChange={(e) => void applyFilters({ ...filters, subjectId: e.target.value })}
                  className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                >
                  <option value="">Todas as matérias</option>
                  {data.availableFilters.subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="filter-status"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Situação
                </label>
                <select
                  id="filter-status"
                  value={filters.statusScope}
                  disabled={isLoading}
                  onChange={(e) =>
                    void applyFilters({
                      ...filters,
                      statusScope: e.target.value as DashboardStatusScope,
                    })
                  }
                  className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                >
                  <option value="ALL">Todas as situações</option>
                  <option value="EVALUATED">Avaliadas / Recalculadas</option>
                  <option value="IN_PROGRESS">Em andamento / Rascunho</option>
                </select>
              </div>
            </CardContent>
          </Card>

          {/* Estado de Erro com Recuperacao */}
          {errorMessage ? (
            <Alert
              variant="error"
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void applyFilters(filters)}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Tentar novamente
              </Button>
            </Alert>
          ) : null}

          {/* Skeleton de Carregamento */}
          {isLoading ? (
            <div
              aria-busy="true"
              aria-label="Carregando indicadores do dashboard"
              className="space-y-4"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-28 animate-pulse rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                  />
                ))}
              </div>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="h-64 animate-pulse rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
                <div className="h-64 animate-pulse rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
              </div>
            </div>
          ) : overview.totalQuestions === 0 ? (
            /* Estado Vazio apos Filtragem */
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                <Filter className="h-8 w-8 text-[var(--text-muted)]" aria-hidden="true" />
                <h2 className="mt-3 text-base font-semibold text-[var(--text-primary)]">
                  Nenhum resultado encontrado para os filtros aplicados
                </h2>
                <p className="mt-1 max-w-md text-xs text-[var(--text-secondary)]">
                  Ajuste a combinação de prova, concurso, banca, matéria ou situação, ou limpe os
                  filtros para visualizar todo o seu histórico.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleClearFilters}
                  className="mt-4"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Limpar filtros
                </Button>
              </CardContent>
            </Card>
          ) : (
            <>
              {/* Faixa de KPIs Principais */}
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card>
                  <CardContent className="pt-5">
                    <dt className="text-xs font-medium text-[var(--text-secondary)]">
                      Aproveitamento Geral
                    </dt>
                    <dd
                      className="mt-1 text-2xl font-bold text-[var(--text-primary)] tabular-nums"
                      title={
                        overview.overallAccuracyPct === null
                          ? 'Nenhuma questão válida avaliada neste filtro (N/A)'
                          : 'Acertos divididos por questões válidas (Acertos + Erros + Brancos)'
                      }
                    >
                      {formatPctOrDash(overview.overallAccuracyPct)}
                    </dd>
                    <p className="mt-1 text-xs text-[var(--text-secondary)] tabular-nums">
                      {overview.correctCount} acerto(s) em {overview.validQuestions} válida(s)
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="pt-5">
                    <dt className="text-xs font-medium text-[var(--text-secondary)]">
                      Precisão nas Respondidas
                    </dt>
                    <dd
                      className="mt-1 text-2xl font-bold text-[var(--text-primary)] tabular-nums"
                      title={
                        overview.answeredPrecisionPct === null
                          ? 'Nenhuma questão respondida neste filtro (N/A)'
                          : 'Acertos divididos por questões respondidas (Acertos + Erros)'
                      }
                    >
                      {formatPctOrDash(overview.answeredPrecisionPct)}
                    </dd>
                    <p className="mt-1 text-xs text-[var(--text-secondary)] tabular-nums">
                      {overview.answeredQuestions} respondida(s) · Taxa resp.:{' '}
                      {formatPctOrDash(overview.responseRatePct)}
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="pt-5">
                    <dt className="text-xs font-medium text-[var(--text-secondary)]">
                      Provas e Questões
                    </dt>
                    <dd className="mt-1 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                      {overview.totalQuestions}{' '}
                      <span className="text-sm font-normal text-[var(--text-secondary)]">
                        questão(ões)
                      </span>
                    </dd>
                    <p className="mt-1 text-xs text-[var(--text-secondary)] tabular-nums">
                      {overview.totalExamsCount} prova(s) ({overview.evaluatedExamsCount}{' '}
                      avaliada(s)
                      {overview.inProgressExamsCount > 0
                        ? ` · ${overview.inProgressExamsCount} em andamento`
                        : ''}
                      )
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="pt-5">
                    <dt className="text-xs font-medium text-[var(--text-secondary)]">
                      Pontuação Consolidada
                    </dt>
                    {scoreSummary.isComparable &&
                    scoreSummary.netScore !== null &&
                    scoreSummary.maxPossibleScore !== null ? (
                      <>
                        <dd className="mt-1 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                          {formatScorePtBr(scoreSummary.netScore)}{' '}
                          <span className="text-sm font-normal text-[var(--text-secondary)]">
                            / {formatScorePtBr(scoreSummary.maxPossibleScore)} pts
                          </span>
                        </dd>
                        <p
                          className="mt-1 truncate text-[11px] text-[var(--text-secondary)]"
                          title={scoreSummary.ruleLabel ?? undefined}
                        >
                          {scoreSummary.ruleLabel}
                        </p>
                      </>
                    ) : (
                      <>
                        <dd className="mt-1 text-lg font-semibold text-[var(--text-primary)]">
                          Escalas distintas
                        </dd>
                        <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                          Regras de pontuação incompatíveis não são somadas (BR-009).
                        </p>
                      </>
                    )}
                  </CardContent>
                </Card>
              </dl>

              {/* Banner condicional de pendencias */}
              {overview.pendingCount > 0 || taxonomyRollup.unclassified.questionIds.length > 0 ? (
                <Alert variant="warning" className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <div className="text-xs">
                    <p className="font-semibold">Atenção a dados parciais no recorte atual</p>
                    <p className="mt-0.5 tabular-nums">
                      {overview.pendingCount > 0
                        ? `${overview.pendingCount} questão(ões) pendente(s) (sem resposta informada ou sem gabarito oficial — excluídas de questões válidas). `
                        : ''}
                      {taxonomyRollup.unclassified.questionIds.length > 0
                        ? `${taxonomyRollup.unclassified.questionIds.length} questão(ões) sem classificação taxonômica (isoladas na seção inferior).`
                        : ''}
                    </p>
                  </div>
                </Alert>
              ) : null}

              {/* Grade de Graficos (Distribuicao + Aproveitamento por Materia) */}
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

                <SubjectAccuracyChart
                  subjects={taxonomyRollup.subjects}
                  sortBy={subjectSort}
                  onChangeSortBy={setSubjectSort}
                  onSelectSubject={(subjectId) =>
                    void applyFilters({
                      ...filters,
                      subjectId: filters.subjectId === subjectId ? '' : subjectId,
                    })
                  }
                />
              </div>

              {/* Pontuacao Individual por Prova (Contextualizada conforme BR-009) */}
              <Card>
                <CardHeader className="border-b border-[var(--border-subtle)] pb-3">
                  <CardTitle>Provas no Recorte ({examsBreakdown.length})</CardTitle>
                  {!scoreSummary.isComparable && scoreSummary.reason ? (
                    <p className="text-xs text-[var(--text-secondary)]">{scoreSummary.reason}</p>
                  ) : (
                    <p className="text-xs text-[var(--text-secondary)]">
                      Resultados individuais com regra de pontuação e acesso direto ao detalhamento.
                    </p>
                  )}
                </CardHeader>
                <CardContent className="divide-y divide-[var(--border-subtle)] pt-2">
                  {examsBreakdown.map((item) => {
                    const st = EXAM_STATUS_META[item.status] ?? {
                      label: item.status,
                      variant: 'neutral' as const,
                    };
                    return (
                      <div
                        key={item.examId}
                        className="flex flex-col gap-2 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              href={`/exams/${item.examId}`}
                              className="text-sm font-semibold text-[var(--brand-primary)] hover:underline"
                            >
                              {item.examName}
                            </Link>
                            <Badge variant={st.variant}>{st.label}</Badge>
                          </div>
                          <p className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                            {[item.contestName, item.board].filter(Boolean).join(' · ') ||
                              'Sem banca'}{' '}
                            · {item.takenAt} · {item.ruleLabel}
                          </p>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2 tabular-nums">
                          <Badge variant="correct">
                            Aprov.: {formatPctOrDash(item.summary.overallAccuracyPct)}
                          </Badge>
                          <Badge variant="neutral">
                            {formatScorePtBr(item.summary.netScore)} /{' '}
                            {formatScorePtBr(item.summary.maxPossibleScore)} pts
                          </Badge>
                          <Link
                            href={`/exams/${item.examId}`}
                            className="inline-flex items-center gap-1 font-medium text-[var(--brand-primary)] hover:underline"
                          >
                            Detalhes
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>

              {/* Exploracao Hierarquica de Materias, Assuntos e Subassuntos */}
              <DashboardTaxonomyExplorer
                rollup={taxonomyRollup}
                unclassifiedByExam={data.unclassifiedByExam}
                showScores={scoreSummary.isComparable}
                sortBy={subjectSort}
                onChangeSortBy={setSubjectSort}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
