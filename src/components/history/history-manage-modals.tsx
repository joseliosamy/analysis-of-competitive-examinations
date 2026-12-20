'use client';

import * as React from 'react';
import { AlertTriangle, Loader2, RotateCcw, Trash2 } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { EXAM_ORIGIN_TYPES } from '@/modules/imports/contract';
import { EXAM_ORIGIN_LABELS } from './history-formatters';

export interface EditableExamMetaTarget {
  examId: string;
  name: string;
  contestName: string | null;
  board: string | null;
  institution: string | null;
  examYear: number | null;
  takenAt: string;
  originType: string;
  description?: string | null;
  version: number;
  totalQuestions: number;
}

export function EditHistoryMetadataModal({
  target,
  onClose,
  onSaved,
}: {
  target: EditableExamMetaTarget | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog
      open={Boolean(target)}
      onClose={onClose}
      title="Editar Metadados da Avaliação"
      description="Atualize a identificação desta prova no histórico. Os snapshots de avaliação já concluídos são preservados sem alteração silenciosa."
    >
      {target ? (
        <EditHistoryMetadataForm
          key={`${target.examId}:${target.version}`}
          target={target}
          onClose={onClose}
          onSaved={onSaved}
        />
      ) : null}
    </Dialog>
  );
}

function EditHistoryMetadataForm({
  target,
  onClose,
  onSaved,
}: {
  target: EditableExamMetaTarget;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = React.useState(() => target.name);
  const [contestName, setContestName] = React.useState(() => target.contestName ?? '');
  const [board, setBoard] = React.useState(() => target.board ?? '');
  const [institution, setInstitution] = React.useState(() => target.institution ?? '');
  const [examYear, setExamYear] = React.useState(() =>
    target.examYear !== null ? String(target.examYear) : '',
  );
  const [takenAt, setTakenAt] = React.useState(() => target.takenAt);
  const [originType, setOriginType] = React.useState(() => target.originType);
  const [isSaving, setIsSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setIsSaving(true);

    const parsedYear = examYear.trim().length > 0 ? Number.parseInt(examYear.trim(), 10) : null;
    if (
      parsedYear !== null &&
      (!Number.isFinite(parsedYear) || parsedYear < 1980 || parsedYear > 2100)
    ) {
      setError('Informe um ano válido entre 1980 e 2100 ou deixe em branco.');
      setIsSaving(false);
      return;
    }

    try {
      const res = await fetch(`/api/history/${target.examId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          contestName: contestName.trim() || null,
          board: board.trim() || null,
          institution: institution.trim() || null,
          examYear: parsedYear,
          takenAt,
          originType,
          expectedVersion: target.version,
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: { message: string } };
      if (!res.ok || !json.ok) {
        setError(json.error?.message ?? 'Não foi possível salvar os metadados.');
        return;
      }
      onSaved();
      onClose();
    } catch {
      setError('Falha de conexão ao atualizar metadados.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5">
      {error ? (
        <Alert variant="error" className="text-xs">
          {error}
        </Alert>
      ) : null}

      <div>
        <label
          htmlFor="edit-exam-name"
          className="mb-1 block text-xs font-medium text-[var(--text-primary)]"
        >
          Nome da prova ou simulado *
        </label>
        <Input
          id="edit-exam-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          minLength={2}
          maxLength={200}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor="edit-exam-contest"
            className="mb-1 block text-xs font-medium text-[var(--text-primary)]"
          >
            Concurso
          </label>
          <Input
            id="edit-exam-contest"
            value={contestName}
            onChange={(e) => setContestName(e.target.value)}
            placeholder="Ex.: INSS 2025"
          />
        </div>

        <div>
          <label
            htmlFor="edit-exam-board"
            className="mb-1 block text-xs font-medium text-[var(--text-primary)]"
          >
            Banca organizadora
          </label>
          <Input
            id="edit-exam-board"
            value={board}
            onChange={(e) => setBoard(e.target.value)}
            placeholder="Ex.: Cebraspe"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor="edit-exam-institution"
            className="mb-1 block text-xs font-medium text-[var(--text-primary)]"
          >
            Órgão
          </label>
          <Input
            id="edit-exam-institution"
            value={institution}
            onChange={(e) => setInstitution(e.target.value)}
            placeholder="Ex.: Instituto Nacional do Seguro Social"
          />
        </div>

        <div>
          <label
            htmlFor="edit-exam-year"
            className="mb-1 block text-xs font-medium text-[var(--text-primary)]"
          >
            Ano da prova
          </label>
          <Input
            id="edit-exam-year"
            type="number"
            min={1980}
            max={2100}
            value={examYear}
            onChange={(e) => setExamYear(e.target.value)}
            placeholder="Ex.: 2025"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor="edit-exam-date"
            className="mb-1 block text-xs font-medium text-[var(--text-primary)]"
          >
            Data da realização *
          </label>
          <Input
            id="edit-exam-date"
            type="date"
            value={takenAt}
            onChange={(e) => setTakenAt(e.target.value)}
            required
          />
        </div>

        <div>
          <label
            htmlFor="edit-exam-origin"
            className="mb-1 block text-xs font-medium text-[var(--text-primary)]"
          >
            Tipo de avaliação
          </label>
          <select
            id="edit-exam-origin"
            value={originType}
            onChange={(e) => setOriginType(e.target.value)}
            className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
          >
            {EXAM_ORIGIN_TYPES.map((type) => (
              <option key={type} value={type}>
                {EXAM_ORIGIN_LABELS[type] ?? type}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="secondary" onClick={onClose} disabled={isSaving}>
          Cancelar
        </Button>
        <Button type="submit" disabled={isSaving}>
          {isSaving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          Salvar alterações
        </Button>
      </div>
    </form>
  );
}

export function ResetPersonalEvaluationModal({
  target,
  onClose,
  onCompleted,
}: {
  target: EditableExamMetaTarget | null;
  onClose: () => void;
  onCompleted: () => void;
}) {
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function handleConfirm() {
    if (!target) return;
    setError(null);
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/history/${target.examId}/reset-evaluation`, {
        method: 'POST',
      });
      const json = (await res.json()) as { ok: boolean; error?: { message: string } };
      if (!res.ok || !json.ok) {
        setError(json.error?.message ?? 'Não foi possível limpar a avaliação pessoal.');
        return;
      }
      onCompleted();
      onClose();
    } catch {
      setError('Falha de conexão ao reiniciar avaliação.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog
      open={Boolean(target)}
      onClose={onClose}
      title="Limpar Avaliação Pessoal (Manter Prova)"
      description="Esta operação remove apenas suas respostas marcadas e os resultados calculados desta tentativa."
    >
      <div className="space-y-4 text-xs text-[var(--text-secondary)]">
        {error ? <Alert variant="error">{error}</Alert> : null}

        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3.5">
          <p className="font-semibold text-[var(--text-primary)]">{target?.name}</p>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            <li>
              <strong>Preservado:</strong> cadastro da prova, todas as {target?.totalQuestions ?? 0}{' '}
              questões, gabarito oficial e classificações na taxonomia.
            </li>
            <li>
              <strong>Reiniciado:</strong> suas respostas voltam para não informadas e a prova
              retorna ao estado de rascunho para nova resolução.
            </li>
          </ul>
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
            Cancelar
          </Button>
          <Button type="button" onClick={handleConfirm} disabled={isSubmitting}>
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            )}
            Confirmar limpeza da tentativa
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export function DeleteHistoryExamModal({
  target,
  onClose,
  onDeleted,
}: {
  target: EditableExamMetaTarget | null;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [isDeleting, setIsDeleting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function handleDelete() {
    if (!target) return;
    setError(null);
    setIsDeleting(true);
    try {
      const res = await fetch(`/api/history/${target.examId}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      });
      const json = (await res.json()) as { ok: boolean; error?: { message: string } };
      if (!res.ok || !json.ok) {
        setError(json.error?.message ?? 'Não foi possível excluir o registro.');
        return;
      }
      onDeleted();
      onClose();
    } catch {
      setError('Falha de conexão ao excluir registro.');
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <Dialog
      open={Boolean(target)}
      onClose={onClose}
      title="Excluir Prova e Histórico Desta Avaliação"
      description="Confirme cuidadosamente antes de prosseguir. Esta operação não pode ser desfeita."
    >
      <div className="space-y-4 text-xs text-[var(--text-secondary)]">
        {error ? <Alert variant="error">{error}</Alert> : null}

        <Alert variant="warning">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">Registro selecionado: {target?.name}</p>
              <p className="mt-1">
                Serão removidos este registro de prova, suas {target?.totalQuestions ?? 0} questões
                vinculadas e seus snapshots de avaliação. Sua árvore de{' '}
                <strong>Taxonomia (matérias, assuntos e subassuntos)</strong> será integralmente
                preservada.
              </p>
            </div>
          </div>
        </Alert>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={isDeleting}>
            Cancelar
          </Button>
          <Button type="button" variant="danger" onClick={handleDelete} disabled={isDeleting}>
            {isDeleting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            )}
            Confirmar exclusão definitiva
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
