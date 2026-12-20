'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ExternalLink,
  FolderTree,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatPctOrDash, formatScorePtBr } from '@/components/exams/formatters';
import type { SubjectSortOption } from '@/modules/analytics/schemas';
import type { DashboardUnclassifiedExamRef } from '@/modules/analytics/service';
import type {
  SubjectPerformanceNode,
  TaxonomyPerformanceRollup,
  TopicPerformanceNode,
} from '@/modules/assessment/rollup';
import { sortSubjectNodes } from './subject-accuracy-chart';

interface DashboardTaxonomyExplorerProps {
  rollup: TaxonomyPerformanceRollup;
  unclassifiedByExam: DashboardUnclassifiedExamRef[];
  showScores: boolean;
  sortBy: SubjectSortOption;
  onChangeSortBy: (sort: SubjectSortOption) => void;
}

function collectExpandableKeys(subjects: SubjectPerformanceNode[]): Set<string> {
  const keys = new Set<string>();
  function walk(topics: TopicPerformanceNode[]) {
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

function DashboardTopicNodeRow({
  node,
  expandedKeys,
  onToggle,
  showScores,
}: {
  node: TopicPerformanceNode;
  expandedKeys: Set<string>;
  onToggle: (key: string) => void;
  showScores: boolean;
}) {
  const key = `topic:${node.id}`;
  const hasChildren = node.children.length > 0;
  const isExpanded = expandedKeys.has(key);
  const visualIndentPx = Math.min(node.depth - 1, 5) * 16;
  const isLowSample = node.summary.validQuestions > 0 && node.summary.validQuestions < 3;

  return (
    <div className="space-y-1.5">
      <div
        style={{ marginLeft: `${visualIndentPx}px` }}
        className="flex flex-col gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex min-w-0 items-start gap-2 sm:items-center">
          {hasChildren ? (
            <button
              type="button"
              onClick={() => onToggle(key)}
              aria-expanded={isExpanded}
              aria-label={`${isExpanded ? 'Recolher' : 'Expandir'} assunto ${node.name}`}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-surface-subtle)]"
            >
              {isExpanded ? (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          ) : (
            <span className="inline-block h-6 w-6 shrink-0" aria-hidden="true" />
          )}

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className="truncate text-sm font-medium text-[var(--text-primary)]"
                title={node.fullPath}
              >
                {node.name}
              </span>
              {node.depth >= 3 ? (
                <Badge variant="neutral" className="tabular-nums">
                  N{node.depth}
                </Badge>
              ) : null}
              {isLowSample ? (
                <Badge
                  variant="pending"
                  title="Base amostral reduzida (menos de 3 questões válidas)"
                >
                  Amostra pequena
                </Badge>
              ) : null}
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] tabular-nums">
              {hasChildren ? 'Consolidado da subárvore: ' : ''}
              {node.summary.totalQuestions} questão(ões)
              {hasChildren && node.directQuestionCount > 0
                ? ` (${node.directQuestionCount} direta(s))`
                : ''}{' '}
              · {node.summary.correctCount}C · {node.summary.incorrectCount}E ·{' '}
              {node.summary.blankCount}B
              {node.summary.voidCount > 0 ? ` · ${node.summary.voidCount}A` : ''}
              {node.summary.pendingCount > 0 ? ` · ${node.summary.pendingCount}P` : ''}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 text-xs tabular-nums">
          <Badge variant="info">Aprov.: {formatPctOrDash(node.summary.overallAccuracyPct)}</Badge>
          <Badge variant="neutral">
            Prec.: {formatPctOrDash(node.summary.answeredPrecisionPct)}
          </Badge>
          {showScores ? (
            <span className="font-semibold text-[var(--text-primary)]">
              {formatScorePtBr(node.summary.netScore)} pts
            </span>
          ) : null}
        </div>
      </div>

      {hasChildren && isExpanded ? (
        <div className="space-y-1.5">
          {node.children.map((child) => (
            <DashboardTopicNodeRow
              key={child.id}
              node={child}
              expandedKeys={expandedKeys}
              onToggle={onToggle}
              showScores={showScores}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function DashboardTaxonomyExplorer({
  rollup,
  unclassifiedByExam,
  showScores,
  sortBy,
  onChangeSortBy,
}: DashboardTaxonomyExplorerProps) {
  const [expandedKeys, setExpandedKeys] = React.useState<Set<string>>(new Set());

  const sortedSubjects = React.useMemo(
    () => sortSubjectNodes(rollup.subjects, sortBy),
    [rollup.subjects, sortBy],
  );

  function toggleKey(key: string) {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <section aria-labelledby="dashboard-taxonomy-heading" className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2
            id="dashboard-taxonomy-heading"
            className="text-lg font-semibold text-[var(--text-primary)]"
          >
            Desempenho por Matéria, Assunto e Subassunto
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Expanda cada matéria para navegar pela hierarquia completa sem contagem dupla de
            questões (BR-015).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Ordenar painéis de matérias"
            value={sortBy}
            onChange={(e) => onChangeSortBy(e.target.value as SubjectSortOption)}
            className="h-8 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
          >
            <option value="lowest_accuracy">Menor aproveitamento</option>
            <option value="highest_accuracy">Maior aproveitamento</option>
            <option value="most_questions">Mais questões</option>
            <option value="alphabetical">Ordem alfabética</option>
          </select>

          {sortedSubjects.length > 0 ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setExpandedKeys(collectExpandableKeys(sortedSubjects))}
              >
                <ChevronsUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                Expandir tudo
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setExpandedKeys(new Set())}
              >
                <ChevronsDownUp className="h-3.5 w-3.5" aria-hidden="true" />
                Recolher tudo
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {sortedSubjects.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-10 text-center">
            <FolderTree className="h-8 w-8 text-[var(--text-muted)]" aria-hidden="true" />
            <p className="mt-2 text-sm font-medium text-[var(--text-primary)]">
              Nenhuma matéria com questões neste recorte
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Classifique questões na importação ou ajuste os filtros acima para explorar o
              desempenho por assunto.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {sortedSubjects.map((subject) => {
            const subjectKey = `subject:${subject.id}`;
            const hasTopics = subject.topics.length > 0;
            const isExpanded = expandedKeys.has(subjectKey);

            return (
              <Card key={subject.id}>
                <CardHeader className="flex-col items-start gap-2 border-b border-[var(--border-subtle)] pb-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-2">
                    {hasTopics ? (
                      <button
                        type="button"
                        onClick={() => toggleKey(subjectKey)}
                        aria-expanded={isExpanded}
                        aria-label={`${isExpanded ? 'Recolher' : 'Expandir'} matéria ${subject.name}`}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-surface-subtle)]"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    ) : null}
                    <div>
                      <CardTitle>{subject.name}</CardTitle>
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)] tabular-nums">
                        {subject.summary.totalQuestions} questão(ões) ·{' '}
                        {subject.summary.correctCount} acerto(s) · {subject.summary.incorrectCount}{' '}
                        erro(s) · {subject.summary.blankCount} branco(s)
                        {subject.summary.voidCount > 0
                          ? ` · ${subject.summary.voidCount} anulada(s)`
                          : ''}
                        {subject.summary.pendingCount > 0
                          ? ` · ${subject.summary.pendingCount} pendente(s)`
                          : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                    <Badge variant="correct">
                      Aproveitamento: {formatPctOrDash(subject.summary.overallAccuracyPct)}
                    </Badge>
                    <Badge variant="info">
                      Precisão: {formatPctOrDash(subject.summary.answeredPrecisionPct)}
                    </Badge>
                    {showScores ? (
                      <Badge variant="neutral">
                        {formatScorePtBr(subject.summary.netScore)} /{' '}
                        {formatScorePtBr(subject.summary.maxPossibleScore)} pts
                      </Badge>
                    ) : null}
                  </div>
                </CardHeader>

                {hasTopics && isExpanded ? (
                  <CardContent className="space-y-2 bg-[var(--bg-surface-subtle)] pt-4">
                    {subject.topics.map((topic) => (
                      <DashboardTopicNodeRow
                        key={topic.id}
                        node={topic}
                        expandedKeys={expandedKeys}
                        onToggle={toggleKey}
                        showScores={showScores}
                      />
                    ))}
                  </CardContent>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}

      {/* Isolamento explicito de questoes sem classificacao (BR-016) */}
      {rollup.unclassified.questionIds.length > 0 ? (
        <Card>
          <CardHeader className="flex-col items-start gap-2 border-b border-[var(--border-subtle)] pb-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-pending-fg)]"
                aria-hidden="true"
              />
              <div>
                <CardTitle>Questões Sem Classificação Taxonômica</CardTitle>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Estas questões entram no resultado geral das provas, mas não são atribuídas
                  artificialmente a nenhuma matéria ou assunto.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
              <Badge variant="pending">
                {rollup.unclassified.summary.totalQuestions} questão(ões)
              </Badge>
              <Badge variant="info">
                Aprov.: {formatPctOrDash(rollup.unclassified.summary.overallAccuracyPct)}
              </Badge>
            </div>
          </CardHeader>

          {unclassifiedByExam.length > 0 ? (
            <CardContent className="space-y-2 pt-3">
              {unclassifiedByExam.map((ref) => (
                <div
                  key={ref.examId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-3 py-2 text-xs"
                >
                  <span className="text-[var(--text-primary)]">
                    <strong>{ref.examName}</strong> — Questões{' '}
                    <span className="tabular-nums">
                      {ref.questionNumbers.map((n) => `#${n}`).join(', ')}
                    </span>
                  </span>
                  <Link
                    href={`/exams/${ref.examId}`}
                    className="inline-flex items-center gap-1 font-medium text-[var(--brand-primary)] hover:underline"
                  >
                    Abrir prova
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </Link>
                </div>
              ))}
            </CardContent>
          ) : null}
        </Card>
      ) : null}
    </section>
  );
}
