'use client';

import * as React from 'react';
import {
  Ban,
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  Plus,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { GenericTreeNode } from './builder-state';

export type NodeSelectionState = 'none' | 'include' | 'exclude';

interface TreeRowProps {
  node: GenericTreeNode;
  depth: number;
  isExpanded: boolean;
  hasChildren: boolean;
  selectionState: NodeSelectionState;
  onToggleExpand: (id: string) => void;
  onInclude: (node: GenericTreeNode) => void;
  onExclude: (node: GenericTreeNode) => void;
}

const TreeRow = React.memo(function TreeRow({
  node,
  depth,
  isExpanded,
  hasChildren,
  selectionState,
  onToggleExpand,
  onInclude,
  onExclude,
}: TreeRowProps) {
  const indentPx = Math.min(depth * 16, 80);

  return (
    <div
      className={cn(
        'group flex items-center justify-between gap-2 rounded-[var(--radius-sm)] px-2 py-1.5 text-sm transition-colors',
        selectionState === 'include'
          ? 'bg-emerald-500/10 text-[var(--text-primary)]'
          : selectionState === 'exclude'
            ? 'bg-rose-500/10 text-[var(--text-primary)]'
            : 'hover:bg-[var(--bg-surface-subtle)]',
      )}
      style={{ paddingLeft: `${8 + indentPx}px` }}
    >
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        {hasChildren ? (
          <button
            type="button"
            onClick={() => onToggleExpand(node.id)}
            aria-label={isExpanded ? `Recolher ${node.label}` : `Expandir ${node.label}`}
            aria-expanded={isExpanded}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-black/5 hover:text-[var(--text-primary)] dark:hover:bg-white/10"
          >
            {isExpanded ? (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        ) : (
          <span className="h-6 w-6 shrink-0" aria-hidden="true" />
        )}

        {node.isFolder || hasChildren ? (
          isExpanded ? (
            <FolderOpen
              className="h-4 w-4 shrink-0 text-[var(--brand-primary)]"
              aria-hidden="true"
            />
          ) : (
            <Folder
              className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
              aria-hidden="true"
            />
          )
        ) : null}

        <button
          type="button"
          onClick={() => (hasChildren && !selectionState ? onToggleExpand(node.id) : onInclude(node))}
          title={node.label}
          className={cn(
            'min-w-0 flex-1 truncate text-left text-[13px] transition-colors',
            selectionState === 'include'
              ? 'font-semibold text-emerald-700 dark:text-emerald-300'
              : selectionState === 'exclude'
                ? 'font-semibold text-rose-700 line-through dark:text-rose-300'
                : 'text-[var(--text-primary)] hover:text-[var(--brand-primary)]',
          )}
        >
          {node.label}
        </button>

        <span
          className={cn(
            'shrink-0 rounded-full px-1.5 py-0.5 text-[11px] tabular-nums',
            node.questionCount > 0
              ? 'bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]'
              : 'text-[var(--text-muted)]',
          )}
          title={`${node.questionCount} questão(ões)`}
        >
          {node.questionCount}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => onInclude(node)}
          aria-label={`Incluir ${node.label}`}
          aria-pressed={selectionState === 'include'}
          title={selectionState === 'include' ? 'Remover inclusão' : 'Incluir'}
          className={cn(
            'inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border transition-colors',
            selectionState === 'include'
              ? 'border-emerald-600 bg-emerald-600 text-white'
              : 'border-[var(--border-subtle)] text-emerald-600 hover:border-emerald-500 hover:bg-emerald-500/10 dark:text-emerald-400',
          )}
        >
          {selectionState === 'include' ? (
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          onClick={() => onExclude(node)}
          aria-label={`Excluir ${node.label}`}
          aria-pressed={selectionState === 'exclude'}
          title={selectionState === 'exclude' ? 'Remover exclusão' : 'Excluir'}
          className={cn(
            'inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border transition-colors',
            selectionState === 'exclude'
              ? 'border-rose-600 bg-rose-600 text-white'
              : 'border-[var(--border-subtle)] text-rose-600 hover:border-rose-500 hover:bg-rose-500/10 dark:text-rose-400',
          )}
        >
          <Ban className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
});

interface CatalogTreeListProps {
  nodes: GenericTreeNode[];
  expandedIds: Set<string>;
  autoExpandedIds: Set<string>;
  getSelectionState: (node: GenericTreeNode) => NodeSelectionState;
  onToggleExpand: (id: string) => void;
  onInclude: (node: GenericTreeNode) => void;
  onExclude: (node: GenericTreeNode) => void;
  emptyMessage?: string;
}

export function CatalogTreeList({
  nodes,
  expandedIds,
  autoExpandedIds,
  getSelectionState,
  onToggleExpand,
  onInclude,
  onExclude,
  emptyMessage = 'Nenhum item encontrado com os critérios atuais.',
}: CatalogTreeListProps) {
  if (nodes.length === 0) {
    return (
      <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)] p-6 text-center text-xs text-[var(--text-secondary)]">
        {emptyMessage}
      </div>
    );
  }

  const renderNodes = (list: GenericTreeNode[], depth: number): React.ReactNode =>
    list.map((node) => {
      const hasChildren = node.children.length > 0;
      const isExpanded = expandedIds.has(node.id) || autoExpandedIds.has(node.id);
      return (
        <React.Fragment key={node.id}>
          <TreeRow
            node={node}
            depth={depth}
            isExpanded={isExpanded}
            hasChildren={hasChildren}
            selectionState={getSelectionState(node)}
            onToggleExpand={onToggleExpand}
            onInclude={onInclude}
            onExclude={onExclude}
          />
          {hasChildren && isExpanded ? renderNodes(node.children, depth + 1) : null}
        </React.Fragment>
      );
    });

  return <div className="space-y-0.5">{renderNodes(nodes, 0)}</div>;
}
