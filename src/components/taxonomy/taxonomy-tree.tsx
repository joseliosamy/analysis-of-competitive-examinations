'use client';

import * as React from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FileText,
  Plus,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { SubjectTreeDto, TopicNodeTreeDto } from '@/modules/taxonomy/normalize';
import { cn } from '@/lib/utils';

export type SelectedTaxonomyRef =
  { kind: 'SUBJECT'; id: string } | { kind: 'TOPIC'; id: string; subjectId: string } | null;

interface TaxonomyTreeProps {
  tree: SubjectTreeDto[];
  expandedKeys: Set<string>;
  selected: SelectedTaxonomyRef;
  onToggleExpand: (key: string) => void;
  onSelect: (ref: NonNullable<SelectedTaxonomyRef>) => void;
  onQuickAddChild: (target: {
    subjectId: string;
    parentId: string | null;
    parentPathLabel: string;
  }) => void;
}

export function getSubjectKey(id: string): string {
  return `subject:${id}`;
}

export function getTopicKey(id: string): string {
  return `topic:${id}`;
}

export function TaxonomyTree({
  tree,
  expandedKeys,
  selected,
  onToggleExpand,
  onSelect,
  onQuickAddChild,
}: TaxonomyTreeProps) {
  function renderTopicNode(node: TopicNodeTreeDto, subjectName: string): React.ReactNode {
    const key = getTopicKey(node.id);
    const hasChildren = node.children.length > 0;
    const isExpanded = expandedKeys.has(key);
    const isSelected = selected?.kind === 'TOPIC' && selected.id === node.id;
    const indentPx = Math.min(node.depth, 7) * 14;
    const pathLabel = node.breadcrumb.map((item) => item.name).join(' > ');

    return (
      <li
        key={node.id}
        role="treeitem"
        aria-expanded={hasChildren ? isExpanded : undefined}
        aria-selected={isSelected}
        aria-level={node.depth + 1}
        className="list-none"
      >
        <div
          style={{ paddingLeft: `${indentPx + 8}px` }}
          className={cn(
            'group flex items-center justify-between gap-2 rounded-[var(--radius-sm)] py-1.5 pr-2 transition-colors',
            isSelected
              ? 'bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]'
              : 'hover:bg-[var(--bg-surface-subtle)]',
            !node.isActive && 'opacity-70',
          )}
        >
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            {hasChildren ? (
              <button
                type="button"
                onClick={() => onToggleExpand(key)}
                aria-label={isExpanded ? `Recolher ${node.name}` : `Expandir ${node.name}`}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--border-subtle)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
              >
                {isExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            ) : (
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center text-[var(--text-muted)]">
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            )}

            <button
              type="button"
              onClick={() => onSelect({ kind: 'TOPIC', id: node.id, subjectId: node.subjectId })}
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
            >
              {hasChildren ? (
                isExpanded ? (
                  <FolderOpen
                    className="h-3.5 w-3.5 shrink-0 text-[var(--brand-primary)]"
                    aria-hidden="true"
                  />
                ) : (
                  <Folder
                    className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
                    aria-hidden="true"
                  />
                )
              ) : null}
              <span
                className={cn(
                  'truncate text-sm',
                  isSelected
                    ? 'font-semibold text-[var(--brand-primary)]'
                    : 'text-[var(--text-primary)]',
                )}
                title={pathLabel}
              >
                {node.name}
              </span>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {node.depth >= 4 ? (
              <span className="rounded bg-[var(--bg-surface-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] tabular-nums">
                N{node.depth}
              </span>
            ) : null}
            {!node.isActive ? (
              <Badge variant="pending" className="px-1.5 py-0.5 text-[10px]">
                Inativo
              </Badge>
            ) : null}
            {node.childrenCount > 0 ? (
              <span
                className="text-xs text-[var(--text-secondary)] tabular-nums"
                title={`${node.childrenCount} subassunto(s) direto(s)`}
              >
                {node.childrenCount}
              </span>
            ) : null}
            {node.isActive ? (
              <button
                type="button"
                onClick={() =>
                  onQuickAddChild({
                    subjectId: node.subjectId,
                    parentId: node.id,
                    parentPathLabel: pathLabel || `${subjectName} > ${node.name}`,
                  })
                }
                aria-label={`Adicionar subassunto em ${node.name}`}
                title="Adicionar subassunto"
                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-secondary)] opacity-80 hover:bg-[var(--border-subtle)] hover:text-[var(--text-primary)] focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>

        {hasChildren && isExpanded ? (
          <ul role="group" className="m-0 p-0">
            {node.children.map((child) => renderTopicNode(child, subjectName))}
          </ul>
        ) : null}
      </li>
    );
  }

  return (
    <ul role="tree" aria-label="Árvore de taxonomia de conhecimentos" className="m-0 space-y-1 p-0">
      {tree.map((subject) => {
        const key = getSubjectKey(subject.id);
        const hasChildren = subject.children.length > 0;
        const isExpanded = expandedKeys.has(key);
        const isSelected = selected?.kind === 'SUBJECT' && selected.id === subject.id;

        return (
          <li
            key={subject.id}
            role="treeitem"
            aria-expanded={hasChildren ? isExpanded : undefined}
            aria-selected={isSelected}
            aria-level={1}
            className="list-none rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
          >
            <div
              className={cn(
                'flex items-center justify-between gap-2 rounded-[var(--radius-sm)] px-2.5 py-2 transition-colors',
                isSelected
                  ? 'bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]'
                  : 'hover:bg-[var(--bg-surface-subtle)]',
                !subject.isActive && 'opacity-70',
              )}
            >
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                {hasChildren ? (
                  <button
                    type="button"
                    onClick={() => onToggleExpand(key)}
                    aria-label={
                      isExpanded ? `Recolher ${subject.name}` : `Expandir ${subject.name}`
                    }
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--border-subtle)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                  >
                    {isExpanded ? (
                      <ChevronDown className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                ) : (
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center text-[var(--brand-primary)]">
                    <BookOpen className="h-4 w-4" aria-hidden="true" />
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => onSelect({ kind: 'SUBJECT', id: subject.id })}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                >
                  <span
                    className={cn(
                      'truncate text-sm font-semibold',
                      isSelected ? 'text-[var(--brand-primary)]' : 'text-[var(--text-primary)]',
                    )}
                  >
                    {subject.name}
                  </span>
                </button>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {!subject.isActive ? (
                  <Badge variant="pending" className="px-1.5 py-0.5 text-[10px]">
                    Inativa
                  </Badge>
                ) : null}
                <Badge variant="neutral" className="px-1.5 py-0.5 text-[11px] tabular-nums">
                  {subject.topicCount}
                </Badge>
                {subject.isActive ? (
                  <button
                    type="button"
                    onClick={() =>
                      onQuickAddChild({
                        subjectId: subject.id,
                        parentId: null,
                        parentPathLabel: subject.name,
                      })
                    }
                    aria-label={`Adicionar assunto em ${subject.name}`}
                    title="Adicionar assunto nesta matéria"
                    className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--border-subtle)] hover:text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </div>

            {hasChildren && isExpanded ? (
              <ul
                role="group"
                className="m-0 border-t border-[var(--border-subtle)] py-1 pr-1 pl-0"
              >
                {subject.children.map((child) => renderTopicNode(child, subject.name))}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
