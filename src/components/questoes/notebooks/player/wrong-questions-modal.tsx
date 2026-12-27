'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { LoadingButton } from '@/components/ui/loading-button';
import type { PlayerFolderOptionDto } from './player-types';

interface WrongQuestionsModalProps {
  open: boolean;
  notebookId: string;
  notebookName: string;
  defaultFolderId: string;
  folders: PlayerFolderOptionDto[];
  wrongCount: number;
  onClose: () => void;
}

function WrongQuestionsForm({
  notebookId,
  notebookName,
  defaultFolderId,
  folders,
  wrongCount,
  onClose,
}: Omit<WrongQuestionsModalProps, 'open'>) {
  const router = useRouter();
  const [name, setName] = React.useState(`Erradas — ${notebookName}`.slice(0, 160));
  const [folderId, setFolderId] = React.useState(defaultFolderId);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Informe um nome para o novo caderno.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/study-notebooks/${notebookId}/wrong-notebook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed, folderId }),
      });

      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: { notebook?: { id: string } };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.ok || !json.data?.notebook?.id) {
        setError(json?.error?.message ?? 'Não foi possível criar o caderno de erradas.');
        setSubmitting(false);
        return;
      }

      router.push(`/questoes/cadernos/${json.data.notebook.id}`);
    } catch {
      setError('Falha de conexão ao criar o caderno.');
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <p className="text-xs text-[var(--text-secondary)]">
        Será criado um novo caderno contendo exclusivamente as{' '}
        <strong className="font-semibold text-[var(--text-primary)] tabular-nums">
          {wrongCount} {wrongCount === 1 ? 'questão errada' : 'questões erradas'}
        </strong>{' '}
        deste caderno.
      </p>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--status-incorrect-border)] bg-[var(--status-incorrect-bg)] p-3 text-xs text-[var(--status-incorrect-fg)]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label
          htmlFor="wrong-notebook-name"
          className="block text-xs font-medium text-[var(--text-primary)]"
        >
          Nome do novo caderno
        </label>
        <Input
          id="wrong-notebook-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={160}
          placeholder="Ex.: Erradas — Revisão"
          autoFocus
        />
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="wrong-notebook-folder"
          className="block text-xs font-medium text-[var(--text-primary)]"
        >
          Pasta de destino
        </label>
        <select
          id="wrong-notebook-folder"
          value={folderId}
          onChange={(e) => setFolderId(e.target.value)}
          className="h-10 w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
        >
          {folders.map((folder) => (
            <option key={folder.id} value={folder.id}>
              {folder.name}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" onClick={onClose} disabled={submitting}>
          Cancelar
        </Button>
        <LoadingButton
          type="submit"
          variant="primary"
          loading={submitting}
          loadingText="Gerando caderno..."
        >
          Criar e abrir caderno
        </LoadingButton>
      </div>
    </form>
  );
}

export function WrongQuestionsModal(props: WrongQuestionsModalProps) {
  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      title="Gerar caderno só com as erradas"
      description="Foque sua revisão apenas nas questões que você errou."
    >
      {props.open ? (
        <WrongQuestionsForm
          key={`${props.notebookId}-${props.wrongCount}`}
          notebookId={props.notebookId}
          notebookName={props.notebookName}
          defaultFolderId={props.defaultFolderId}
          folders={props.folders}
          wrongCount={props.wrongCount}
          onClose={props.onClose}
        />
      ) : null}
    </Dialog>
  );
}
