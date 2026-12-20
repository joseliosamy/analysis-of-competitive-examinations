'use client';

import * as React from 'react';
import { AlertTriangle, CheckCircle2, HelpCircle, ShieldAlert } from 'lucide-react';
import { formatPctOrDash } from '@/components/exams/formatters';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type {
  DiagnosticCategory,
  RecurringDifficultiesReportDto,
} from '@/modules/history/analytics-rules';
import { DeltaBadge } from './evolution-chart-panel';
import { DIAGNOSTIC_CATEGORY_META, DIFFICULTY_TRAJECTORY_LABELS } from './history-formatters';

interface RecurringDifficultiesPanelProps {
  report: RecurringDifficultiesReportDto;
}

export function RecurringDifficultiesPanel({ report }: RecurringDifficultiesPanelProps) {
  const [categoryFilter, setCategoryFilter] = React.useState<'ALL' | DiagnosticCategory>('ALL');
  const [scopeFilter, setScopeFilter] = React.useState<'ALL' | 'SUBJECT' | 'TOPIC'>('ALL');

  const filteredItems = React.useMemo(() => {
    return report.items.filter((item) => {
      if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
      if (scopeFilter !== 'ALL' && item.nodeType !== scopeFilter) return false;
      return true;
    });
  }, [report.items, categoryFilter, scopeFilter]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="border-b border-[var(--border-subtle)] pb-4">
          <CardTitle>Diagnóstico de Dificuldades Recorrentes</CardTitle>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Identificação objetiva de matérias, assuntos e subassuntos com erros repetidos ao longo
            de múltiplas avaliações, sem falsos diagnósticos baseados em questões isoladas.
          </p>
        </CardHeader>

        <CardContent className="space-y-4 pt-5">
          <Alert variant="info" className="text-xs">
            <p className="font-semibold">Critérios transparentes aplicados:</p>
            <p className="mt-1">
              Exige-se amostra mínima de{' '}
              <strong>≥ {report.rules.MIN_EXAMS_APPEARED} avaliações distintas</strong> e{' '}
              <strong>≥ {report.rules.MIN_VALID_QUESTIONS} questões válidas</strong> no conteúdo.
              Classifica-se como <strong>Dificuldade recorrente</strong> aproveitamento abaixo de{' '}
              {report.rules.RECURRING_ACCURACY_THRESHOLD_PCT}% em pelo menos{' '}
              {report.rules.MIN_EXAMS_BELOW_RECURRING_THRESHOLD} avaliações;{' '}
              <strong>Em atenção</strong> abaixo de {report.rules.ATTENTION_ACCURACY_THRESHOLD_PCT}%
              ou com queda pontual; e <strong>Satisfatório</strong> a partir de{' '}
              {report.rules.ATTENTION_ACCURACY_THRESHOLD_PCT}% sem ocorrências críticas.
            </p>
          </Alert>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--status-incorrect-fg)]">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Dificuldade recorrente</span>
              </div>
              <p className="mt-1 text-xl font-bold text-[var(--text-primary)] tabular-nums">
                {report.counts.recurringDifficulty}
              </p>
            </div>

            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--status-pending-fg)]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Em atenção</span>
              </div>
              <p className="mt-1 text-xl font-bold text-[var(--text-primary)] tabular-nums">
                {report.counts.attention}
              </p>
            </div>

            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--status-correct-fg)]">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Satisfatório</span>
              </div>
              <p className="mt-1 text-xl font-bold text-[var(--text-primary)] tabular-nums">
                {report.counts.satisfactory}
              </p>
            </div>

            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Dados insuficientes</span>
              </div>
              <p className="mt-1 text-xl font-bold text-[var(--text-primary)] tabular-nums">
                {report.counts.insufficientData}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex-1">
              <label
                htmlFor="diag-cat-filter"
                className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
              >
                Classificação diagnóstica
              </label>
              <select
                id="diag-cat-filter"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | DiagnosticCategory)}
                className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
              >
                <option value="ALL">Todas as categorias ({report.items.length})</option>
                <option value="RECURRING_DIFFICULTY">
                  Dificuldade recorrente ({report.counts.recurringDifficulty})
                </option>
                <option value="ATTENTION">Desempenho em atenção ({report.counts.attention})</option>
                <option value="SATISFACTORY">
                  Desempenho satisfatório ({report.counts.satisfactory})
                </option>
                <option value="INSUFFICIENT_DATA">
                  Dados insuficientes ({report.counts.insufficientData})
                </option>
              </select>
            </div>

            <div className="flex-1">
              <label
                htmlFor="diag-scope-filter"
                className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
              >
                Nível da taxonomia
              </label>
              <select
                id="diag-scope-filter"
                value={scopeFilter}
                onChange={(e) => setScopeFilter(e.target.value as 'ALL' | 'SUBJECT' | 'TOPIC')}
                className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
              >
                <option value="ALL">Matérias, assuntos e subassuntos</option>
                <option value="SUBJECT">Apenas matérias</option>
                <option value="TOPIC">Apenas assuntos e subassuntos</option>
              </select>
            </div>
          </div>

          {filteredItems.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--text-secondary)]">
              Nenhum conteúdo classificado encontrado para os filtros diagnósticos selecionados.
            </p>
          ) : (
            <div className="space-y-2.5">
              {filteredItems.map((item) => {
                const catMeta = DIAGNOSTIC_CATEGORY_META[item.category];
                const trajLabel = DIFFICULTY_TRAJECTORY_LABELS[item.trajectory];

                return (
                  <div
                    key={`${item.nodeType}:${item.nodeId}`}
                    className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5"
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={catMeta.variant}>{catMeta.label}</Badge>
                          <Badge variant="neutral">
                            {item.nodeType === 'SUBJECT'
                              ? 'Matéria'
                              : `Assunto (nível ${item.depth})`}
                          </Badge>
                          {item.trajectory !== 'INSUFFICIENT_DATA' ? (
                            <Badge variant="info">{trajLabel}</Badge>
                          ) : null}
                        </div>
                        <p className="text-sm font-semibold break-words text-[var(--text-primary)]">
                          {item.fullPath}
                        </p>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                        <span className="text-base font-bold text-[var(--text-primary)] tabular-nums">
                          {formatPctOrDash(item.overallAccuracyPct)}
                        </span>
                        {item.examsAppearedCount >= 2 ? (
                          <DeltaBadge deltaPp={item.deltaFirstToLatestPp} />
                        ) : null}
                      </div>
                    </div>

                    <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)] tabular-nums">
                      <span>Avaliações: {item.examsAppearedCount}</span>
                      <span>Questões válidas: {item.validQuestions}</span>
                      <span className="text-[var(--status-correct-fg)]">
                        Acertos: {item.correctCount}
                      </span>
                      <span className="text-[var(--status-incorrect-fg)]">
                        Erros: {item.incorrectCount}
                      </span>
                      <span>Em branco: {item.blankCount}</span>
                      {item.voidCount > 0 ? <span>Anuladas: {item.voidCount}</span> : null}
                    </div>

                    <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {item.diagnosticNote}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
