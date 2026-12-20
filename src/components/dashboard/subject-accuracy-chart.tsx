'use client';

import * as React from 'react';
import { BarChart3 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatPctOrDash } from '@/components/exams/formatters';
import type { SubjectPerformanceNode } from '@/modules/assessment/rollup';
import type { SubjectSortOption } from '@/modules/analytics/schemas';

interface SubjectAccuracyChartProps {
  subjects: SubjectPerformanceNode[];
  sortBy: SubjectSortOption;
  onChangeSortBy: (sort: SubjectSortOption) => void;
  onSelectSubject?: (subjectId: string) => void;
}

export function sortSubjectNodes(
  subjects: SubjectPerformanceNode[],
  sortBy: SubjectSortOption,
): SubjectPerformanceNode[] {
  const copy = [...subjects];
  copy.sort((a, b) => {
    if (sortBy === 'alphabetical') {
      return a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' });
    }
    if (sortBy === 'most_questions') {
      return (
        b.summary.totalQuestions - a.summary.totalQuestions || a.name.localeCompare(b.name, 'pt-BR')
      );
    }
    const accA = a.summary.overallAccuracyPct;
    const accB = b.summary.overallAccuracyPct;
    // Nos sem denominador valido vao para o final para nao distorcer o ranking
    if (accA === null && accB === null) return a.name.localeCompare(b.name, 'pt-BR');
    if (accA === null) return 1;
    if (accB === null) return -1;
    if (sortBy === 'lowest_accuracy') {
      return accA - accB || b.summary.totalQuestions - a.summary.totalQuestions;
    }
    return accB - accA || b.summary.totalQuestions - a.summary.totalQuestions;
  });
  return copy;
}

export function SubjectAccuracyChart({
  subjects,
  sortBy,
  onChangeSortBy,
  onSelectSubject,
}: SubjectAccuracyChartProps) {
  const sorted = React.useMemo(() => sortSubjectNodes(subjects, sortBy), [subjects, sortBy]);

  return (
    <Card className="flex flex-col">
      <CardHeader className="flex-col items-start gap-2 border-b border-[var(--border-subtle)] pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
          <div>
            <CardTitle>Aproveitamento por Matéria</CardTitle>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Comparação percentual normalizada entre matérias classificadas
            </p>
          </div>
        </div>

        <select
          aria-label="Ordenar matérias no gráfico"
          value={sortBy}
          onChange={(e) => onChangeSortBy(e.target.value as SubjectSortOption)}
          className="h-8 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
        >
          <option value="lowest_accuracy">Menor aproveitamento</option>
          <option value="highest_accuracy">Maior aproveitamento</option>
          <option value="most_questions">Mais questões</option>
          <option value="alphabetical">Ordem alfabética</option>
        </select>
      </CardHeader>

      <CardContent className="flex-1 pt-4">
        {sorted.length === 0 ? (
          <p className="py-8 text-center text-sm text-[var(--text-secondary)]">
            Nenhuma matéria classificada encontrada para os filtros atuais.
          </p>
        ) : (
          <ul
            className="m-0 space-y-3 p-0"
            aria-label="Gráfico de barras de aproveitamento por matéria"
          >
            {sorted.map((subj) => {
              const pct = subj.summary.overallAccuracyPct;
              const barWidth = pct !== null ? Math.max(2, Math.min(100, pct)) : 0;
              const barColor =
                pct === null
                  ? 'bg-[var(--border-strong)]'
                  : pct >= 70
                    ? 'bg-[var(--status-correct-fg)]'
                    : pct >= 50
                      ? 'bg-[var(--brand-primary)]'
                      : 'bg-[var(--status-incorrect-fg)]';

              return (
                <li key={subj.id} className="list-none space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    {onSelectSubject ? (
                      <button
                        type="button"
                        onClick={() => onSelectSubject(subj.id)}
                        className="truncate text-left font-medium text-[var(--text-primary)] hover:text-[var(--brand-primary)] hover:underline"
                      >
                        {subj.name}
                      </button>
                    ) : (
                      <span className="truncate font-medium text-[var(--text-primary)]">
                        {subj.name}
                      </span>
                    )}

                    <span className="shrink-0 font-semibold text-[var(--text-primary)] tabular-nums">
                      {formatPctOrDash(pct)}{' '}
                      <span className="font-normal text-[var(--text-secondary)]">
                        ({subj.summary.correctCount}C · {subj.summary.incorrectCount}E /{' '}
                        {subj.summary.totalQuestions}q)
                      </span>
                    </span>
                  </div>

                  <div
                    className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface-subtle)]"
                    role="progressbar"
                    aria-label={`${subj.name}: ${formatPctOrDash(pct)}`}
                    aria-valuenow={pct ?? 0}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className={`h-full rounded-full transition-all ${barColor}`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
