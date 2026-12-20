'use client';

import * as React from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  FolderTree,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type {
  SubjectPerformanceNode,
  TaxonomyPerformanceRollup,
  TopicPerformanceNode,
} from '@/modules/assessment/rollup';
import { formatPctOrDash, formatScorePtBr } from './formatters';

interface TaxonomyPerformanceTreeProps {
  rollup: TaxonomyPerformanceRollup;
}

function collectAllKeys(subjects: SubjectPerformanceNode[]): Set<string> {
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

function TopicPerformanceRow({
  node,
  expandedKeys,
  onToggle,
}: {
  node: TopicPerformanceNode;
  expandedKeys: Set<string>;
  onToggle: (key: string) => void;
}) {
  const key = `topic:${node.id}`;
  const hasChildren = node.children.length > 0;
  const isExpanded = expandedKeys.has(key);
  const visualIndentPx = Math.min(node.depth - 1, 5) * 16;

  return (
    <div className="space-y-1.5">
      <div
        style={{ marginLeft: `${visualIndentPx}px` }}
        className="flex flex-col gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex min-w-0 items-center gap-2">
          {hasChildren ? (
            <button
              type="button"
              onClick={() => onToggle(key)}
              aria-expanded={isExpanded}
              aria-label={`${isExpanded ? 'Recolher' : 'Expandir'} ${node.name}`}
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
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] tabular-nums">
              {node.summary.totalQuestions} questão(ões) · {node.summary.correctCount} acerto(s) ·{' '}
              {node.summary.incorrectCount} erro(s) · {node.summary.blankCount} branco(s)
              {node.summary.voidCount > 0 ? ` · ${node.summary.voidCount} anulada(s)` : ''}
              {node.summary.pendingCount > 0 ? ` · ${node.summary.pendingCount} pendente(s)` : ''}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 text-xs tabular-nums">
          <Badge variant="info">Aprov.: {formatPctOrDash(node.summary.overallAccuracyPct)}</Badge>
          <Badge variant="neutral">
            Precisão: {formatPctOrDash(node.summary.answeredPrecisionPct)}
          </Badge>
          <span className="font-semibold text-[var(--text-primary)]">
            {formatScorePtBr(node.summary.netScore)} pts
          </span>
        </div>
      </div>

      {hasChildren && isExpanded ? (
        <div className="space-y-1.5">
          {node.children.map((child) => (
            <TopicPerformanceRow
              key={child.id}
              node={child}
              expandedKeys={expandedKeys}
              onToggle={onToggle}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function TaxonomyPerformanceTree({ rollup }: TaxonomyPerformanceTreeProps) {
  const [expandedKeys, setExpandedKeys] = React.useState<Set<string>>(() =>
    collectAllKeys(rollup.subjects),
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
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[var(--text-secondary)]">
          Consolidação hierárquica bottom-up sem contagem dupla de questões (profundidade variável).
        </p>
        {rollup.subjects.length > 0 ? (
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setExpandedKeys(collectAllKeys(rollup.subjects))}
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
          </div>
        ) : null}
      </div>

      {rollup.subjects.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-10 text-center">
            <FolderTree className="h-8 w-8 text-[var(--text-muted)]" aria-hidden="true" />
            <p className="mt-2 text-sm font-medium text-[var(--text-primary)]">
              Nenhuma questão classificada na taxonomia nesta prova
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Questões sem classificação permanecem isoladas abaixo para não distorcer matérias ou
              assuntos.
            </p>
          </CardContent>
        </Card>
      ) : (
        rollup.subjects.map((subject) => {
          const subjectKey = `subject:${subject.id}`;
          const isExpanded = expandedKeys.has(subjectKey);

          return (
            <Card key={subject.id}>
              <CardHeader className="flex-col items-start gap-2 border-b border-[var(--border-subtle)] pb-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2">
                  {subject.topics.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => toggleKey(subjectKey)}
                      aria-expanded={isExpanded}
                      aria-label={`${isExpanded ? 'Recolher' : 'Expandir'} matéria ${subject.name}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--bg-surface-subtle)]"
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
                      {subject.summary.totalQuestions} questão(ões) · {subject.summary.correctCount}{' '}
                      acerto(s) · {subject.summary.incorrectCount} erro(s) ·{' '}
                      {subject.summary.blankCount} branco(s)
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
                  <Badge variant="neutral">
                    Pontuação: {formatScorePtBr(subject.summary.netScore)} /{' '}
                    {formatScorePtBr(subject.summary.maxPossibleScore)} pts
                  </Badge>
                </div>
              </CardHeader>

              {subject.topics.length > 0 && isExpanded ? (
                <CardContent className="space-y-2 bg-[var(--bg-surface-subtle)] pt-4">
                  {subject.topics.map((topic) => (
                    <TopicPerformanceRow
                      key={topic.id}
                      node={topic}
                      expandedKeys={expandedKeys}
                      onToggle={toggleKey}
                    />
                  ))}
                </CardContent>
              ) : null}
            </Card>
          );
        })
      )}

      {/* Isolamento explicito de questoes sem classificacao (BR-016) */}
      {rollup.unclassified.questionIds.length > 0 ? (
        <Card>
          <CardHeader className="flex-col items-start gap-2 border-b border-[var(--border-subtle)] pb-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle
                className="h-4 w-4 text-[var(--status-pending-fg)]"
                aria-hidden="true"
              />
              <div>
                <CardTitle>Sem Classificação Taxonômica</CardTitle>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)] tabular-nums">
                  Questões ({rollup.unclassified.questionNumbers.map((n) => `#${n}`).join(', ')}) —
                  contabilizadas no resultado geral da prova, sem contaminar matérias específicas.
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
              <Badge variant="neutral">
                {formatScorePtBr(rollup.unclassified.summary.netScore)} pts
              </Badge>
            </div>
          </CardHeader>
        </Card>
      ) : null}
    </div>
  );
}
