'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  BarChart3,
  Bookmark,
  ChevronRight,
  FolderOpen,
  FolderPlus,
  HelpCircle,
  Layers,
  Loader2,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  emitNavigationDone,
  emitNavigationStart,
} from '@/components/ui/top-navigation-loader';
import { cn } from '@/lib/utils';
import type {
  CatalogTreeItemDto,
  QuestionsCatalogDto,
  TopicCatalogNodeDto,
} from '@/modules/notebooks/catalog-service';
import type { FolderItemClientDto } from '../types';
import {
  addStatementTerm,
  buildActiveFilterChips,
  BUILDER_CATEGORIES,
  computeSeriesPreview,
  countCategoryActiveFilters,
  countTotalActiveFilters,
  createDebouncedAbortableRunner,
  DIFFICULTY_LABELS,
  EMPTY_BUILDER_FILTERS,
  filterGenericTree,
  normalizeLoadedFilters,
  normalizeSearchText,
  suggestNotebookName,
  toggleExcludeItem,
  toggleIncludeItem,
  toggleOptionArrayValue,
  type BuilderCategoryKey,
  type BuilderFiltersState,
  type CommentaryFilterValue,
  type DifficultyLevel,
  type ExpectedAnswerFilterValue,
  type FavoritesFilterValue,
  type FilterPreviewClientDto,
  type GenericTreeNode,
  type NotebookOrderBy,
  type QuestionTypeFilterValue,
  type ResolutionStatusFilterValue,
} from './builder-state';
import { CatalogTreeList, type NodeSelectionState } from './catalog-tree-list';
import { FavoritesPanel, OptionsPanel, StatementTermsPanel } from './options-panel';
import type { NotebookPresetSourceDto, SavedPresetClientDto } from './presets-modal';

const EditQuantitiesModal = dynamic(
  () => import('./edit-quantities-modal').then((m) => m.EditQuantitiesModal),
  { ssr: false },
);

const PresetsModal = dynamic(
  () => import('./presets-modal').then((m) => m.PresetsModal),
  { ssr: false },
);

const FolderFormDialog = dynamic(
  () => import('../folder-form-dialog').then((m) => m.FolderFormDialog),
  { ssr: false },
);

interface NotebookBuilderWorkspaceProps {
  catalog: QuestionsCatalogDto;
  initialFolders: FolderItemClientDto[];
  initialPresets: SavedPresetClientDto[];
  initialNotebooks: NotebookPresetSourceDto[];
  initialPreview: FilterPreviewClientDto;
  initialFiltersJson?: Record<string, unknown> | null;
  initialFolderId?: string | null;
  initialNotebookName?: string | null;
}

function mapCatalogTree(items: CatalogTreeItemDto[]): GenericTreeNode[] {
  return items.map((item) => ({
    id: item.id,
    value: item.slug,
    label: item.name,
    isFolder: item.isFolder,
    questionCount: item.questionCount,
    filterKind: 'default',
    children: mapCatalogTree(item.children),
  }));
}

function mapTopicTree(topics: TopicCatalogNodeDto[]): GenericTreeNode[] {
  return topics.map((t) => ({
    id: `topic:${t.id}`,
    value: t.name,
    label: t.name,
    isFolder: t.children.length > 0,
    questionCount: t.questionCount,
    filterKind: 'topic',
    children: mapTopicTree(t.children),
  }));
}

function collectLabels(nodes: GenericTreeNode[], target: Map<string, string>) {
  for (const n of nodes) {
    target.set(n.value, n.label);
    if (n.children.length > 0) collectLabels(n.children, target);
  }
}

export function NotebookBuilderWorkspace({
  catalog,
  initialFolders,
  initialPresets,
  initialNotebooks,
  initialPreview,
  initialFiltersJson = null,
  initialFolderId = null,
  initialNotebookName = null,
}: NotebookBuilderWorkspaceProps) {
  const router = useRouter();

  const [activeCategory, setActiveCategory] = React.useState<BuilderCategoryKey>('subjects');
  const [filters, setFilters] = React.useState<BuilderFiltersState>(() =>
    initialFiltersJson ? normalizeLoadedFilters(initialFiltersJson) : structuredClone(EMPTY_BUILDER_FILTERS),
  );
  const [searchByCat, setSearchByCat] = React.useState<Partial<Record<BuilderCategoryKey, string>>>({});
  const [onlyWithQuestions, setOnlyWithQuestions] = React.useState(false);
  const [expandedIds, setExpandedIds] = React.useState<Set<string>>(() => new Set());

  // Preview em tempo real (debounce 250ms + AbortController)
  const [preview, setPreview] = React.useState<FilterPreviewClientDto>(initialPreview);
  const [isLoadingPreview, setIsLoadingPreview] = React.useState(false);
  const [previewError, setPreviewError] = React.useState<string | null>(null);
  const isFirstFilterRenderRef = React.useRef(true);

  // Configuracoes de geracao
  const [folders, setFolders] = React.useState<FolderItemClientDto[]>(initialFolders);
  const [selectedFolderId, setSelectedFolderId] = React.useState<string>(() => {
    if (initialFolderId && initialFolders.some((f) => f.id === initialFolderId)) {
      return initialFolderId;
    }
    return initialFolders[0]?.id ?? '';
  });
  const [customName, setCustomName] = React.useState<string | null>(
    initialNotebookName ? initialNotebookName : null,
  );
  const [limit, setLimit] = React.useState<number | undefined>(undefined);
  const [orderBy, setOrderBy] = React.useState<NotebookOrderBy>('RECENT');
  const [seriesEnabled, setSeriesEnabled] = React.useState(false);
  const [seriesChunkSize, setSeriesChunkSize] = React.useState<number>(50);

  // Presets e modais
  const [presets, setPresets] = React.useState<SavedPresetClientDto[]>(initialPresets);
  const [editQtyOpen, setEditQtyOpen] = React.useState(false);
  const [presetsModalMode, setPresetsModalMode] = React.useState<'save' | 'load' | null>(null);
  const [showDifficultyPanel, setShowDifficultyPanel] = React.useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = React.useState(false);
  const [quickFolderOpen, setQuickFolderOpen] = React.useState(false);
  const [quickFolderBusy, setQuickFolderBusy] = React.useState(false);
  const [quickFolderError, setQuickFolderError] = React.useState<string | null>(null);

  // Feedback e geracao
  const [isGenerating, setIsGenerating] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [actionInfo, setActionInfo] = React.useState<string | null>(null);

  // Construcao memoizada das arvores e listas por categoria
  const categoryTrees = React.useMemo<Partial<Record<BuilderCategoryKey, GenericTreeNode[]>>>(() => {
    const subjectsTree: GenericTreeNode[] = catalog.subjects.map((s) => ({
      id: `subj:${s.id}`,
      value: s.name,
      label: s.name,
      isFolder: s.children.length > 0,
      questionCount: s.questionCount,
      filterKind: 'subject',
      children: mapTopicTree(s.children),
    }));

    const organsTree: GenericTreeNode[] = catalog.organs.map((o) => ({
      id: `org:${o.organ}`,
      value: o.organ,
      label: o.organ,
      isFolder: o.roles.length > 0,
      questionCount: o.questionCount,
      filterKind: 'organ',
      children: o.roles.map((r) => ({
        id: `role:${o.organ}::${r.name}`,
        value: `${o.organ}::${r.name}`,
        label: r.name,
        isFolder: false,
        questionCount: r.questionCount,
        filterKind: 'role',
        children: [],
      })),
    }));

    const yearsTree: GenericTreeNode[] = catalog.years.map((y) => ({
      id: `year:${y.year}`,
      value: String(y.year),
      label: String(y.year),
      isFolder: false,
      questionCount: y.questionCount,
      filterKind: 'default',
      children: [],
    }));

    return {
      subjects: subjectsTree,
      boards: mapCatalogTree(catalog.boards),
      organs: organsTree,
      years: yearsTree,
      areas: mapCatalogTree(catalog.areas),
      educationLevels: mapCatalogTree(catalog.educationLevels),
      degrees: mapCatalogTree(catalog.degrees),
      regions: mapCatalogTree(catalog.regions),
    };
  }, [catalog]);

  const labelLookup = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const tree of Object.values(categoryTrees)) {
      if (tree) collectLabels(tree, map);
    }
    return map;
  }, [categoryTrees]);

  const suggestedName = React.useMemo(
    () => suggestNotebookName(filters, labelLookup),
    [filters, labelLookup],
  );
  const displayedName = customName !== null ? customName : suggestedName;

  const totalActiveFilters = React.useMemo(() => countTotalActiveFilters(filters), [filters]);
  const activeChips = React.useMemo(
    () => buildActiveFilterChips(filters, labelLookup),
    [filters, labelLookup],
  );

  const seriesPreview = React.useMemo(() => {
    if (!seriesEnabled) return [];
    const safeChunk = Number.isFinite(seriesChunkSize) && seriesChunkSize >= 5 ? seriesChunkSize : 5;
    return computeSeriesPreview(displayedName, preview.totalFound, limit, safeChunk);
  }, [seriesEnabled, seriesChunkSize, displayedName, preview.totalFound, limit]);

  // Runner com debounce (250ms) + AbortController para POST /api/questions/filter/preview
  const previewRunnerRef = React.useRef<ReturnType<
    typeof createDebouncedAbortableRunner<BuilderFiltersState, FilterPreviewClientDto>
  > | null>(null);

  React.useEffect(() => {
    const runner = createDebouncedAbortableRunner<BuilderFiltersState, FilterPreviewClientDto>(
      async (currentFilters, signal) => {
        const res = await fetch('/api/questions/filter/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filters: currentFilters }),
          signal,
        });
        const json = (await res.json()) as {
          ok: boolean;
          data?: FilterPreviewClientDto;
          error?: { message: string };
        };
        if (!res.ok || !json.ok || !json.data) {
          throw new Error(json.error?.message ?? 'Erro ao atualizar contagem de questões.');
        }
        return json.data;
      },
      250,
    );
    previewRunnerRef.current = runner;
    return () => {
      runner.cancel();
    };
  }, []);

  React.useEffect(() => {
    if (isFirstFilterRenderRef.current) {
      isFirstFilterRenderRef.current = false;
      return;
    }
    previewRunnerRef.current?.schedule(filters, {
      onStart: () => {
        setIsLoadingPreview(true);
        setPreviewError(null);
      },
      onSuccess: (data) => {
        setPreview(data);
        setIsLoadingPreview(false);
      },
      onError: (err) => {
        setIsLoadingPreview(false);
        setPreviewError(err instanceof Error ? err.message : 'Erro ao atualizar contagem.');
      },
    });
  }, [filters]);

  const handleToggleExpand = React.useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const getSelectionState = React.useCallback(
    (node: GenericTreeNode): NodeSelectionState => {
      switch (activeCategory) {
        case 'subjects': {
          const target = node.filterKind === 'topic' ? filters.topicNodes : filters.subjects;
          if (target.include.includes(node.value)) return 'include';
          if (target.exclude.includes(node.value)) return 'exclude';
          return 'none';
        }
        case 'organs': {
          const target = node.filterKind === 'role' ? filters.roles : filters.organs;
          if (target.include.includes(node.value)) return 'include';
          if (target.exclude.includes(node.value)) return 'exclude';
          return 'none';
        }
        case 'years': {
          const y = Number(node.value);
          if (filters.years.include.includes(y)) return 'include';
          if (filters.years.exclude.includes(y)) return 'exclude';
          return 'none';
        }
        case 'boards':
        case 'areas':
        case 'educationLevels':
        case 'degrees':
        case 'regions': {
          const target = filters[activeCategory];
          if (target.include.includes(node.value)) return 'include';
          if (target.exclude.includes(node.value)) return 'exclude';
          return 'none';
        }
        default:
          return 'none';
      }
    },
    [activeCategory, filters],
  );

  const handleToggleNode = React.useCallback(
    (node: GenericTreeNode, mode: 'include' | 'exclude') => {
      const updater = mode === 'include' ? toggleIncludeItem : toggleExcludeItem;
      setFilters((prev) => {
        switch (activeCategory) {
          case 'subjects':
            if (node.filterKind === 'topic') {
              return { ...prev, topicNodes: updater(prev.topicNodes, node.value) };
            }
            return { ...prev, subjects: updater(prev.subjects, node.value) };
          case 'organs':
            if (node.filterKind === 'role') {
              return { ...prev, roles: updater(prev.roles, node.value) };
            }
            return { ...prev, organs: updater(prev.organs, node.value) };
          case 'years': {
            const y = Number(node.value);
            return { ...prev, years: updater(prev.years, y) };
          }
          case 'boards':
          case 'areas':
          case 'educationLevels':
          case 'degrees':
          case 'regions':
            return { ...prev, [activeCategory]: updater(prev[activeCategory], node.value) };
          default:
            return prev;
        }
      });
    },
    [activeCategory],
  );

  const handleIncludeNode = React.useCallback(
    (node: GenericTreeNode) => handleToggleNode(node, 'include'),
    [handleToggleNode],
  );

  const handleExcludeNode = React.useCallback(
    (node: GenericTreeNode) => handleToggleNode(node, 'exclude'),
    [handleToggleNode],
  );

  const currentSearchQuery = searchByCat[activeCategory] ?? '';
  const currentTreeData = React.useMemo(() => {
    const rawTree = categoryTrees[activeCategory];
    if (!rawTree) return null;
    return filterGenericTree(rawTree, currentSearchQuery, onlyWithQuestions);
  }, [categoryTrees, activeCategory, currentSearchQuery, onlyWithQuestions]);

  const autoExpandedSet = React.useMemo(
    () => new Set(currentTreeData?.autoExpandedIds ?? []),
    [currentTreeData],
  );

  const currentCategoryLabel =
    BUILDER_CATEGORIES.find((c) => c.key === activeCategory)?.label ?? '';
  const supportsSearch = activeCategory in categoryTrees;

  function handleClearAllClick() {
    if (totalActiveFilters === 0) return;
    if (totalActiveFilters >= 4) {
      setConfirmClearOpen(true);
    } else {
      setFilters(structuredClone(EMPTY_BUILDER_FILTERS));
    }
  }

  async function handleQuickCreateFolder(values: { name: string; icon: string }) {
    setQuickFolderBusy(true);
    setQuickFolderError(null);
    try {
      const res = await fetch('/api/study-folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { folder: FolderItemClientDto };
        error?: { message: string };
      };
      if (!res.ok || !json.ok || !json.data?.folder) {
        setQuickFolderError(json.error?.message ?? 'Não foi possível criar a pasta.');
        return;
      }
      const created = json.data.folder;
      setFolders((prev) =>
        [...prev, created].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
      );
      setSelectedFolderId(created.id);
      setQuickFolderOpen(false);
      setActionInfo(`Pasta "${created.name}" criada e selecionada.`);
    } catch {
      setQuickFolderError('Erro de comunicação ao criar pasta.');
    } finally {
      setQuickFolderBusy(false);
    }
  }

  async function handleGenerateNotebook() {
    setActionError(null);
    if (!selectedFolderId) {
      setActionError('Selecione ou crie uma pasta de destino antes de gerar o caderno.');
      return;
    }
    if (preview.totalFound === 0) {
      setActionError('Nenhuma questão encontrada com os filtros atuais. Ajuste os filtros.');
      return;
    }
    const finalName = displayedName.trim() || 'Caderno de Estudo';

    setIsGenerating(true);
    emitNavigationStart({ persistent: true });
    let navigating = false;
    try {
      const safeChunk = Math.max(5, Math.min(500, Math.floor(seriesChunkSize || 50)));
      const res = await fetch('/api/study-notebooks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          folderId: selectedFolderId,
          name: finalName,
          filters,
          generation: {
            orderBy,
            ...(limit ? { limit } : {}),
            ...(seriesEnabled ? { seriesChunkSize: safeChunk } : {}),
          },
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: {
          notebooks: Array<{ id: string; folderId: string; name: string }>;
          totalQuestionsMatched: number;
        };
        error?: { message: string };
      };
      if (!res.ok || !json.ok || !json.data?.notebooks?.length) {
        setActionError(json.error?.message ?? 'Não foi possível gerar o caderno.');
        return;
      }

      navigating = true;
      const created = json.data.notebooks;
      if (created.length === 1) {
        router.push(`/questoes/cadernos/${created[0]!.id}`);
      } else {
        router.push(`/questoes/pastas/${selectedFolderId}?createdSeries=${created.length}`);
      }
      router.refresh();
    } catch {
      setActionError('Erro de comunicação ao gerar o caderno.');
    } finally {
      setIsGenerating(false);
      if (!navigating) emitNavigationDone();
    }
  }

  const initialFolderObj = initialFolderId
    ? folders.find((f) => f.id === initialFolderId) ?? null
    : null;
  const backHref = initialFolderObj ? `/questoes/pastas/${initialFolderObj.id}` : '/questoes';

  const canGenerate =
    !isGenerating && !isLoadingPreview && preview.totalFound > 0 && Boolean(selectedFolderId);
  const disableReason = !selectedFolderId
    ? 'Crie ou selecione uma pasta de destino.'
    : preview.totalFound === 0
      ? 'Nenhuma questão encontrada para os filtros selecionados.'
      : null;

  return (
    <div className="space-y-5 pb-6">
      {/* Cabecalho */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <nav
            aria-label="Navegação estrutural"
            className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-secondary)]"
          >
            <Link href="/questoes" className="hover:text-[var(--text-primary)]">
              Questões
            </Link>
            <ChevronRight className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
            {initialFolderObj ? (
              <>
                <Link href={backHref} className="hover:text-[var(--text-primary)]">
                  {initialFolderObj.name}
                </Link>
                <ChevronRight className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
              </>
            ) : null}
            <span className="font-medium text-[var(--text-primary)]">Filtrar questões</span>
          </nav>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              Filtrar Questões
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-primary)]">
              <Layers className="h-3.5 w-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
              Objetivas (todas)
            </span>
          </div>
        </div>
      </div>

      {actionError ? (
        <Alert variant="error" role="alert">
          <div className="flex items-center justify-between gap-2">
            <span>{actionError}</span>
            <button type="button" onClick={() => setActionError(null)} aria-label="Fechar aviso">
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </Alert>
      ) : null}

      {actionInfo ? (
        <Alert variant="success" role="status">
          <div className="flex items-center justify-between gap-2">
            <span>{actionInfo}</span>
            <button type="button" onClick={() => setActionInfo(null)} aria-label="Fechar mensagem">
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </Alert>
      ) : null}

      {/* Barra horizontal mobile/tablet (< lg) para as 11 categorias */}
      <div className="lg:hidden">
        <div className="flex gap-1.5 overflow-x-auto pb-1.5" role="tablist" aria-label="Categorias de filtro">
          {BUILDER_CATEGORIES.map((cat) => {
            const count = countCategoryActiveFilters(filters, cat.key);
            const active = activeCategory === cat.key;
            return (
              <button
                key={cat.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveCategory(cat.key)}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                  active
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]',
                )}
              >
                <span>{cat.shortLabel}</span>
                {count > 0 ? (
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-[var(--brand-primary)]/12 text-[var(--brand-primary)]',
                    )}
                  >
                    {count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* GRID PRINCIPAL DE 3 COLUNAS (Desktop) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[220px_minmax(0,1fr)_340px]">
        {/* COLUNA 1: 11 categorias (Desktop) */}
        <aside className="hidden lg:block">
          <nav
            aria-label="Categorias de filtro"
            className="space-y-0.5 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2"
          >
            {BUILDER_CATEGORIES.map((cat) => {
              const count = countCategoryActiveFilters(filters, cat.key);
              const active = activeCategory === cat.key;
              return (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => setActiveCategory(cat.key)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-[var(--radius-sm)] px-3 py-2 text-left text-[13px] transition-colors',
                    active
                      ? 'bg-[var(--brand-primary)] font-semibold text-white'
                      : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]',
                  )}
                >
                  <span className="truncate">{cat.label}</span>
                  {count > 0 ? (
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-[var(--brand-primary)]/12 text-[var(--brand-primary)]',
                      )}
                    >
                      {count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* COLUNA 2: Seletor dinamico */}
        <section className="flex min-w-0 flex-col rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <header className="space-y-3 border-b border-[var(--border-subtle)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                {currentCategoryLabel}
              </h2>
              {supportsSearch ? (
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={onlyWithQuestions}
                    onChange={(e) => setOnlyWithQuestions(e.target.checked)}
                    className="rounded border-[var(--border-strong)]"
                  />
                  Só com questões
                </label>
              ) : null}
            </div>

            {supportsSearch ? (
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <Input
                  value={currentSearchQuery}
                  onChange={(e) =>
                    setSearchByCat((prev) => ({ ...prev, [activeCategory]: e.target.value }))
                  }
                  placeholder={`Pesquisar por nome em ${currentCategoryLabel.toLowerCase()}...`}
                  aria-label="Pesquisar por nome"
                  className="pl-9"
                />
              </div>
            ) : null}
          </header>

          <div className="scroll-stable max-h-[460px] flex-1 overflow-y-auto p-3">
            {currentTreeData ? (
              <CatalogTreeList
                nodes={currentTreeData.nodes}
                expandedIds={expandedIds}
                autoExpandedIds={autoExpandedSet}
                getSelectionState={getSelectionState}
                onToggleExpand={handleToggleExpand}
                onInclude={handleIncludeNode}
                onExclude={handleExcludeNode}
                emptyMessage={
                  normalizeSearchText(currentSearchQuery)
                    ? `Nenhum item encontrado para “${currentSearchQuery}”.`
                    : onlyWithQuestions
                      ? 'Nenhum item desta categoria possui questões no banco ainda.'
                      : 'Catálogo vazio.'
                }
              />
            ) : activeCategory === 'favorites' ? (
              <FavoritesPanel
                value={filters.favorites}
                onChange={(next: FavoritesFilterValue) =>
                  setFilters((prev) => ({ ...prev, favorites: next }))
                }
              />
            ) : activeCategory === 'statementTerms' ? (
              <StatementTermsPanel
                terms={filters.statementTerms}
                onAddTerm={(term, mode) =>
                  setFilters((prev) => addStatementTerm(prev, term, mode))
                }
                onRemoveTerm={(term, mode) =>
                  setFilters((prev) => ({
                    ...prev,
                    statementTerms: {
                      ...prev.statementTerms,
                      [mode]: prev.statementTerms[mode].filter((t) => t !== term),
                    },
                  }))
                }
              />
            ) : (
              <OptionsPanel
                options={filters.options}
                onSetCommentary={(val: CommentaryFilterValue) =>
                  setFilters((prev) => ({ ...prev, options: { ...prev.options, commentary: val } }))
                }
                onToggleDifficulty={(val: DifficultyLevel) =>
                  setFilters((prev) => ({
                    ...prev,
                    options: {
                      ...prev.options,
                      difficulties: toggleOptionArrayValue(prev.options.difficulties, val),
                    },
                  }))
                }
                onToggleQuestionType={(val: QuestionTypeFilterValue) =>
                  setFilters((prev) => ({
                    ...prev,
                    options: {
                      ...prev.options,
                      questionTypes: toggleOptionArrayValue(prev.options.questionTypes, val),
                    },
                  }))
                }
                onSetExpectedAnswer={(val: ExpectedAnswerFilterValue) =>
                  setFilters((prev) => ({
                    ...prev,
                    options: { ...prev.options, expectedAnswer: val },
                  }))
                }
                onToggleResolutionStatus={(val: ResolutionStatusFilterValue) =>
                  setFilters((prev) => ({
                    ...prev,
                    options: {
                      ...prev.options,
                      resolutionStatus: toggleOptionArrayValue(prev.options.resolutionStatus, val),
                    },
                  }))
                }
              />
            )}
          </div>
        </section>

        {/* COLUNA 3: Filtros ativos, atalhos e contagem */}
        <aside className="flex min-w-0 flex-col justify-between rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          {/* Cabecalho */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
            <span className="text-xs font-semibold text-[var(--text-primary)] tabular-nums">
              Filtros ativos: {totalActiveFilters}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={totalActiveFilters === 0}
                onClick={handleClearAllClick}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--status-incorrect-fg)] disabled:opacity-40"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                Limpar todos
              </button>
              <button
                type="button"
                disabled={totalActiveFilters === 0}
                onClick={() => setPresetsModalMode('save')}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/10 disabled:opacity-40"
              >
                <Bookmark className="h-3 w-3" aria-hidden="true" />
                Salvar
              </button>
              <button
                type="button"
                onClick={() => setPresetsModalMode('load')}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]"
              >
                <FolderOpen className="h-3 w-3" aria-hidden="true" />
                Carregar
              </button>
            </div>
          </div>

          {/* Lista rolavel de chips */}
          <div className="scroll-stable max-h-[260px] min-h-[160px] flex-1 overflow-y-auto p-3">
            {activeChips.length === 0 ? (
              <p className="py-8 text-center text-xs text-[var(--text-secondary)]">
                Nenhum filtro aplicado. Todas as questões disponíveis serão consideradas.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {activeChips.map((chip) => (
                  <span
                    key={chip.id}
                    className={cn(
                      'inline-flex max-w-full items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium',
                      chip.mode === 'include'
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                        : chip.mode === 'exclude'
                          ? 'border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-200'
                          : 'border-[var(--brand-primary)]/30 bg-[var(--brand-primary)]/10 text-[var(--text-primary)]',
                    )}
                  >
                    <span className="truncate">
                      <strong className="opacity-80">{chip.prefix}:</strong> {chip.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => setFilters((prev) => chip.remove(prev))}
                      aria-label={`Remover filtro ${chip.prefix}: ${chip.label}`}
                      className="shrink-0 opacity-75 hover:opacity-100"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Atalhos fixos OPCOES */}
          <div className="space-y-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-4 py-3">
            <p className="text-[10px] font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
              Opções rápidas
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={filters.options.removeAnnulled}
                onClick={() =>
                  setFilters((prev) => ({
                    ...prev,
                    options: { ...prev.options, removeAnnulled: !prev.options.removeAnnulled },
                  }))
                }
                className={cn(
                  'rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                  filters.options.removeAnnulled
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--brand-primary)]',
                )}
              >
                Remover anuladas
              </button>
              <button
                type="button"
                aria-pressed={filters.options.removeOutdated}
                onClick={() =>
                  setFilters((prev) => ({
                    ...prev,
                    options: { ...prev.options, removeOutdated: !prev.options.removeOutdated },
                  }))
                }
                className={cn(
                  'rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                  filters.options.removeOutdated
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--brand-primary)]',
                )}
              >
                Remover desatualizadas
              </button>
            </div>
          </div>

          {/* Barra de resultado + ferramentas */}
          <div className="space-y-2.5 border-t border-[var(--border-subtle)] px-4 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                {isLoadingPreview ? (
                  <Loader2
                    className="h-4 w-4 animate-spin text-[var(--brand-primary)]"
                    aria-hidden="true"
                  />
                ) : null}
                {preview.totalFound}{' '}
                {preview.totalFound === 1 ? 'questão encontrada' : 'questões encontradas'}
              </span>
              {limit ? (
                <span className="rounded bg-[var(--bg-surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] tabular-nums">
                  limite: {limit}
                </span>
              ) : null}
            </div>

            {previewError ? (
              <p className="text-[11px] text-[var(--status-incorrect-fg)]">{previewError}</p>
            ) : null}

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() => setEditQtyOpen(true)}
                className="inline-flex items-center gap-1 font-medium text-[var(--brand-primary)] hover:underline"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                Editar quantidades
              </button>
              <button
                type="button"
                onClick={() => setShowDifficultyPanel((prev) => !prev)}
                className="inline-flex items-center gap-1 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline"
              >
                <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                Calcular dificuldade
              </button>
            </div>

            {showDifficultyPanel ? (
              <div className="space-y-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-2.5 text-[11px]">
                {(
                  ['VERY_EASY', 'EASY', 'MEDIUM', 'HARD', 'VERY_HARD'] as DifficultyLevel[]
                ).map((lvl) => (
                  <div key={lvl} className="flex items-center justify-between gap-2 tabular-nums">
                    <span className="text-[var(--text-secondary)]">{DIFFICULTY_LABELS[lvl]}</span>
                    <span className="font-semibold text-[var(--text-primary)]">
                      {preview.difficultyBreakdown[lvl]}
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-1 tabular-nums">
                  <span className="text-[var(--text-secondary)]">Não classificada</span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {preview.difficultyBreakdown.UNCLASSIFIED}
                  </span>
                </div>
              </div>
            ) : null}
          </div>
        </aside>
      </div>

      {/* RODAPE DE GERACAO DO CADERNO */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-end">
          <div className="space-y-1.5 lg:col-span-4">
            <label
              htmlFor="notebook-name-input"
              className="block text-xs font-semibold text-[var(--text-primary)]"
            >
              Nome do caderno
            </label>
            <Input
              id="notebook-name-input"
              value={displayedName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="Ex.: Seguridade Social — CEBRASPE"
              maxLength={160}
            />
          </div>

          <div className="space-y-1.5 lg:col-span-4">
            <label
              htmlFor="notebook-folder-select"
              className="block text-xs font-semibold text-[var(--text-primary)]"
            >
              Pasta de destino
            </label>
            <div className="flex items-center gap-2">
              <select
                id="notebook-folder-select"
                value={selectedFolderId}
                onChange={(e) => setSelectedFolderId(e.target.value)}
                className="h-10 min-w-0 flex-1 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)]"
              >
                {folders.length === 0 ? (
                  <option value="">Nenhuma pasta criada ainda</option>
                ) : (
                  folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))
                )}
              </select>
              <Button
                type="button"
                variant="outline"
                size="md"
                onClick={() => {
                  setQuickFolderError(null);
                  setQuickFolderOpen(true);
                }}
                title="Criar nova pasta sem perder os filtros"
              >
                <FolderPlus className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Nova pasta</span>
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-1.5 lg:col-span-4 lg:items-end">
            <Button
              type="button"
              size="lg"
              disabled={!canGenerate}
              loading={isGenerating}
              loadingText="Gerando caderno..."
              onClick={() => void handleGenerateNotebook()}
              className="w-full lg:w-auto"
            >
              GERAR CADERNO
            </Button>
            {disableReason ? (
              <p className="text-[11px] text-[var(--text-secondary)]">{disableReason}</p>
            ) : null}
          </div>
        </div>

        {/* Gerar cadernos em serie */}
        <div className="mt-4 space-y-2 border-t border-[var(--border-subtle)] pt-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={seriesEnabled}
                onChange={(e) => setSeriesEnabled(e.target.checked)}
                className="rounded border-[var(--border-strong)]"
              />
              Gerar cadernos em série
            </label>
            <span
              className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)]"
              title="Divide automaticamente as questões encontradas em múltiplos cadernos sequenciais sem repetir questões."
            >
              <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Divide sem repetir questões
            </span>

            {seriesEnabled ? (
              <div className="flex items-center gap-2">
                <label
                  htmlFor="series-chunk-input"
                  className="text-xs text-[var(--text-secondary)]"
                >
                  Questões por caderno:
                </label>
                <Input
                  id="series-chunk-input"
                  type="number"
                  min={5}
                  max={500}
                  value={seriesChunkSize}
                  onChange={(e) =>
                    setSeriesChunkSize(Math.max(5, Math.min(500, Number(e.target.value) || 5)))
                  }
                  className="h-8 w-20 text-xs tabular-nums"
                />
              </div>
            ) : null}
          </div>

          {seriesEnabled && seriesPreview.length > 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">
              Serão criados{' '}
              <strong className="text-[var(--text-primary)]">{seriesPreview.length}</strong>{' '}
              {seriesPreview.length === 1 ? 'caderno' : 'cadernos'}:{' '}
              {seriesPreview
                .slice(0, 5)
                .map((item) => `${item.name} [${item.count}]`)
                .join(', ')}
              {seriesPreview.length > 5 ? `, ... (+${seriesPreview.length - 5})` : ''}
            </p>
          ) : null}
        </div>
      </section>

      {/* Modais carregados sob demanda via next/dynamic */}
      <EditQuantitiesModal
        open={editQtyOpen}
        totalFound={preview.totalFound}
        limit={limit}
        orderBy={orderBy}
        subjectBreakdown={preview.subjectBreakdown}
        onClose={() => setEditQtyOpen(false)}
        onApply={({ limit: nextLimit, orderBy: nextOrder }) => {
          setLimit(nextLimit);
          setOrderBy(nextOrder);
        }}
      />

      <PresetsModal
        open={presetsModalMode !== null}
        mode={presetsModalMode ?? 'load'}
        currentFilters={filters}
        presets={presets}
        notebooks={initialNotebooks}
        onClose={() => setPresetsModalMode(null)}
        onPresetSaved={(preset) => {
          setPresets((prev) => [preset, ...prev]);
          setActionInfo(`Filtro "${preset.name}" salvo com sucesso.`);
        }}
        onPresetDeleted={(id) => setPresets((prev) => prev.filter((p) => p.id !== id))}
        onApplyFilters={(raw, label) => {
          setFilters(normalizeLoadedFilters(raw));
          setActionInfo(`Filtros de "${label}" aplicados.`);
        }}
      />

      <FolderFormDialog
        open={quickFolderOpen}
        mode="create"
        submitting={quickFolderBusy}
        error={quickFolderError}
        onClose={() => setQuickFolderOpen(false)}
        onSubmit={(values) => void handleQuickCreateFolder(values)}
      />

      <Dialog
        open={confirmClearOpen}
        onClose={() => setConfirmClearOpen(false)}
        title="Limpar todos os filtros?"
        description={`Você possui ${totalActiveFilters} filtros ativos. Deseja remover todos de uma vez?`}
      >
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => setConfirmClearOpen(false)}>
            Cancelar
          </Button>
          <Button
            type="button"
            variant="danger"
            onClick={() => {
              setFilters(structuredClone(EMPTY_BUILDER_FILTERS));
              setConfirmClearOpen(false);
            }}
          >
            Limpar todos
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
