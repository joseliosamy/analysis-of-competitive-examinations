'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  BookOpen,
  ChevronRight,
  Folder,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import {
  formatShortDatePtBr,
  type FolderItemClientDto,
  type TrashNotebookClientDto,
} from './types';

interface LixeiraWorkspaceProps {
  initialFolders: FolderItemClientDto[];
  initialNotebooks: TrashNotebookClientDto[];
}

export function LixeiraWorkspace({
  initialFolders,
  initialNotebooks,
}: LixeiraWorkspaceProps) {
  const [tab, setTab] = React.useState<'notebooks' | 'folders'>('notebooks');
  const [folders, setFolders] = React.useState<FolderItemClientDto[]>(initialFolders);
  const [notebooks, setNotebooks] = React.useState<TrashNotebookClientDto[]>(initialNotebooks);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [confirmPermanent, setConfirmPermanent] = React.useState<{
    kind: 'folder' | 'notebook';
    id: string;
    name: string;
  } | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [infoMsg, setInfoMsg] = React.useState<string | null>(null);

  async function handleRestoreNotebook(nb: TrashNotebookClientDto) {
    setBusyId(nb.id);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/study-notebooks/${nb.id}/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        setErrorMsg('Não foi possível restaurar o caderno.');
        return;
      }
      setNotebooks((prev) => prev.filter((item) => item.id !== nb.id));
      // Se a pasta pai tambem estava na lixeira, remove da lista local de excluidas
      setFolders((prev) => prev.filter((f) => f.id !== nb.folderId));
      setInfoMsg(`Caderno "${nb.name}" restaurado com sucesso.`);
    } catch {
      setErrorMsg('Erro de comunicação ao restaurar o caderno.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRestoreFolder(f: FolderItemClientDto) {
    setBusyId(f.id);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/study-folders/${f.id}/restore`, {
        method: 'POST',
      });
      if (!res.ok) {
        setErrorMsg('Não foi possível restaurar a pasta.');
        return;
      }
      setFolders((prev) => prev.filter((item) => item.id !== f.id));
      setNotebooks((prev) => prev.filter((nb) => nb.folderId !== f.id));
      setInfoMsg(`Pasta "${f.name}" e seus cadernos foram restaurados.`);
    } catch {
      setErrorMsg('Erro de comunicação ao restaurar a pasta.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmPermanentDelete() {
    if (!confirmPermanent) return;
    const target = confirmPermanent;
    setBusyId(target.id);
    setErrorMsg(null);
    try {
      const url =
        target.kind === 'folder'
          ? `/api/study-folders/${target.id}?permanent=true`
          : `/api/study-notebooks/${target.id}?permanent=true`;
      const res = await fetch(url, { method: 'DELETE' });
      if (!res.ok) {
        setErrorMsg('Não foi possível excluir definitivamente.');
        return;
      }
      if (target.kind === 'folder') {
        setFolders((prev) => prev.filter((f) => f.id !== target.id));
        setNotebooks((prev) => prev.filter((nb) => nb.folderId !== target.id));
      } else {
        setNotebooks((prev) => prev.filter((nb) => nb.id !== target.id));
      }
      setConfirmPermanent(null);
      setInfoMsg(`"${target.name}" excluído definitivamente.`);
    } catch {
      setErrorMsg('Erro de comunicação ao excluir definitivamente.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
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
            <Link href="/questoes" className="hover:text-[var(--text-primary)]">
              Minhas pastas
            </Link>
            <ChevronRight className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
            <span className="font-medium text-[var(--text-primary)]">Cadernos excluídos</span>
          </nav>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Cadernos excluídos
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Restaure itens removidos ou exclua definitivamente quando não precisar mais.
          </p>
        </div>

        <Link href="/questoes" prefetch={true}>
          <Button type="button" variant="outline">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Voltar para Minhas pastas
          </Button>
        </Link>
      </div>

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

      {infoMsg ? (
        <Alert variant="success" role="status">
          <div className="flex items-center justify-between gap-2">
            <span>{infoMsg}</span>
            <button type="button" onClick={() => setInfoMsg(null)} aria-label="Fechar mensagem">
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </Alert>
      ) : null}

      <div className="flex flex-wrap gap-2 border-b border-[var(--border-subtle)] pb-3">
        <button
          type="button"
          onClick={() => setTab('notebooks')}
          className={`inline-flex items-center gap-2 rounded-[var(--radius-sm)] px-3 py-1.5 text-xs font-semibold transition-colors ${
            tab === 'notebooks'
              ? 'bg-[var(--brand-primary)] text-white'
              : 'bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
          Cadernos excluídos ({notebooks.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('folders')}
          className={`inline-flex items-center gap-2 rounded-[var(--radius-sm)] px-3 py-1.5 text-xs font-semibold transition-colors ${
            tab === 'folders'
              ? 'bg-[var(--brand-primary)] text-white'
              : 'bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Folder className="h-3.5 w-3.5" aria-hidden="true" />
          Pastas excluídas ({folders.length})
        </button>
      </div>

      {tab === 'notebooks' ? (
        notebooks.length === 0 ? (
          <div className="rounded-[var(--radius-lg)] border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
            Nenhum caderno na lixeira.
          </div>
        ) : (
          <div className="space-y-2.5">
            {notebooks.map((nb) => (
              <div
                key={nb.id}
                className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                    {nb.name}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                    Pasta: <strong>{nb.folderName}</strong> · {nb.totalQuestions} questões · Excluído
                    em {formatShortDatePtBr(nb.deletedAt)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    loading={busyId === nb.id}
                    loadingText="Restaurando..."
                    onClick={() => void handleRestoreNotebook(nb)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Restaurar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="danger"
                    disabled={busyId === nb.id}
                    onClick={() =>
                      setConfirmPermanent({ kind: 'notebook', id: nb.id, name: nb.name })
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Excluir definitivamente
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : folders.length === 0 ? (
        <div className="rounded-[var(--radius-lg)] border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
          Nenhuma pasta na lixeira.
        </div>
      ) : (
        <div className="space-y-2.5">
          {folders.map((f) => (
            <div
              key={f.id}
              className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                  {f.name}
                </p>
                <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                  {f.notebooksCount === 1 ? '1 caderno' : `${f.notebooksCount} cadernos`} ·{' '}
                  {f.totalQuestions} questões · Excluída em {formatShortDatePtBr(f.deletedAt)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  loading={busyId === f.id}
                  loadingText="Restaurando..."
                  onClick={() => void handleRestoreFolder(f)}
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Restaurar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="danger"
                  disabled={busyId === f.id}
                  onClick={() => setConfirmPermanent({ kind: 'folder', id: f.id, name: f.name })}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Excluir definitivamente
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog
        open={Boolean(confirmPermanent)}
        onClose={() => setConfirmPermanent(null)}
        title="Excluir definitivamente?"
        description={
          confirmPermanent
            ? `Esta ação não pode ser desfeita. "${confirmPermanent.name}"${
                confirmPermanent.kind === 'folder' ? ' e todos os cadernos dentro dela' : ''
              } serão removidos permanentemente.`
            : undefined
        }
      >
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setConfirmPermanent(null)}
            disabled={busyId !== null}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            variant="danger"
            loading={busyId !== null}
            loadingText="Excluindo..."
            onClick={() => void handleConfirmPermanentDelete()}
          >
            Excluir definitivamente
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
