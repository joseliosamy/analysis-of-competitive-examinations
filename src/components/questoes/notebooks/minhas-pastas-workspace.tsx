'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  BookOpen,
  ChevronRight,
  FolderPlus,
  Library,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { FolderFormDialog } from './folder-form-dialog';
import { StudyFolderCard } from './study-folder-card';
import { StudyNotebookCard } from './study-notebook-card';
import {
  type FolderItemClientDto,
  type FolderPerformanceClientDto,
  type NotebookItemClientDto,
} from './types';
import { usePersistedViewMode, ViewModeToggle } from './view-mode-toggle';

const VIEW_MODE_STORAGE_KEY = 'concurso_analytics_folders_view_mode';

const QUICK_FOLDER_SUGGESTIONS = [
  { name: 'Direito Administrativo', icon: 'blue' },
  { name: 'Português', icon: 'emerald' },
  { name: 'Direito Previdenciário', icon: 'amber' },
] as const;

interface MinhasPastasWorkspaceProps {
  initialFolders: FolderItemClientDto[];
  initialNotebooks: NotebookItemClientDto[];
  initialTrashCount: number;
}

export function MinhasPastasWorkspace({
  initialFolders,
  initialNotebooks,
  initialTrashCount,
}: MinhasPastasWorkspaceProps) {
  const [folders, setFolders] = React.useState<FolderItemClientDto[]>(initialFolders);
  const [notebooks, setNotebooks] = React.useState<NotebookItemClientDto[]>(initialNotebooks);
  const [trashCount, setTrashCount] = React.useState(initialTrashCount);
  const [viewMode, handleViewModeChange] = usePersistedViewMode(VIEW_MODE_STORAGE_KEY);

  const [searchInput, setSearchInput] = React.useState('');
  const [appliedQuery, setAppliedQuery] = React.useState('');

  // Desempenho sob demanda (nunca buscado no carregamento inicial!)
  const [perfByFolder, setPerfByFolder] = React.useState<
    Record<string, FolderPerformanceClientDto>
  >({});
  const [loadingPerfIds, setLoadingPerfIds] = React.useState<Set<string>>(() => new Set());

  // Modais e feedback
  const [createOpen, setCreateOpen] = React.useState(false);
  const [renameTarget, setRenameTarget] = React.useState<FolderItemClientDto | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<FolderItemClientDto | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [bannerError, setBannerError] = React.useState<string | null>(null);
  const [bannerInfo, setBannerInfo] = React.useState<string | null>(null);
  const [notebookMoveTarget, setNotebookMoveTarget] = React.useState<NotebookItemClientDto | null>(
    null,
  );
  const [moveDestFolderId, setMoveDestFolderId] = React.useState('');
  const [notebookRenameTarget, setNotebookRenameTarget] =
    React.useState<NotebookItemClientDto | null>(null);
  const [notebookRenameValue, setNotebookRenameValue] = React.useState('');
  const [notebookDeleteTarget, setNotebookDeleteTarget] =
    React.useState<NotebookItemClientDto | null>(null);

  const folderNameById = React.useMemo(
    () => new Map(folders.map((f) => [f.id, f.name])),
    [folders],
  );

  const normalizedQuery = appliedQuery.trim().toLowerCase();
  const visibleFolders = React.useMemo(() => {
    if (!normalizedQuery) return folders;
    return folders.filter((f) => f.name.toLowerCase().includes(normalizedQuery));
  }, [folders, normalizedQuery]);

  const matchingNotebooks = React.useMemo(() => {
    if (!normalizedQuery) return [];
    return notebooks.filter((nb) => nb.name.toLowerCase().includes(normalizedQuery));
  }, [notebooks, normalizedQuery]);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAppliedQuery(searchInput);
  }

  function handleClearSearch() {
    setSearchInput('');
    setAppliedQuery('');
  }

  const handleLoadPerformance = React.useCallback(async (folderId: string) => {
    setLoadingPerfIds((prev) => {
      const next = new Set(prev);
      next.add(folderId);
      return next;
    });
    setBannerError(null);
    try {
      const res = await fetch(`/api/study-folders/${folderId}/performance`, {
        cache: 'no-store',
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: FolderPerformanceClientDto;
        error?: { message: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setBannerError(json.error?.message ?? 'Não foi possível carregar o desempenho da pasta.');
        return;
      }
      setPerfByFolder((prev) => ({ ...prev, [folderId]: json.data! }));
    } catch {
      setBannerError('Erro de conexão ao carregar o desempenho.');
    } finally {
      setLoadingPerfIds((prev) => {
        const next = new Set(prev);
        next.delete(folderId);
        return next;
      });
    }
  }, []);

  async function handleCreateFolder(values: { name: string; icon: string }) {
    setSubmitting(true);
    setFormError(null);
    setBannerError(null);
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
        setFormError(json.error?.message ?? 'Não foi possível criar a pasta.');
        return;
      }
      setFolders((prev) =>
        [...prev, json.data!.folder].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
      );
      setCreateOpen(false);
      setBannerInfo(`Pasta "${json.data.folder.name}" criada com sucesso.`);
    } catch {
      setFormError('Erro de comunicação ao criar pasta.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleQuickCreateFolder(suggestion: { name: string; icon: string }) {
    setBannerError(null);
    try {
      const res = await fetch('/api/study-folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(suggestion),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { folder: FolderItemClientDto };
        error?: { message: string };
      };
      if (!res.ok || !json.ok || !json.data?.folder) {
        setBannerError(json.error?.message ?? 'Não foi possível criar a pasta.');
        return;
      }
      setFolders((prev) =>
        [...prev, json.data!.folder].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
      );
      setBannerInfo(`Pasta "${json.data.folder.name}" criada.`);
    } catch {
      setBannerError('Erro de comunicação ao criar pasta.');
    }
  }

  async function handleRenameFolder(values: { name: string; icon: string }) {
    if (!renameTarget) return;
    const prevFolders = folders;
    const targetId = renameTarget.id;

    // Optimistic UI
    setFolders((prev) =>
      prev
        .map((f) => (f.id === targetId ? { ...f, name: values.name, icon: values.icon } : f))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    );
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await fetch(`/api/study-folders/${targetId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      const json = (await res.json()) as { ok: boolean; error?: { message: string } };
      if (!res.ok || !json.ok) {
        setFolders(prevFolders);
        setFormError(json.error?.message ?? 'Não foi possível renomear a pasta.');
        return;
      }
      setRenameTarget(null);
    } catch {
      setFolders(prevFolders);
      setFormError('Erro de comunicação ao renomear a pasta.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDeleteFolder() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    const prevFolders = folders;
    const prevNotebooks = notebooks;

    // Optimistic UI
    setFolders((prev) => prev.filter((f) => f.id !== target.id));
    setNotebooks((prev) => prev.filter((nb) => nb.folderId !== target.id));
    setSubmitting(true);
    setBannerError(null);
    try {
      const res = await fetch(`/api/study-folders/${target.id}`, { method: 'DELETE' });
      const json = (await res.json()) as { ok: boolean; error?: { message: string } };
      if (!res.ok || !json.ok) {
        setFolders(prevFolders);
        setNotebooks(prevNotebooks);
        setBannerError(json.error?.message ?? 'Não foi possível excluir a pasta.');
        return;
      }
      setTrashCount((prev) => prev + 1 + target.notebooksCount);
      setDeleteTarget(null);
      setBannerInfo(`Pasta "${target.name}" movida para a lixeira.`);
    } catch {
      setFolders(prevFolders);
      setNotebooks(prevNotebooks);
      setBannerError('Erro de comunicação ao excluir a pasta.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRenameNotebookSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!notebookRenameTarget) return;
    const trimmed = notebookRenameValue.trim();
    if (!trimmed) return;
    const targetId = notebookRenameTarget.id;
    const prevNotebooks = notebooks;
    setNotebooks((prev) => prev.map((n) => (n.id === targetId ? { ...n, name: trimmed } : n)));
    setSubmitting(true);
    try {
      const res = await fetch(`/api/study-notebooks/${targetId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      if (!res.ok) {
        setNotebooks(prevNotebooks);
        setBannerError('Não foi possível renomear o caderno.');
        return;
      }
      setNotebookRenameTarget(null);
    } catch {
      setNotebooks(prevNotebooks);
      setBannerError('Erro de comunicação ao renomear o caderno.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleMoveNotebookSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!notebookMoveTarget || !moveDestFolderId) return;
    const target = notebookMoveTarget;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/study-notebooks/${target.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderId: moveDestFolderId }),
      });
      if (!res.ok) {
        setBannerError('Não foi possível mover o caderno.');
        return;
      }
      setNotebooks((prev) =>
        prev.map((n) => (n.id === target.id ? { ...n, folderId: moveDestFolderId } : n)),
      );
      setFolders((prev) =>
        prev.map((f) => {
          if (f.id === target.folderId) {
            return {
              ...f,
              notebooksCount: Math.max(0, f.notebooksCount - 1),
              totalQuestions: Math.max(0, f.totalQuestions - target.totalQuestions),
            };
          }
          if (f.id === moveDestFolderId) {
            return {
              ...f,
              notebooksCount: f.notebooksCount + 1,
              totalQuestions: f.totalQuestions + target.totalQuestions,
            };
          }
          return f;
        }),
      );
      setNotebookMoveTarget(null);
      setBannerInfo('Caderno movido com sucesso.');
    } catch {
      setBannerError('Erro de comunicação ao mover o caderno.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDeleteNotebook() {
    if (!notebookDeleteTarget) return;
    const target = notebookDeleteTarget;
    const prevNotebooks = notebooks;
    setNotebooks((prev) => prev.filter((n) => n.id !== target.id));
    setSubmitting(true);
    try {
      const res = await fetch(`/api/study-notebooks/${target.id}`, { method: 'DELETE' });
      if (!res.ok) {
        setNotebooks(prevNotebooks);
        setBannerError('Não foi possível excluir o caderno.');
        return;
      }
      setFolders((prev) =>
        prev.map((f) =>
          f.id === target.folderId
            ? {
                ...f,
                notebooksCount: Math.max(0, f.notebooksCount - 1),
                totalQuestions: Math.max(0, f.totalQuestions - target.totalQuestions),
              }
            : f,
        ),
      );
      setTrashCount((prev) => prev + 1);
      setNotebookDeleteTarget(null);
      setBannerInfo(`Caderno "${target.name}" movido para a lixeira.`);
    } catch {
      setNotebooks(prevNotebooks);
      setBannerError('Erro de comunicação ao excluir o caderno.');
    } finally {
      setSubmitting(false);
    }
  }

  const hasFolders = folders.length > 0;

  return (
    <div className="space-y-6">
      {/* Cabecalho e breadcrumb */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <nav
            aria-label="Navegação estrutural"
            className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]"
          >
            <Link href="/questoes" className="hover:text-[var(--text-primary)]">
              Questões
            </Link>
            <ChevronRight className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
            <span className="font-medium text-[var(--text-primary)]">Minhas pastas</span>
          </nav>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Minhas pastas
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Organize seus cadernos de estudo por matéria, banca ou concurso.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setFormError(null);
              setCreateOpen(true);
            }}
          >
            <FolderPlus className="h-4 w-4" aria-hidden="true" />
            Nova Pasta
          </Button>
          <Link href="/questoes/novo-caderno" prefetch={true}>
            <Button type="button">
              <Plus className="h-4 w-4" aria-hidden="true" />
              Novo Caderno
            </Button>
          </Link>
        </div>
      </div>

      {bannerError ? (
        <Alert variant="error" role="alert">
          <div className="flex items-center justify-between gap-2">
            <span>{bannerError}</span>
            <button
              type="button"
              onClick={() => setBannerError(null)}
              aria-label="Fechar aviso"
              className="opacity-75 hover:opacity-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </Alert>
      ) : null}

      {bannerInfo ? (
        <Alert variant="success" role="status">
          <div className="flex items-center justify-between gap-2">
            <span>{bannerInfo}</span>
            <button
              type="button"
              onClick={() => setBannerInfo(null)}
              aria-label="Fechar mensagem"
              className="opacity-75 hover:opacity-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </Alert>
      ) : null}

      {/* Barra de busca e exibicao */}
      {hasFolders ? (
        <div className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <form onSubmit={handleSearchSubmit} className="flex flex-1 items-center gap-2">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <Input
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  if (!e.target.value.trim() && appliedQuery) {
                    setAppliedQuery('');
                  }
                }}
                placeholder="Pesquisar pasta ou caderno..."
                aria-label="Pesquisar pasta ou caderno"
                className="pl-9"
              />
            </div>
            <Button type="submit" variant="secondary" size="md">
              Buscar
            </Button>
            {appliedQuery ? (
              <Button type="button" variant="ghost" size="sm" onClick={handleClearSearch}>
                Limpar
              </Button>
            ) : null}
          </form>

          <div className="flex items-center justify-between gap-2 sm:justify-end">
            <span className="text-xs font-medium text-[var(--text-secondary)]">Exibir por</span>
            <ViewModeToggle value={viewMode} onChange={handleViewModeChange} />
          </div>
        </div>
      ) : null}

      {/* Conteudo principal */}
      {!hasFolders ? (
        <div className="rounded-[var(--radius-lg)] border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-8 text-center">
          <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]">
            <FolderPlus className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-[var(--text-primary)]">
            Crie sua primeira pasta de estudo
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-[var(--text-secondary)]">
            Agrupe seus cadernos por disciplina ou edital. Comece com um clique usando uma sugestão
            abaixo ou monte seu primeiro caderno agora.
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {QUICK_FOLDER_SUGGESTIONS.map((s) => (
              <Button
                key={s.name}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleQuickCreateFolder(s)}
              >
                <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                {s.name}
              </Button>
            ))}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Button type="button" onClick={() => setCreateOpen(true)}>
              <FolderPlus className="h-4 w-4" aria-hidden="true" />
              Criar pasta personalizada
            </Button>
            <Link href="/questoes/novo-caderno" prefetch={true}>
              <Button type="button" variant="secondary">
                <Plus className="h-4 w-4" aria-hidden="true" />
                Ir direto para Novo Caderno
              </Button>
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Resultados de pastas */}
          <section className="space-y-3">
            {normalizedQuery ? (
              <h2 className="text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
                Pastas encontradas ({visibleFolders.length})
              </h2>
            ) : null}

            {visibleFolders.length === 0 ? (
              <p className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-6 text-center text-sm text-[var(--text-secondary)]">
                Nenhuma pasta corresponde à busca “{appliedQuery}”.
              </p>
            ) : (
              <div
                className={
                  viewMode === 'grid'
                    ? 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3'
                    : 'space-y-2.5'
                }
              >
                {visibleFolders.map((folder) => (
                  <StudyFolderCard
                    key={folder.id}
                    folder={folder}
                    viewMode={viewMode}
                    performance={perfByFolder[folder.id] ?? null}
                    loadingPerformance={loadingPerfIds.has(folder.id)}
                    onLoadPerformance={(id) => void handleLoadPerformance(id)}
                    onRename={(f) => {
                      setFormError(null);
                      setRenameTarget(f);
                    }}
                    onDelete={(f) => setDeleteTarget(f)}
                  />
                ))}
              </div>
            )}
          </section>

          {/* Resultados de cadernos quando houver termo buscado */}
          {normalizedQuery ? (
            <section className="space-y-3">
              <h2 className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                Cadernos encontrados ({matchingNotebooks.length})
              </h2>
              {matchingNotebooks.length === 0 ? (
                <p className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-6 text-center text-sm text-[var(--text-secondary)]">
                  Nenhum caderno encontrado com “{appliedQuery}”.
                </p>
              ) : (
                <div
                  className={
                    viewMode === 'grid'
                      ? 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3'
                      : 'space-y-2.5'
                  }
                >
                  {matchingNotebooks.map((nb) => (
                    <StudyNotebookCard
                      key={nb.id}
                      notebook={nb}
                      viewMode={viewMode}
                      folderNameBadge={folderNameById.get(nb.folderId) ?? null}
                      onRename={(item) => {
                        setNotebookRenameTarget(item);
                        setNotebookRenameValue(item.name);
                      }}
                      onMove={(item) => {
                        setNotebookMoveTarget(item);
                        setMoveDestFolderId(
                          folders.find((f) => f.id !== item.folderId)?.id ?? item.folderId,
                        );
                      }}
                      onDelete={(item) => setNotebookDeleteTarget(item)}
                    />
                  ))}
                </div>
              )}
            </section>
          ) : null}
        </div>
      )}

      {/* Rodape discreto: lixeira + acesso preservado ao banco direto */}
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4 text-xs text-[var(--text-secondary)]">
        <Link
          href="/questoes/excluidos"
          prefetch={true}
          className="inline-flex items-center gap-1.5 font-medium hover:text-[var(--text-primary)]"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          Cadernos excluídos
          {trashCount > 0 ? (
            <span className="rounded-full bg-[var(--bg-surface-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-primary)] tabular-nums">
              {trashCount}
            </span>
          ) : null}
        </Link>

        <Link
          href="/questoes/banco"
          prefetch={true}
          className="inline-flex items-center gap-1.5 font-medium hover:text-[var(--brand-primary)]"
        >
          <Library className="h-3.5 w-3.5" aria-hidden="true" />
          Explorar todas as questões
        </Link>
      </footer>

      {/* Modais */}
      <FolderFormDialog
        open={createOpen}
        mode="create"
        submitting={submitting}
        error={formError}
        onClose={() => setCreateOpen(false)}
        onSubmit={(values) => void handleCreateFolder(values)}
      />

      <FolderFormDialog
        open={Boolean(renameTarget)}
        mode="rename"
        initialName={renameTarget?.name ?? ''}
        initialIcon={renameTarget?.icon ?? 'blue'}
        submitting={submitting}
        error={formError}
        onClose={() => setRenameTarget(null)}
        onSubmit={(values) => void handleRenameFolder(values)}
      />

      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Mover pasta para a lixeira?"
        description={
          deleteTarget
            ? `A pasta "${deleteTarget.name}" e seus ${deleteTarget.notebooksCount} caderno(s) serão movidos para "Cadernos excluídos". Você poderá restaurá-los depois.`
            : undefined
        }
      >
        <div className="flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setDeleteTarget(null)}
            disabled={submitting}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            variant="danger"
            loading={submitting}
            loadingText="Excluindo..."
            onClick={() => void handleConfirmDeleteFolder()}
          >
            Mover para lixeira
          </Button>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(notebookRenameTarget)}
        onClose={() => setNotebookRenameTarget(null)}
        title="Renomear caderno"
      >
        <form onSubmit={handleRenameNotebookSubmit} className="space-y-4">
          <Input
            value={notebookRenameValue}
            onChange={(e) => setNotebookRenameValue(e.target.value)}
            maxLength={160}
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setNotebookRenameTarget(null)}
              disabled={submitting}
            >
              Cancelar
            </Button>
            <Button type="submit" loading={submitting} loadingText="Salvando...">
              Salvar
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(notebookMoveTarget)}
        onClose={() => setNotebookMoveTarget(null)}
        title="Mover caderno para outra pasta"
      >
        <form onSubmit={handleMoveNotebookSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="move-folder-select"
              className="block text-xs font-medium text-[var(--text-primary)]"
            >
              Pasta de destino
            </label>
            <select
              id="move-folder-select"
              value={moveDestFolderId}
              onChange={(e) => setMoveDestFolderId(e.target.value)}
              className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)]"
            >
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setNotebookMoveTarget(null)}
              disabled={submitting}
            >
              Cancelar
            </Button>
            <Button type="submit" loading={submitting} loadingText="Movendo...">
              Mover caderno
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(notebookDeleteTarget)}
        onClose={() => setNotebookDeleteTarget(null)}
        title="Mover caderno para a lixeira?"
        description={
          notebookDeleteTarget
            ? `O caderno "${notebookDeleteTarget.name}" será movido para "Cadernos excluídos".`
            : undefined
        }
      >
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setNotebookDeleteTarget(null)}
            disabled={submitting}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            variant="danger"
            loading={submitting}
            loadingText="Excluindo..."
            onClick={() => void handleConfirmDeleteNotebook()}
          >
            Mover para lixeira
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
