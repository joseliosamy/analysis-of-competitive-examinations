'use client';

import * as React from 'react';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Edit3,
  FolderInput,
  FolderTree,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import type {
  SubjectTreeDto,
  TaxonomySearchResultItem,
  TopicNodeTreeDto,
} from '@/modules/taxonomy/normalize';
import {
  DeleteProtectedModal,
  type DuplicateSuggestion,
  MoveNodeModal,
  NodeFormModal,
} from './taxonomy-modals';
import {
  getSubjectKey,
  getTopicKey,
  type SelectedTaxonomyRef,
  TaxonomyTree,
} from './taxonomy-tree';

interface TaxonomyManagerProps {
  initialTree: SubjectTreeDto[];
}

function findTopicInTree(
  tree: SubjectTreeDto[],
  topicId: string,
): { subject: SubjectTreeDto; node: TopicNodeTreeDto; siblings: TopicNodeTreeDto[] } | null {
  function walk(
    subject: SubjectTreeDto,
    nodes: TopicNodeTreeDto[],
  ): { subject: SubjectTreeDto; node: TopicNodeTreeDto; siblings: TopicNodeTreeDto[] } | null {
    for (const node of nodes) {
      if (node.id === topicId) {
        return { subject, node, siblings: nodes };
      }
      const found = walk(subject, node.children);
      if (found) return found;
    }
    return null;
  }

  for (const subject of tree) {
    const found = walk(subject, subject.children);
    if (found) return found;
  }
  return null;
}

function collectAllExpandableKeys(tree: SubjectTreeDto[]): Set<string> {
  const keys = new Set<string>();
  function walkTopics(nodes: TopicNodeTreeDto[]) {
    for (const node of nodes) {
      if (node.children.length > 0) {
        keys.add(getTopicKey(node.id));
        walkTopics(node.children);
      }
    }
  }

  for (const subject of tree) {
    if (subject.children.length > 0) {
      keys.add(getSubjectKey(subject.id));
      walkTopics(subject.children);
    }
  }
  return keys;
}

export function TaxonomyManager({ initialTree }: TaxonomyManagerProps) {
  const [tree, setTree] = React.useState<SubjectTreeDto[]>(initialTree);
  const [includeInactive, setIncludeInactive] = React.useState(true);
  const [expandedKeys, setExpandedKeys] = React.useState<Set<string>>(() =>
    collectAllExpandableKeys(initialTree),
  );
  const [selected, setSelected] = React.useState<SelectedTaxonomyRef>(() =>
    initialTree[0] ? { kind: 'SUBJECT', id: initialTree[0].id } : null,
  );
  const [isLoadingTree, setIsLoadingTree] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    variant: 'success' | 'error';
    message: string;
  } | null>(null);

  // Busca real no banco
  const [searchQuery, setSearchQuery] = React.useState('');
  const [searchResults, setSearchResults] = React.useState<TaxonomySearchResultItem[]>([]);
  const [isSearching, setIsSearching] = React.useState(false);

  // Modais
  const [formModal, setFormModal] = React.useState<{
    open: boolean;
    mode: 'create-subject' | 'edit-subject' | 'create-topic' | 'edit-topic';
    subjectId?: string;
    parentId?: string | null;
    nodeId?: string;
    parentPathLabel?: string;
    initialName?: string;
    initialDescription?: string;
  }>({ open: false, mode: 'create-subject' });
  const [formError, setFormError] = React.useState<string | null>(null);
  const [duplicateSuggestion, setDuplicateSuggestion] = React.useState<DuplicateSuggestion | null>(
    null,
  );
  const [isMutating, setIsMutating] = React.useState(false);

  const [moveModalOpen, setMoveModalOpen] = React.useState(false);
  const [moveError, setMoveError] = React.useState<string | null>(null);

  const [deleteModalOpen, setDeleteModalOpen] = React.useState(false);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);

  const refreshTree = React.useCallback(
    async (nextIncludeInactive = includeInactive) => {
      setIsLoadingTree(true);
      try {
        const res = await fetch(
          `/api/taxonomy/tree?includeInactive=${String(nextIncludeInactive)}`,
          { cache: 'no-store' },
        );
        const payload = (await res.json()) as {
          ok: boolean;
          data?: { tree: SubjectTreeDto[] };
          error?: { message: string };
        };
        if (!res.ok || !payload.ok || !payload.data) {
          setFeedback({
            variant: 'error',
            message: payload.error?.message ?? 'Não foi possível carregar a árvore de taxonomia.',
          });
          return null;
        }
        setTree(payload.data.tree);
        return payload.data.tree;
      } catch {
        setFeedback({ variant: 'error', message: 'Erro de conexão ao atualizar a taxonomia.' });
        return null;
      } finally {
        setIsLoadingTree(false);
      }
    },
    [includeInactive],
  );

  // Busca com debounce (250ms) contra PostgreSQL
  React.useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const res = await fetch(
          `/api/taxonomy/search?q=${encodeURIComponent(trimmed)}&includeInactive=${String(includeInactive)}`,
          { signal: controller.signal, cache: 'no-store' },
        );
        const payload = (await res.json()) as {
          ok: boolean;
          data?: { results: TaxonomySearchResultItem[] };
        };
        if (res.ok && payload.ok && payload.data) {
          setSearchResults(payload.data.results);
        }
      } catch {
        // Ignora abort de digitacao
      } finally {
        setIsSearching(false);
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, includeInactive]);

  const selectedSubject =
    selected?.kind === 'SUBJECT' ? (tree.find((s) => s.id === selected.id) ?? null) : null;
  const selectedTopicMatch = selected?.kind === 'TOPIC' ? findTopicInTree(tree, selected.id) : null;
  const selectedTopic = selectedTopicMatch?.node ?? null;

  function expandPathForTopic(topic: TopicNodeTreeDto) {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      next.add(getSubjectKey(topic.subjectId));
      for (const crumb of topic.breadcrumb) {
        if (crumb.kind === 'TOPIC' && crumb.id !== topic.id) {
          next.add(getTopicKey(crumb.id));
        }
      }
      return next;
    });
  }

  function handleSelectSearchResult(item: TaxonomySearchResultItem) {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      next.add(getSubjectKey(item.subjectId));
      for (const crumb of item.breadcrumb) {
        if (crumb.kind === 'TOPIC' && crumb.id !== item.id) {
          next.add(getTopicKey(crumb.id));
        }
      }
      return next;
    });

    if (item.kind === 'SUBJECT') {
      setSelected({ kind: 'SUBJECT', id: item.id });
    } else {
      setSelected({ kind: 'TOPIC', id: item.id, subjectId: item.subjectId });
    }
    setSearchQuery('');
    setSearchResults([]);
  }

  function handleToggleExpand(key: string) {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  async function handleToggleIncludeInactive() {
    const next = !includeInactive;
    setIncludeInactive(next);
    await refreshTree(next);
  }

  function openCreateSubjectModal() {
    setFormError(null);
    setDuplicateSuggestion(null);
    setFormModal({ open: true, mode: 'create-subject', initialName: '', initialDescription: '' });
  }

  function openCreateTopicModal(params: {
    subjectId: string;
    parentId: string | null;
    parentPathLabel: string;
  }) {
    setFormError(null);
    setDuplicateSuggestion(null);
    setFormModal({
      open: true,
      mode: 'create-topic',
      subjectId: params.subjectId,
      parentId: params.parentId,
      parentPathLabel: params.parentPathLabel,
      initialName: '',
      initialDescription: '',
    });
  }

  function openEditSelectedModal() {
    setFormError(null);
    setDuplicateSuggestion(null);
    if (selectedSubject) {
      setFormModal({
        open: true,
        mode: 'edit-subject',
        subjectId: selectedSubject.id,
        initialName: selectedSubject.name,
        initialDescription: selectedSubject.description ?? '',
      });
    } else if (selectedTopic) {
      setFormModal({
        open: true,
        mode: 'edit-topic',
        subjectId: selectedTopic.subjectId,
        nodeId: selectedTopic.id,
        initialName: selectedTopic.name,
        initialDescription: selectedTopic.description ?? '',
      });
    }
  }

  async function handleFormSubmit(values: { name: string; description: string }) {
    setIsMutating(true);
    setFormError(null);
    setDuplicateSuggestion(null);

    try {
      let url = '';
      let method: 'POST' | 'PATCH' = 'POST';
      let body: Record<string, unknown> = {};

      if (formModal.mode === 'create-subject') {
        url = '/api/taxonomy/subjects';
        method = 'POST';
        body = { name: values.name, description: values.description || null };
      } else if (formModal.mode === 'edit-subject' && formModal.subjectId) {
        url = `/api/taxonomy/subjects/${formModal.subjectId}`;
        method = 'PATCH';
        body = { name: values.name, description: values.description || null };
      } else if (formModal.mode === 'create-topic' && formModal.subjectId) {
        url = '/api/taxonomy/nodes';
        method = 'POST';
        body = {
          subjectId: formModal.subjectId,
          parentId: formModal.parentId ?? null,
          name: values.name,
          description: values.description || null,
        };
      } else if (formModal.mode === 'edit-topic' && formModal.nodeId) {
        url = `/api/taxonomy/nodes/${formModal.nodeId}`;
        method = 'PATCH';
        body = { name: values.name, description: values.description || null };
      }

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const payload = (await res.json()) as {
        ok: boolean;
        data?: { subject?: { id: string }; node?: { id: string; subjectId: string } };
        error?: {
          code: string;
          message: string;
          meta?: { existingNode?: DuplicateSuggestion };
        };
      };

      if (!res.ok || !payload.ok) {
        setFormError(payload.error?.message ?? 'Erro ao salvar categoria.');
        if (payload.error?.meta?.existingNode) {
          setDuplicateSuggestion(payload.error.meta.existingNode);
        }
        return;
      }

      setFormModal((prev) => ({ ...prev, open: false }));
      const nextTree = await refreshTree();

      if (formModal.mode === 'create-subject' && payload.data?.subject) {
        setSelected({ kind: 'SUBJECT', id: payload.data.subject.id });
        setFeedback({ variant: 'success', message: 'Matéria criada com sucesso.' });
      } else if (formModal.mode === 'create-topic' && payload.data?.node && nextTree) {
        const createdMatch = findTopicInTree(nextTree, payload.data.node.id);
        if (createdMatch) {
          expandPathForTopic(createdMatch.node);
        }
        setSelected({
          kind: 'TOPIC',
          id: payload.data.node.id,
          subjectId: payload.data.node.subjectId,
        });
        setFeedback({ variant: 'success', message: 'Assunto adicionado à árvore com sucesso.' });
      } else {
        setFeedback({ variant: 'success', message: 'Alterações salvas com sucesso.' });
      }
    } catch {
      setFormError('Falha de comunicação ao salvar categoria.');
    } finally {
      setIsMutating(false);
    }
  }

  async function handleToggleActiveSelected() {
    setIsMutating(true);
    setFeedback(null);
    try {
      const url = selectedSubject
        ? `/api/taxonomy/subjects/${selectedSubject.id}`
        : selectedTopic
          ? `/api/taxonomy/nodes/${selectedTopic.id}`
          : '';
      if (!url) return;

      const nextActive = selectedSubject ? !selectedSubject.isActive : !selectedTopic!.isActive;
      const res = await fetch(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: nextActive }),
      });
      const payload = (await res.json()) as { ok: boolean; error?: { message: string } };
      if (!res.ok || !payload.ok) {
        setFeedback({
          variant: 'error',
          message: payload.error?.message ?? 'Não foi possível alterar a situação.',
        });
        return;
      }

      setDeleteModalOpen(false);
      await refreshTree();
      setFeedback({
        variant: 'success',
        message: nextActive
          ? 'Categoria reativada com sucesso.'
          : 'Categoria desativada com histórico preservado.',
      });
    } finally {
      setIsMutating(false);
    }
  }

  async function handleConfirmMove(params: {
    targetSubjectId: string;
    targetParentId: string | null;
  }) {
    if (!selectedTopic) return;
    setIsMutating(true);
    setMoveError(null);
    try {
      const res = await fetch(`/api/taxonomy/nodes/${selectedTopic.id}/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const payload = (await res.json()) as { ok: boolean; error?: { message: string } };
      if (!res.ok || !payload.ok) {
        setMoveError(payload.error?.message ?? 'Não foi possível mover a categoria.');
        return;
      }

      setMoveModalOpen(false);
      const nextTree = await refreshTree();
      if (nextTree) {
        const movedMatch = findTopicInTree(nextTree, selectedTopic.id);
        if (movedMatch) {
          expandPathForTopic(movedMatch.node);
          setSelected({
            kind: 'TOPIC',
            id: movedMatch.node.id,
            subjectId: movedMatch.node.subjectId,
          });
        }
      }
      setFeedback({
        variant: 'success',
        message: 'Categoria movida preservando identificador, descendentes e classificações.',
      });
    } catch {
      setMoveError('Erro de comunicação ao mover a categoria.');
    } finally {
      setIsMutating(false);
    }
  }

  async function handleConfirmDelete() {
    setIsMutating(true);
    setDeleteError(null);
    try {
      const url = selectedSubject
        ? `/api/taxonomy/subjects/${selectedSubject.id}`
        : selectedTopic
          ? `/api/taxonomy/nodes/${selectedTopic.id}`
          : '';
      if (!url) return;

      const res = await fetch(url, { method: 'DELETE' });
      const payload = (await res.json()) as { ok: boolean; error?: { message: string } };
      if (!res.ok || !payload.ok) {
        setDeleteError(payload.error?.message ?? 'Não foi possível excluir esta categoria.');
        return;
      }

      setDeleteModalOpen(false);
      const nextTree = await refreshTree();
      setSelected(nextTree?.[0] ? { kind: 'SUBJECT', id: nextTree[0].id } : null);
      setFeedback({ variant: 'success', message: 'Categoria excluída com segurança.' });
    } catch {
      setDeleteError('Erro de comunicação ao excluir categoria.');
    } finally {
      setIsMutating(false);
    }
  }

  async function handleReorder(direction: 'up' | 'down') {
    setIsMutating(true);
    setFeedback(null);
    try {
      if (selectedSubject) {
        const ids = tree.map((s) => s.id);
        const idx = ids.indexOf(selectedSubject.id);
        const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (idx < 0 || swapIdx < 0 || swapIdx >= ids.length) return;
        const copy = [...ids];
        [copy[idx], copy[swapIdx]] = [copy[swapIdx]!, copy[idx]!];

        const res = await fetch('/api/taxonomy/subjects/reorder', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderedIds: copy }),
        });
        if (res.ok) {
          await refreshTree();
          setFeedback({ variant: 'success', message: 'Ordem das matérias atualizada.' });
        }
      } else if (selectedTopic && selectedTopicMatch) {
        const ids = selectedTopicMatch.siblings.map((n) => n.id);
        const idx = ids.indexOf(selectedTopic.id);
        const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (idx < 0 || swapIdx < 0 || swapIdx >= ids.length) return;
        const copy = [...ids];
        [copy[idx], copy[swapIdx]] = [copy[swapIdx]!, copy[idx]!];

        const res = await fetch('/api/taxonomy/nodes/reorder', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subjectId: selectedTopic.subjectId,
            parentId: selectedTopic.parentId,
            orderedIds: copy,
          }),
        });
        if (res.ok) {
          await refreshTree();
          setFeedback({ variant: 'success', message: 'Ordem dos assuntos atualizada.' });
        }
      }
    } finally {
      setIsMutating(false);
    }
  }

  const canMoveUp = selectedSubject
    ? tree.findIndex((s) => s.id === selectedSubject.id) > 0
    : selectedTopicMatch
      ? selectedTopicMatch.siblings.findIndex((n) => n.id === selectedTopic?.id) > 0
      : false;

  const canMoveDown = selectedSubject
    ? tree.findIndex((s) => s.id === selectedSubject.id) < tree.length - 1
    : selectedTopicMatch
      ? selectedTopicMatch.siblings.findIndex((n) => n.id === selectedTopic?.id) <
        selectedTopicMatch.siblings.length - 1
      : false;

  const totalSubjects = tree.length;
  const totalTopics = tree.reduce((sum, s) => sum + s.topicCount, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--text-primary)]">
            Taxonomia de Conhecimentos
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Organize matérias, assuntos e subassuntos em profundidade variável com integridade
            hierárquica garantida.
          </p>
        </div>

        <Button
          onClick={openCreateSubjectModal}
          className="w-full shrink-0 whitespace-nowrap sm:w-auto"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Nova Matéria
        </Button>
      </div>

      {feedback ? (
        <Alert
          variant={feedback.variant}
          role={feedback.variant === 'error' ? 'alert' : 'status'}
          className="flex items-center justify-between gap-3"
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dispensar aviso"
            className="rounded p-1 hover:bg-black/5"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </Alert>
      ) : null}

      {/* Barra de Busca e Controles */}
      <Card>
        <CardContent className="space-y-3 pt-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <Input
                type="text"
                role="searchbox"
                aria-label="Pesquisar matéria ou assunto"
                placeholder="Pesquisar matéria, assunto ou subassunto (ignora acentos e maiúsculas)..."
                value={searchQuery}
                onChange={(e) => {
                  const nextValue = e.target.value;
                  setSearchQuery(nextValue);
                  if (!nextValue.trim()) {
                    setSearchResults([]);
                    setIsSearching(false);
                  }
                }}
                className="pr-9 pl-9"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSearchResults([]);
                  }}
                  aria-label="Limpar busca"
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setExpandedKeys(collectAllExpandableKeys(tree))}
                disabled={tree.length === 0}
              >
                <ChevronsUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                Expandir tudo
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setExpandedKeys(new Set())}
                disabled={expandedKeys.size === 0}
              >
                <ChevronsDownUp className="h-3.5 w-3.5" aria-hidden="true" />
                Recolher tudo
              </Button>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={includeInactive}
                  onChange={handleToggleIncludeInactive}
                  className="h-3.5 w-3.5 accent-[var(--brand-primary)]"
                />
                Mostrar desativados
              </label>
            </div>
          </div>

          {/* Resultados da Busca */}
          {searchQuery.trim() ? (
            <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
              <div className="mb-2 flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>Resultados da pesquisa</span>
                {isSearching ? (
                  <span className="inline-flex items-center gap-1">
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    Buscando...
                  </span>
                ) : (
                  <span className="tabular-nums">{searchResults.length} encontrado(s)</span>
                )}
              </div>

              {!isSearching && searchResults.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  Nenhuma matéria ou assunto encontrado para &ldquo;{searchQuery.trim()}&rdquo;.
                </p>
              ) : (
                <ul className="scroll-stable m-0 max-h-60 space-y-1.5 overflow-y-auto p-0">
                  {searchResults.map((item) => (
                    <li key={`${item.kind}-${item.id}`} className="list-none">
                      <button
                        type="button"
                        onClick={() => handleSelectSearchResult(item)}
                        className="flex w-full items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-left hover:border-[var(--brand-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[var(--text-primary)]">
                            {item.name}
                          </p>
                          <p className="truncate text-xs text-[var(--text-secondary)]">
                            {item.fullPath}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Badge variant={item.isActive ? 'correct' : 'pending'}>
                            {item.isActive ? 'Ativo' : 'Inativo'}
                          </Badge>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Layout Mestre-Detalhe */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Coluna Esquerda: Arvore */}
        <Card className="lg:col-span-6">
          <CardHeader className="flex-col items-start gap-1 border-b border-[var(--border-subtle)] pb-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle>Árvore de Conhecimentos</CardTitle>
            <div className="flex items-center gap-2 text-xs whitespace-nowrap text-[var(--text-secondary)]">
              {isLoadingTree ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : null}
              <span className="tabular-nums">
                {totalSubjects} matéria(s) · {totalTopics} assunto(s)
              </span>
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            {tree.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)] px-4 py-10 text-center">
                <FolderTree className="h-8 w-8 text-[var(--text-muted)]" aria-hidden="true" />
                <p className="mt-3 text-sm font-medium text-[var(--text-primary)]">
                  Nenhuma matéria cadastrada ainda
                </p>
                <p className="mt-1 max-w-sm text-xs text-[var(--text-secondary)]">
                  Comece criando uma matéria raiz (ex.: Direito Previdenciário) e adicione quantos
                  níveis de assuntos e subassuntos precisar.
                </p>
                <Button size="sm" onClick={openCreateSubjectModal} className="mt-4">
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Criar primeira matéria
                </Button>
              </div>
            ) : (
              <TaxonomyTree
                tree={tree}
                expandedKeys={expandedKeys}
                selected={selected}
                onToggleExpand={handleToggleExpand}
                onSelect={(ref) => setSelected(ref)}
                onQuickAddChild={openCreateTopicModal}
              />
            )}
          </CardContent>
        </Card>

        {/* Coluna Direita: Inspetor do Item Selecionado */}
        <Card className="lg:col-span-6">
          <CardHeader className="border-b border-[var(--border-subtle)] pb-3">
            <CardTitle>Detalhes e Ações</CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            {!selectedSubject && !selectedTopic ? (
              <p className="text-sm text-[var(--text-secondary)]">
                Selecione uma matéria ou assunto na árvore para visualizar o caminho hierárquico,
                reordenar, mover, editar ou desativar.
              </p>
            ) : (
              <div className="space-y-5">
                {/* Breadcrumb hierarquico real */}
                <nav
                  aria-label="Caminho hierárquico"
                  className="flex flex-wrap items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--bg-surface-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]"
                >
                  {selectedSubject ? (
                    <span className="font-medium text-[var(--text-primary)]">
                      {selectedSubject.name}
                    </span>
                  ) : (
                    selectedTopic?.breadcrumb.map((crumb, index) => (
                      <React.Fragment key={crumb.id}>
                        {index > 0 ? (
                          <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        ) : null}
                        <button
                          type="button"
                          onClick={() =>
                            setSelected(
                              crumb.kind === 'SUBJECT'
                                ? { kind: 'SUBJECT', id: crumb.id }
                                : {
                                    kind: 'TOPIC',
                                    id: crumb.id,
                                    subjectId: selectedTopic.subjectId,
                                  },
                            )
                          }
                          className={
                            index === selectedTopic.breadcrumb.length - 1
                              ? 'font-semibold text-[var(--text-primary)]'
                              : 'hover:text-[var(--brand-primary)] hover:underline'
                          }
                        >
                          {crumb.name}
                        </button>
                      </React.Fragment>
                    ))
                  )}
                </nav>

                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-lg font-semibold text-[var(--text-primary)]">
                      {selectedSubject ? selectedSubject.name : selectedTopic?.name}
                    </h3>
                    <p className="mt-1 text-sm text-[var(--text-secondary)]">
                      {(selectedSubject
                        ? selectedSubject.description
                        : selectedTopic?.description) || 'Sem descrição cadastrada.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge
                      variant={
                        (selectedSubject ? selectedSubject.isActive : selectedTopic?.isActive)
                          ? 'correct'
                          : 'pending'
                      }
                    >
                      {(selectedSubject ? selectedSubject.isActive : selectedTopic?.isActive)
                        ? 'Ativo'
                        : 'Desativado'}
                    </Badge>
                    <Badge variant="info" className="tabular-nums">
                      {selectedSubject ? 'Raiz (Nível 0)' : `Nível ${selectedTopic?.depth ?? 1}`}
                    </Badge>
                  </div>
                </div>

                {/* Contadores estruturais */}
                <dl className="grid grid-cols-3 gap-2 sm:gap-3">
                  <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-2.5 sm:p-3">
                    <dt className="text-[11px] text-[var(--text-secondary)] sm:text-xs">
                      Filhos diretos
                    </dt>
                    <dd className="mt-1 text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                      {selectedSubject
                        ? selectedSubject.children.length
                        : (selectedTopic?.childrenCount ?? 0)}
                    </dd>
                  </div>
                  <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-2.5 sm:p-3">
                    <dt className="text-[11px] text-[var(--text-secondary)] sm:text-xs">
                      Descendentes
                    </dt>
                    <dd className="mt-1 text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                      {selectedSubject
                        ? selectedSubject.topicCount
                        : (selectedTopic?.descendantCount ?? 0)}
                    </dd>
                  </div>
                  <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-2.5 sm:p-3">
                    <dt className="text-[11px] text-[var(--text-secondary)] sm:text-xs">
                      Questões
                    </dt>
                    <dd className="mt-1 text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                      {selectedSubject
                        ? selectedSubject.totalQuestionCount
                        : (selectedTopic?.subtreeQuestionCount ?? 0)}
                    </dd>
                  </div>
                </dl>

                {/* Acoes contextuais */}
                <div className="flex flex-wrap gap-2 border-t border-[var(--border-subtle)] pt-4">
                  {(selectedSubject ? selectedSubject.isActive : selectedTopic?.isActive) ? (
                    <Button
                      size="sm"
                      onClick={() => {
                        if (selectedSubject) {
                          openCreateTopicModal({
                            subjectId: selectedSubject.id,
                            parentId: null,
                            parentPathLabel: selectedSubject.name,
                          });
                        } else if (selectedTopic) {
                          openCreateTopicModal({
                            subjectId: selectedTopic.subjectId,
                            parentId: selectedTopic.id,
                            parentPathLabel: selectedTopic.breadcrumb
                              .map((b) => b.name)
                              .join(' > '),
                          });
                        }
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      {selectedSubject ? 'Novo Assunto' : 'Novo Subassunto'}
                    </Button>
                  ) : null}

                  <Button variant="outline" size="sm" onClick={openEditSelectedModal}>
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    Editar
                  </Button>

                  {selectedTopic ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setMoveError(null);
                        setMoveModalOpen(true);
                      }}
                    >
                      <FolderInput className="h-3.5 w-3.5" aria-hidden="true" />
                      Mover
                    </Button>
                  ) : null}

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleReorder('up')}
                    disabled={!canMoveUp || isMutating}
                    aria-label="Mover para cima entre irmãos"
                  >
                    <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    Subir
                  </Button>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleReorder('down')}
                    disabled={!canMoveDown || isMutating}
                    aria-label="Mover para baixo entre irmãos"
                  >
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    Descer
                  </Button>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleToggleActiveSelected}
                    disabled={isMutating}
                  >
                    {(selectedSubject ? selectedSubject.isActive : selectedTopic?.isActive) ? (
                      <>
                        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                        Desativar
                      </>
                    ) : (
                      <>
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        Reativar
                      </>
                    )}
                  </Button>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setDeleteError(null);
                      setDeleteModalOpen(true);
                    }}
                    className="border-rose-200 text-[var(--status-incorrect-fg)] hover:bg-[var(--status-incorrect-bg)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Excluir
                  </Button>
                </div>

                <p className="font-mono-code text-[11px] text-[var(--text-muted)]">
                  ID estável: {selectedSubject ? selectedSubject.id : selectedTopic?.id}
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Modais */}
      <NodeFormModal
        open={formModal.open}
        mode={formModal.mode}
        parentPathLabel={formModal.parentPathLabel}
        initialName={formModal.initialName}
        initialDescription={formModal.initialDescription}
        isSubmitting={isMutating}
        error={formError}
        duplicateSuggestion={duplicateSuggestion}
        onSelectExisting={(suggestion) => {
          setFormModal((prev) => ({ ...prev, open: false }));
          if (suggestion.kind === 'SUBJECT') {
            setSelected({ kind: 'SUBJECT', id: suggestion.id });
          } else {
            const match = findTopicInTree(tree, suggestion.id);
            if (match) expandPathForTopic(match.node);
            setSelected({ kind: 'TOPIC', id: suggestion.id, subjectId: suggestion.subjectId });
          }
        }}
        onClose={() => setFormModal((prev) => ({ ...prev, open: false }))}
        onSubmit={handleFormSubmit}
      />

      <MoveNodeModal
        open={moveModalOpen}
        node={selectedTopic}
        tree={tree}
        isSubmitting={isMutating}
        error={moveError}
        onClose={() => setMoveModalOpen(false)}
        onConfirmMove={handleConfirmMove}
      />

      <DeleteProtectedModal
        open={deleteModalOpen}
        label={selectedSubject ? selectedSubject.name : (selectedTopic?.name ?? '')}
        childrenCount={
          selectedSubject ? selectedSubject.topicCount : (selectedTopic?.childrenCount ?? 0)
        }
        questionCount={
          selectedSubject
            ? selectedSubject.totalQuestionCount
            : (selectedTopic?.directQuestionCount ?? 0)
        }
        isActive={selectedSubject ? selectedSubject.isActive : (selectedTopic?.isActive ?? true)}
        isSubmitting={isMutating}
        error={deleteError}
        onClose={() => setDeleteModalOpen(false)}
        onDeactivateInstead={handleToggleActiveSelected}
        onConfirmDelete={handleConfirmDelete}
      />
    </div>
  );
}
