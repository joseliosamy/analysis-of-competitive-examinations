'use client';

import * as React from 'react';
import Link from 'next/link';
import { BookOpen, ChevronRight, Pencil, Plus, Search, Undo2, X } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { FolderFormDialog } from './folder-form-dialog';
import { StudyNotebookCard } from './study-notebook-card';
import type { FolderItemClientDto, NotebookItemClientDto } from './types';
import { usePersistedViewMode, ViewModeToggle } from './view-mode-toggle';

const VIEW_MODE_STORAGE_KEY = 'concurso_analytics_folders_view_mode';

type SortOption = 'recent' | 'name' | 'progress_asc';

interface PastaDetailWorkspaceProps {
  initialFolder: {
    id: string;
    name: string;
    icon: string | null;
  };
  allFolders: FolderItemClientDto[];
  initialNotebooks: NotebookItemClientDto[];
  createdSeriesCount?: number;
}

export function PastaDetailWorkspace({
  initialFolder,
  allFolders,
  initialNotebooks,
  createdSeriesCount = 0,
}: PastaDetailWorkspaceProps) {
  const [folder, setFolder] = React.useState(initialFolder);
  const [notebooks, setNotebooks] = React.useState<NotebookItemClientDto[]>(initialNotebooks);
  const [viewMode, handleViewModeChange] = usePersistedViewMode(VIEW_MODE_STORAGE_KEY);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [sortBy, setSortBy] = React.useState<SortOption>('recent');

  const [renameFolderOpen, setRenameFolderOpen] = React.useState(false);
  const [renameNbTarget, setRenameNbTarget] = React.useState<NotebookItemClientDto | null>(null);
  const [renameNbValue, setRenameNbValue] = React.useState('');
  const [moveTarget, setMoveTarget] = React.useState<NotebookItemClientDto | null>(null);
  const [moveDestId, setMoveDestId] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [undoToast, setUndoToast] = React.useState<{
    notebook: NotebookItemClientDto;
  } | null>(null);
  const [seriesBannerVisible, setSeriesBannerVisible] = React.useState(createdSeriesCount > 0);

  const visibleNotebooks = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? notebooks.filter((n) => n.name.toLowerCase().includes(q))
      : [...notebooks];

    filtered.sort((a, b) => {
      if (sortBy === 'name') {
        return a.name.localeCompare(b.name, 'pt-BR');
      }
      if (sortBy === 'progress_asc') {
        const pctA = a.totalQuestions > 0 ? a.solvedCount / a.totalQuestions : 0;
        const pctB = b.totalQuestions > 0 ? b.solvedCount / b.totalQuestions : 0;
        return pctA - pctB;
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    return filtered;
  }, [notebooks, searchQuery, sortBy]);

  async function handleRenameFolder(values: { name: string; icon: string }) {
    const prev = folder;
    setFolder({ ...folder, name: values.name, icon: values.icon });
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/study-folders/${folder.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      if (!res.ok) {
        setFolder(prev);
        setErrorMsg('Não foi possível renomear a pasta.');
        return;
      }
      setRenameFolderOpen(false);
    } catch {
      setFolder(prev);
      setErrorMsg('Erro de comunicação ao renomear pasta.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRenameNotebook(e: React.FormEvent) {
    e.preventDefault();
    if (!renameNbTarget) return;
    const trimmed = renameNbValue.trim();
    if (!trimmed) return;
    const targetId = renameNbTarget.id;
    const prev = notebooks;
    setNotebooks((list) => list.map((n) => (n.id === targetId ? { ...n, name: trimmed } : n)));
    setSubmitting(true);
    try {
      const res = await fetch(`/api/study-notebooks/${targetId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      if (!res.ok) {
        setNotebooks(prev);
        setErrorMsg('Não foi possível renomear o caderno.');
        return;
      }
      setRenameNbTarget(null);
    } catch {
      setNotebooks(prev);
      setErrorMsg('Erro de comunicação ao renomear o caderno.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleMoveNotebook(e: React.FormEvent) {
    e.preventDefault();
    if (!moveTarget || !moveDestId) return;
    const target = moveTarget;
    if (moveDestId === folder.id) {
      setMoveTarget(null);
      return;
    }
    const prev = notebooks;
    setNotebooks((list) => list.filter((n) => n.id !== target.id));
    setSubmitting(true);
    try {
      const res = await fetch(`/api/study-notebooks/${target.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderId: moveDestId }),
      });
      if (!res.ok) {
        setNotebooks(prev);
        setErrorMsg('Não foi possível mover o caderno.');
        return;
      }
      setMoveTarget(null);
    } catch {
      setNotebooks(prev);
      setErrorMsg('Erro de comunicação ao mover o caderno.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteNotebook(notebook: NotebookItemClientDto) {
    const prev = notebooks;
    setNotebooks((list) => list.filter((n) => n.id !== notebook.id));
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/study-notebooks/${notebook.id}`, { method: 'DELETE' });
      if (!res.ok) {
        setNotebooks(prev);
        setErrorMsg('Não foi possível excluir o caderno.');
        return;
      }
      setUndoToast({ notebook });
    } catch {
      setNotebooks(prev);
      setErrorMsg('Erro de comunicação ao excluir o caderno.');
    }
  }

  async function handleUndoDelete() {
    if (!undoToast) return;
    const target = undoToast.notebook;
    setUndoToast(null);
    try {
      const res = await fetch(`/api/study-notebooks/${target.id}/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetFolderId: folder.id }),
      });
      if (!res.ok) {
        setErrorMsg('Não foi possível desfazer a exclusão.');
        return;
      }
      setNotebooks((list) => [target, ...list]);
    } catch {
      setErrorMsg('Erro ao restaurar o caderno.');
    }
  }

  const newNotebookHref = `/questoes/novo-caderno?folderId=${folder.id}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 space-y-1">
          <nav
            aria-label="Navegação estrutural"
            className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-secondary)]"
          >
            <Link href="/questoes" className="hover:text-[var(--text-primary)]">
              Questões
            </Link>
            <ChevronRight className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
            <Link href="/questoes" className="hover:text-[var(--text-primary)]">
              Minhas pastas
            </Link>
            <ChevronRight className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
            <span className="truncate font-medium text-[var(--text-primary)]">{folder.name}</span>
          </nav>
          <h1 className="truncate text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            {folder.name}
          </h1>
          <p className="text-sm text-[var(--text-secondary)] tabular-nums">
            {notebooks.length === 1 ? '1 caderno' : `${notebooks.length} cadernos`} nesta pasta
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={() => setRenameFolderOpen(true)}>
            <Pencil className="h-4 w-4" aria-hidden="true" />
            Renomear pasta
          </Button>
          <Link href={newNotebookHref} prefetch={true}>
            <Button type="button">
              <Plus className="h-4 w-4" aria-hidden="true" />
              Novo Caderno
            </Button>
          </Link>
        </div>
      </div>

      {seriesBannerVisible && createdSeriesCount > 0 ? (
        <Alert variant="success" role="status">
          <div className="flex items-center justify-between gap-2">
            <span>
              <strong>{createdSeriesCount}</strong> cadernos criados em série nesta pasta.
            </span>
            <button
              type="button"
              onClick={() => setSeriesBannerVisible(false)}
              aria-label="Fechar aviso"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </Alert>
      ) : null}

      {errorMsg ? (
        <Alert variant="error" role="alert">
          <div className="flex items-center justify-between gap-2">
            <span>{errorMsg}</span>
            <button type="button" onClick={() => setErrorMsg(null)} aria-label="Fechar aviso">
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </Alert>
      ) : null}

      {undoToast ? (
        <Alert variant="info" role="status">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Caderno <strong>{undoToast.notebook.name}</strong> movido para a lixeira.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleUndoDelete()}
                className="inline-flex items-center gap-1 rounded border border-current/25 px-2.5 py-1 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10"
              >
                <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                Desfazer
              </button>
              <button
                type="button"
                onClick={() => setUndoToast(null)}
                aria-label="Fechar aviso"
                className="opacity-70 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </Alert>
      ) : null}

      {notebooks.length > 0 ? (
        <div className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar caderno nesta pasta..."
              aria-label="Buscar caderno nesta pasta"
              className="pl-9"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Ordenar cadernos"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="h-9 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)]"
            >
              <option value="recent">Mais recentes</option>
              <option value="name">Nome A–Z</option>
              <option value="progress_asc">Menor progresso</option>
            </select>
            <ViewModeToggle value={viewMode} onChange={handleViewModeChange} />
          </div>
        </div>
      ) : null}

      {notebooks.length === 0 ? (
        <div className="rounded-[var(--radius-lg)] border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-8 text-center">
          <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]">
            <BookOpen className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-[var(--text-primary)]">
            Esta pasta ainda não possui cadernos
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-[var(--text-secondary)]">
            Monte um caderno filtrado por matéria, banca, ano ou área para começar a resolver.
          </p>
          <div className="mt-5">
            <Link href={newNotebookHref} prefetch={true}>
              <Button type="button">
                <Plus className="h-4 w-4" aria-hidden="true" />
                Criar primeiro caderno nesta pasta
              </Button>
            </Link>
          </div>
        </div>
      ) : visibleNotebooks.length === 0 ? (
        <p className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-6 text-center text-sm text-[var(--text-secondary)]">
          Nenhum caderno corresponde a “{searchQuery}”.
        </p>
      ) : (
        <div
          className={
            viewMode === 'grid'
              ? 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3'
              : 'space-y-2.5'
          }
        >
          {visibleNotebooks.map((nb) => (
            <StudyNotebookCard
              key={nb.id}
              notebook={nb}
              viewMode={viewMode}
              onRename={(item) => {
                setRenameNbTarget(item);
                setRenameNbValue(item.name);
              }}
              onMove={(item) => {
                setMoveTarget(item);
                setMoveDestId(
                  allFolders.find((f) => f.id !== folder.id)?.id ?? folder.id,
                );
              }}
              onDelete={(item) => void handleDeleteNotebook(item)}
            />
          ))}
        </div>
      )}

      <FolderFormDialog
        open={renameFolderOpen}
        mode="rename"
        initialName={folder.name}
        initialIcon={folder.icon ?? 'blue'}
        submitting={submitting}
        onClose={() => setRenameFolderOpen(false)}
        onSubmit={(values) => void handleRenameFolder(values)}
      />

      <Dialog
        open={Boolean(renameNbTarget)}
        onClose={() => setRenameNbTarget(null)}
        title="Renomear caderno"
      >
        <form onSubmit={handleRenameNotebook} className="space-y-4">
          <Input
            value={renameNbValue}
            onChange={(e) => setRenameNbValue(e.target.value)}
            maxLength={160}
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setRenameNbTarget(null)}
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
        open={Boolean(moveTarget)}
        onClose={() => setMoveTarget(null)}
        title="Mover caderno para outra pasta"
      >
        <form onSubmit={handleMoveNotebook} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="pasta-move-select"
              className="block text-xs font-medium text-[var(--text-primary)]"
            >
              Pasta de destino
            </label>
            <select
              id="pasta-move-select"
              value={moveDestId}
              onChange={(e) => setMoveDestId(e.target.value)}
              className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)]"
            >
              {allFolders.map((f) => (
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
              onClick={() => setMoveTarget(null)}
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
    </div>
  );
}
