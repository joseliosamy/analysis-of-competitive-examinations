'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  GitCompare,
  Info,
  Loader2,
  Table as TableIcon,
  X,
} from 'lucide-react';
import { formatPctOrDash, formatScorePtBr } from '@/components/exams/formatters';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type {
  ComparisonExamColumnDto,
  ComparisonNodeExamCellDto,
  ExamComparisonDto,
  SubjectComparisonRowDto,
  TopicComparisonNodeDto,
} from '@/modules/history/analytics-rules';
import {
  type ComparisonMetric,
  MAX_COMPARE_EXAMS,
  MIN_COMPARE_EXAMS,
} from '@/modules/history/schemas';
import type { HistorySelectableExamDto } from '@/modules/history/service';
import { DeltaBadge } from './evolution-chart-panel';
import {
  EXAM_ORIGIN_LABELS,
  formatIsoDatePtBr,
  formatRelativeVariationPct,
  HISTORY_VISUAL_STATE_META,
} from './history-formatters';

interface HistoryCompareWorkspaceProps {
  initialSelectedIds: string[];
  initialComparison: ExamComparisonDto | null;
  selectableExams: HistorySelectableExamDto[];
  initialError?: string | null;
}

const METRIC_LABELS: Record<ComparisonMetric, string> = {
  OVERALL_ACCURACY: 'Aproveitamento Geral (%)',
  ANSWERED_PRECISION: 'Precisão nas Respondidas (%)',
  RESPONSE_RATE: 'Taxa de Resposta (%)',
};

function readMetricFromSummary(
  summary: {
    overallAccuracyPct: number | null;
    answeredPrecisionPct: number | null;
    responseRatePct: number | null;
  },
  metric: ComparisonMetric,
): number | null {
  switch (metric) {
    case 'OVERALL_ACCURACY':
      return summary.overallAccuracyPct;
    case 'ANSWERED_PRECISION':
      return summary.answeredPrecisionPct;
    case 'RESPONSE_RATE':
      return summary.responseRatePct;
  }
}

function collectExpandableComparisonKeys(subjects: SubjectComparisonRowDto[]): Set<string> {
  const keys = new Set<string>();
  function walk(topics: TopicComparisonNodeDto[]) {
    for (const t of topics) {
      if (t.children.length > 0) {
        keys.add(`topic:${t.id}`);
        walk(t.children);
      }
    }
  }
  for (const s of subjects) {
    if (s.topics.length > 0) {
      keys.add(`subject:${s.id}`);
      walk(s.topics);
    }
  }
  return keys;
}

export function HistoryCompareWorkspace({
  initialSelectedIds,
  initialComparison,
  selectableExams,
  initialError = null,
}: HistoryCompareWorkspaceProps) {
  const router = useRouter();
  const [selectedIds, setSelectedIds] = React.useState<string[]>(initialSelectedIds);
  const [comparison, setComparison] = React.useState<ExamComparisonDto | null>(initialComparison);
  const [metric, setMetric] = React.useState<ComparisonMetric>('OVERALL_ACCURACY');
  const [showChartTable, setShowChartTable] = React.useState(false);
  const [expandedKeys, setExpandedKeys] = React.useState<Set<string>>(() => new Set());
  const [addExamId, setAddExamId] = React.useState('');
  const [isLoading, setIsLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(initialError);

  async function applySelection(nextIds: string[]) {
    setSelectedIds(nextIds);
    setError(null);

    if (nextIds.length === 0) {
      setComparison(null);
      router.replace('/history/compare', { scroll: false });
      return;
    }

    router.replace(`/history/compare?ids=${nextIds.join(',')}`, { scroll: false });

    if (nextIds.length < MIN_COMPARE_EXAMS) {
      setComparison(null);
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch(`/api/history/compare?ids=${nextIds.join(',')}`, {
        cache: 'no-store',
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { comparison: ExamComparisonDto };
        error?: { message: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? 'Não foi possível gerar a comparação.');
        setComparison(null);
        return;
      }
      setComparison(json.data.comparison);
    } catch {
      setError('Falha de rede ao consultar a comparação.');
    } finally {
      setIsLoading(false);
    }
  }

  function handleAddExam(idToAdd: string) {
    if (!idToAdd || selectedIds.includes(idToAdd) || selectedIds.length >= MAX_COMPARE_EXAMS) {
      return;
    }
    setAddExamId('');
    void applySelection([...selectedIds, idToAdd]);
  }

  function handleRemoveExam(idToRemove: string) {
    void applySelection(selectedIds.filter((id) => id !== idToRemove));
  }

  function toggleExpanded(key: string) {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const remainingSelectable = React.useMemo(
    () => selectableExams.filter((e) => !selectedIds.includes(e.examId)),
    [selectableExams, selectedIds],
  );

  const selectedExamsMeta = React.useMemo(() => {
    const byId = new Map(selectableExams.map((e) => [e.examId, e]));
    return selectedIds
      .map((id) => byId.get(id))
      .filter((item): item is HistorySelectableExamDto => Boolean(item));
  }, [selectableExams, selectedIds]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/history"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Voltar para Histórico
        </Link>
      </div>

      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
          Comparação entre Provas e Simulados
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Selecione de {MIN_COMPARE_EXAMS} a {MAX_COMPARE_EXAMS} avaliações para comparar
          indicadores gerais, matérias, assuntos e subassuntos sem misturar escalas brutas
          incompatíveis.
        </p>
      </div>

      {/* Painel de selecao de avaliacoes (§7.1 e §7.6) */}
      <Card>
        <CardHeader className="flex-col items-start gap-2 border-b border-[var(--border-subtle)] pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <GitCompare className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
            <CardTitle className="text-sm">
              Avaliações Selecionadas ({selectedIds.length} / {MAX_COMPARE_EXAMS})
            </CardTitle>
            {isLoading ? (
              <span className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Calculando comparação...
              </span>
            ) : null}
          </div>

          {selectedIds.length > 0 ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void applySelection([])}
            >
              Limpar comparação
            </Button>
          ) : null}
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          {selectableExams.length < MIN_COMPARE_EXAMS ? (
            <Alert variant="info" className="text-xs">
              Você possui {selectableExams.length} avaliação(ões) cadastrada(s). Importe ao menos{' '}
              {MIN_COMPARE_EXAMS} provas ou simulados para utilizar o comparador lado a lado.
            </Alert>
          ) : (
            <>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <label
                    htmlFor="compare-add-exam"
                    className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Adicionar avaliação à comparação
                  </label>
                  <select
                    id="compare-add-exam"
                    value={addExamId}
                    disabled={
                      selectedIds.length >= MAX_COMPARE_EXAMS || remainingSelectable.length === 0
                    }
                    onChange={(e) => handleAddExam(e.target.value)}
                    className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                  >
                    <option value="">
                      {selectedIds.length >= MAX_COMPARE_EXAMS
                        ? `Limite máximo de ${MAX_COMPARE_EXAMS} avaliações atingido`
                        : 'Escolha uma prova ou simulado para adicionar...'}
                    </option>
                    {remainingSelectable.map((ex) => (
                      <option key={ex.examId} value={ex.examId}>
                        {ex.name} · {formatIsoDatePtBr(ex.takenAt)}
                        {ex.board ? ` · ${ex.board}` : ''} · {ex.totalQuestions}q ·{' '}
                        {formatPctOrDash(ex.overallAccuracyPct)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {selectedExamsMeta.length > 0 ? (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {selectedExamsMeta.map((ex) => {
                    const stateMeta = HISTORY_VISUAL_STATE_META[ex.visualState];
                    return (
                      <div
                        key={ex.examId}
                        className="flex items-start justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              href={`/history/${ex.examId}`}
                              className="truncate font-semibold text-[var(--text-primary)] hover:text-[var(--brand-primary)] hover:underline"
                            >
                              {ex.name}
                            </Link>
                            <Badge variant={stateMeta.variant}>{stateMeta.label}</Badge>
                          </div>
                          <p className="text-[var(--text-secondary)] tabular-nums">
                            {formatIsoDatePtBr(ex.takenAt)}
                            {ex.contestName ? ` · ${ex.contestName}` : ''}
                            {ex.board ? ` · ${ex.board}` : ''} · {ex.totalQuestions}q ·{' '}
                            {formatPctOrDash(ex.overallAccuracyPct)}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRemoveExam(ex.examId)}
                          aria-label={`Remover ${ex.name} da comparação`}
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      {error ? (
        <Alert variant="error" className="text-xs">
          {error}
        </Alert>
      ) : null}

      {selectedIds.length < MIN_COMPARE_EXAMS && selectableExams.length >= MIN_COMPARE_EXAMS ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-[var(--text-secondary)]">
            Selecione pelo menos <strong>{MIN_COMPARE_EXAMS} avaliações</strong> acima para gerar o
            quadro comparativo completo.
          </CardContent>
        </Card>
      ) : null}

      {comparison ? (
        <div className="space-y-6">
          {/* Banner obrigatorio de comparabilidade de pontuacao (§7.3, BR-009, BR-021) */}
          <Alert
            variant={
              comparison.comparability.areRawScoresDirectlyComparable ? 'success' : 'warning'
            }
            className="text-xs"
          >
            <div className="flex items-start gap-2.5">
              {comparison.comparability.areRawScoresDirectlyComparable ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <div className="space-y-1.5">
                <p className="font-semibold">
                  {comparison.comparability.areRawScoresDirectlyComparable
                    ? 'Escalas de pontuação compatíveis'
                    : 'Escalas de pontuação bruta incompatíveis (BR-009 / BR-021)'}
                </p>
                <p>{comparison.comparability.guidanceMessage}</p>
                {comparison.comparability.incompatibilityReasons.length > 0 ? (
                  <ul className="list-disc space-y-0.5 pl-4">
                    {comparison.comparability.incompatibilityReasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>
          </Alert>

          {/* Resumo comparativo geral e seletor de metrica normalizada (§7.2, §7.4, §7.5) */}
          <Card>
            <CardHeader className="flex-col items-start gap-3 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Comparação Geral (Ordem Cronológica)</CardTitle>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Variações calculadas entre a avaliação mais antiga da seleção (base) e a mais
                  recente, diferenciando pontos percentuais (p.p.) de variação relativa (%).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="compare-metric-select" className="sr-only">
                  Métrica percentual principal
                </label>
                <select
                  id="compare-metric-select"
                  value={metric}
                  onChange={(e) => setMetric(e.target.value as ComparisonMetric)}
                  className="h-9 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)]"
                >
                  {(Object.keys(METRIC_LABELS) as ComparisonMetric[]).map((m) => (
                    <option key={m} value={m}>
                      {METRIC_LABELS[m]}
                    </option>
                  ))}
                </select>

                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setShowChartTable((prev) => !prev)}
                  aria-pressed={showChartTable}
                >
                  {showChartTable ? (
                    <>
                      <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                      Ver gráfico
                    </>
                  ) : (
                    <>
                      <TableIcon className="h-3.5 w-3.5" aria-hidden="true" />
                      Ver tabela
                    </>
                  )}
                </Button>
              </div>
            </CardHeader>

            <CardContent className="space-y-5 pt-5">
              {/* Destaques cronologicos base -> recente */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
                  <span className="text-xs text-[var(--text-secondary)]">
                    Diferença de Aproveitamento (p.p.)
                  </span>
                  <div className="mt-1.5 flex items-center gap-2">
                    <DeltaBadge
                      deltaPp={comparison.overallInsights.baselineToLatestAccuracyDeltaPp}
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                    Variação relativa:{' '}
                    {formatRelativeVariationPct(
                      comparison.overallInsights.baselineToLatestAccuracyRelativePct,
                    )}
                  </p>
                </div>

                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
                  <span className="text-xs text-[var(--text-secondary)]">
                    Diferença de Precisão nas Respondidas
                  </span>
                  <div className="mt-1.5 flex items-center gap-2">
                    <DeltaBadge
                      deltaPp={comparison.overallInsights.baselineToLatestPrecisionDeltaPp}
                    />
                  </div>
                </div>

                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
                  <span className="text-xs text-[var(--text-secondary)]">
                    Diferença de Acertos / Questões
                  </span>
                  <p className="mt-1 text-sm font-bold text-[var(--text-primary)] tabular-nums">
                    {comparison.overallInsights.baselineToLatestCorrectDelta >= 0 ? '+' : ''}
                    {comparison.overallInsights.baselineToLatestCorrectDelta} acertos (
                    {comparison.overallInsights.baselineToLatestQuestionsDelta >= 0 ? '+' : ''}
                    {comparison.overallInsights.baselineToLatestQuestionsDelta} questões)
                  </p>
                </div>
              </div>

              {/* Grafico de barras comparativo ou tabela acessivel */}
              {!showChartTable ? (
                <div className="space-y-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                  <p className="text-xs font-semibold text-[var(--text-secondary)]">
                    {METRIC_LABELS[metric]} por avaliação
                  </p>
                  {comparison.exams.map((ex, idx) => {
                    const val = readMetricFromSummary(ex.summary, metric);
                    const widthPct = val !== null ? Math.min(100, Math.max(0, val)) : 0;
                    return (
                      <div key={ex.examId} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-medium text-[var(--text-primary)]">
                            {idx + 1}. {ex.examName} ({formatIsoDatePtBr(ex.takenAt)})
                          </span>
                          <span className="shrink-0 font-bold text-[var(--text-primary)] tabular-nums">
                            {formatPctOrDash(val)}
                          </span>
                        </div>
                        <div className="h-3 w-full overflow-hidden rounded-full bg-[var(--bg-surface-subtle)]">
                          <div
                            className="h-full rounded-full bg-[var(--brand-primary)] transition-all"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-subtle)]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]">
                      <tr>
                        <th className="px-3 py-2.5 font-semibold">Avaliação</th>
                        <th className="px-3 py-2.5 font-semibold">Data</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Aproveitamento</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Precisão</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Acertos/Válidas</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Erros / Brancos</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Nota (escala)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {comparison.exams.map((ex) => (
                        <tr key={ex.examId}>
                          <td className="px-3 py-2.5 font-medium text-[var(--text-primary)]">
                            {ex.examName}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">
                            {formatIsoDatePtBr(ex.takenAt)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                            {formatPctOrDash(ex.summary.overallAccuracyPct)}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {formatPctOrDash(ex.summary.answeredPrecisionPct)}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {ex.summary.correctCount} / {ex.summary.validQuestions}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {ex.summary.incorrectCount} / {ex.summary.blankCount}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {formatScorePtBr(ex.summary.netScore)} /{' '}
                            {formatScorePtBr(ex.summary.maxPossibleScore)} pts
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Cards individuais de cada avaliacao comparada */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {comparison.exams.map((ex, idx) => {
                  const stateMeta = HISTORY_VISUAL_STATE_META[ex.visualState];
                  const isHighest =
                    comparison.overallInsights.highestAccuracyExamId === ex.examId &&
                    comparison.exams.length > 1;
                  return (
                    <div
                      key={ex.examId}
                      className="space-y-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="neutral">#{idx + 1}</Badge>
                          <Link
                            href={`/history/${ex.examId}`}
                            className="text-sm font-bold text-[var(--text-primary)] hover:text-[var(--brand-primary)] hover:underline"
                          >
                            {ex.examName}
                          </Link>
                        </div>
                        <Badge variant={stateMeta.variant}>{stateMeta.label}</Badge>
                      </div>

                      <p className="text-[var(--text-secondary)]">
                        {[
                          formatIsoDatePtBr(ex.takenAt),
                          ex.contestName,
                          ex.board,
                          EXAM_ORIGIN_LABELS[ex.originType] ?? ex.originType,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>

                      <div className="grid grid-cols-2 gap-2 pt-1 tabular-nums sm:grid-cols-3">
                        <div className="rounded bg-[var(--bg-surface-subtle)] p-2">
                          <span className="text-[11px] text-[var(--text-secondary)]">
                            Aproveitamento
                          </span>
                          <p className="font-bold text-[var(--text-primary)]">
                            {formatPctOrDash(ex.summary.overallAccuracyPct)}
                            {isHighest ? ' (maior)' : ''}
                          </p>
                        </div>
                        <div className="rounded bg-[var(--bg-surface-subtle)] p-2">
                          <span className="text-[11px] text-[var(--text-secondary)]">
                            Nota individual
                          </span>
                          <p className="font-bold text-[var(--text-primary)]">
                            {formatScorePtBr(ex.summary.netScore)} /{' '}
                            {formatScorePtBr(ex.summary.maxPossibleScore)}
                          </p>
                        </div>
                        <div className="rounded bg-[var(--bg-surface-subtle)] p-2 sm:col-span-1">
                          <span className="text-[11px] text-[var(--text-secondary)]">
                            C / E / B / A
                          </span>
                          <p className="font-semibold text-[var(--text-primary)]">
                            {ex.summary.correctCount} / {ex.summary.incorrectCount} /{' '}
                            {ex.summary.blankCount} / {ex.summary.voidCount}
                          </p>
                        </div>
                      </div>

                      <p className="text-[11px] text-[var(--text-muted)]">
                        Regra da prova: {ex.ruleLabel}
                      </p>
                    </div>
                  );
                })}
              </div>

              {comparison.overallInsights.contextNotes.length > 0 ? (
                <Alert variant="info" className="text-xs">
                  <div className="flex items-start gap-2">
                    <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <ul className="list-disc space-y-1 pl-4">
                      {comparison.overallInsights.contextNotes.map((note) => (
                        <li key={note}>{note}</li>
                      ))}
                    </ul>
                  </div>
                </Alert>
              ) : null}
            </CardContent>
          </Card>

          {/* Comparacao por Materia, Assunto e Subassunto em profundidade ilimitada (§8 e §9) */}
          <Card>
            <CardHeader className="flex-col items-start gap-3 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>
                  Comparação por Matéria, Assunto e Subassunto ({METRIC_LABELS[metric]})
                </CardTitle>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Correspondência por identificador estável da taxonomia (BR-013), consolidação sem
                  contagem dupla (BR-015) e indicação explícita <strong>—</strong> quando o conteúdo
                  não esteve presente na prova (BR-021).
                </p>
              </div>

              {comparison.subjects.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setExpandedKeys(collectExpandableComparisonKeys(comparison.subjects))
                    }
                  >
                    <ChevronsUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                    Expandir assuntos
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setExpandedKeys(new Set())}
                  >
                    <ChevronsDownUp className="h-3.5 w-3.5" aria-hidden="true" />
                    Recolher tudo
                  </Button>
                </div>
              ) : null}
            </CardHeader>

            <CardContent className="space-y-3 pt-5">
              {comparison.subjects.length === 0 ? (
                <p className="py-8 text-center text-sm text-[var(--text-secondary)]">
                  Nenhuma questão classificada na taxonomia foi encontrada nas avaliações
                  selecionadas.
                </p>
              ) : (
                comparison.subjects.map((subj) => {
                  const key = `subject:${subj.id}`;
                  const hasTopics = subj.topics.length > 0;
                  const isExpanded = expandedKeys.has(key);

                  return (
                    <div
                      key={subj.id}
                      className="space-y-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5"
                    >
                      <ComparisonNodeBlock
                        title={subj.name}
                        subtitle={`${subj.examsAppearedCount} de ${comparison.exams.length} avaliações · ${subj.totalValidQuestionsAcrossExams} questões válidas`}
                        isLowSample={subj.isLowSample}
                        hasChildren={hasTopics}
                        isExpanded={isExpanded}
                        onToggle={() => toggleExpanded(key)}
                        exams={comparison.exams}
                        perExam={subj.perExam}
                        metric={metric}
                        deltaPp={subj.deltaFirstToLastPp}
                        relativePct={subj.relativeChangeFirstToLastPct}
                      />

                      {hasTopics && isExpanded ? (
                        <div className="space-y-2 border-t border-[var(--border-subtle)] pt-2.5">
                          {subj.topics.map((topic) => (
                            <TopicComparisonSubtree
                              key={topic.id}
                              node={topic}
                              exams={comparison.exams}
                              metric={metric}
                              expandedKeys={expandedKeys}
                              onToggle={toggleExpanded}
                            />
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}

              {comparison.unclassified.examsAppearedCount > 0 ? (
                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3.5">
                  <ComparisonNodeBlock
                    title="Questões Sem Classificação Taxonômica"
                    subtitle={`Presentes em ${comparison.unclassified.examsAppearedCount} de ${comparison.exams.length} avaliações selecionadas`}
                    isLowSample={false}
                    hasChildren={false}
                    isExpanded={false}
                    onToggle={() => {}}
                    exams={comparison.exams}
                    perExam={comparison.unclassified.perExam}
                    metric={metric}
                    deltaPp={comparison.unclassified.deltaFirstToLastPp}
                    relativePct={null}
                  />
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}

function TopicComparisonSubtree({
  node,
  exams,
  metric,
  expandedKeys,
  onToggle,
}: {
  node: TopicComparisonNodeDto;
  exams: ComparisonExamColumnDto[];
  metric: ComparisonMetric;
  expandedKeys: Set<string>;
  onToggle: (key: string) => void;
}) {
  const key = `topic:${node.id}`;
  const hasChildren = node.children.length > 0;
  const isExpanded = expandedKeys.has(key);
  const indentPx = Math.min(node.depth - 1, 5) * 14;

  return (
    <div className="space-y-1.5">
      <div
        style={{ marginLeft: `${indentPx}px` }}
        className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3"
      >
        <ComparisonNodeBlock
          title={node.name}
          subtitle={`Nível ${node.depth} · ${node.examsAppearedCount}/${exams.length} avaliações · ${node.totalValidQuestionsAcrossExams} válidas`}
          isLowSample={node.isLowSample}
          hasChildren={hasChildren}
          isExpanded={isExpanded}
          onToggle={() => onToggle(key)}
          exams={exams}
          perExam={node.perExam}
          metric={metric}
          deltaPp={node.deltaFirstToLastPp}
          relativePct={node.relativeChangeFirstToLastPct}
        />
      </div>

      {hasChildren && isExpanded ? (
        <div className="space-y-1.5">
          {node.children.map((child) => (
            <TopicComparisonSubtree
              key={child.id}
              node={child}
              exams={exams}
              metric={metric}
              expandedKeys={expandedKeys}
              onToggle={onToggle}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ComparisonNodeBlock({
  title,
  subtitle,
  isLowSample,
  hasChildren,
  isExpanded,
  onToggle,
  exams,
  perExam,
  metric,
  deltaPp,
  relativePct,
}: {
  title: string;
  subtitle: string;
  isLowSample: boolean;
  hasChildren: boolean;
  isExpanded: boolean;
  onToggle: () => void;
  exams: ComparisonExamColumnDto[];
  perExam: Record<string, ComparisonNodeExamCellDto | null>;
  metric: ComparisonMetric;
  deltaPp: number | null;
  relativePct: number | null;
}) {
  return (
    <div className="space-y-2.5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-2">
          {hasChildren ? (
            <button
              type="button"
              onClick={onToggle}
              aria-expanded={isExpanded}
              aria-label={`${isExpanded ? 'Recolher' : 'Expandir'} ${title}`}
              className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-surface)]"
            >
              {isExpanded ? (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          ) : null}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold break-words text-[var(--text-primary)]">
                {title}
              </span>
              {isLowSample ? <Badge variant="neutral">Amostra reduzida</Badge> : null}
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] tabular-nums">{subtitle}</p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <DeltaBadge deltaPp={deltaPp} />
          {relativePct !== null ? (
            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
              ({formatRelativeVariationPct(relativePct)})
            </span>
          ) : null}
        </div>
      </div>

      {/* Celulas responsivas por prova comparada (sem rolagem horizontal em mobile 390px!) */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {exams.map((ex, idx) => {
          const cell = perExam[ex.examId] ?? null;
          if (!cell) {
            return (
              <div
                key={ex.examId}
                className="rounded-[var(--radius-sm)] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs"
              >
                <p className="truncate text-[11px] text-[var(--text-muted)]">
                  #{idx + 1} {ex.examName}
                </p>
                <p
                  className="mt-0.5 font-semibold text-[var(--text-muted)]"
                  title="Conteúdo não cobrado nesta avaliação"
                >
                  —
                </p>
              </div>
            );
          }

          const val = readMetricFromSummary(cell, metric);
          return (
            <div
              key={ex.examId}
              className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs tabular-nums"
            >
              <p className="truncate text-[11px] text-[var(--text-secondary)]">
                #{idx + 1} {ex.examName}
              </p>
              <div className="mt-0.5 flex items-baseline justify-between gap-2">
                <span className="text-sm font-bold text-[var(--text-primary)]">
                  {formatPctOrDash(val)}
                </span>
                <span className="text-[11px] text-[var(--text-secondary)]">
                  {cell.correctCount}C · {cell.incorrectCount}E · {cell.blankCount}B (
                  {cell.totalQuestions}q)
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
