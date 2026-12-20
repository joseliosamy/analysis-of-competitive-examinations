'use client';

import * as React from 'react';
import { AlertCircle, Archive, FolderInput, Loader2, Trash2 } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { SubjectTreeDto, TopicNodeTreeDto } from '@/modules/taxonomy/normalize';

export interface DuplicateSuggestion {
  kind: 'SUBJECT' | 'TOPIC';
  id: string;
  subjectId: string;
  name: string;
}

interface NodeFormModalProps {
  open: boolean;
  mode: 'create-subject' | 'edit-subject' | 'create-topic' | 'edit-topic';
  parentPathLabel?: string;
  initialName?: string;
  initialDescription?: string;
  isSubmitting: boolean;
  error: string | null;
  duplicateSuggestion: DuplicateSuggestion | null;
  onSelectExisting: (suggestion: DuplicateSuggestion) => void;
  onClose: () => void;
  onSubmit: (values: { name: string; description: string }) => Promise<void>;
}

export function NodeFormModal(props: NodeFormModalProps) {
  if (!props.open) return null;
  return (
    <NodeFormModalContent
      key={`${props.mode}-${props.initialName ?? ''}-${props.parentPathLabel ?? ''}`}
      {...props}
    />
  );
}

function NodeFormModalContent({
  open,
  mode,
  parentPathLabel,
  initialName = '',
  initialDescription = '',
  isSubmitting,
  error,
  duplicateSuggestion,
  onSelectExisting,
  onClose,
  onSubmit,
}: NodeFormModalProps) {
  const [name, setName] = React.useState(initialName);
  const [description, setDescription] = React.useState(initialDescription);

  const titleMap: Record<NodeFormModalProps['mode'], string> = {
    'create-subject': 'Nova Matéria (Raiz)',
    'edit-subject': 'Editar Matéria',
    'create-topic': 'Novo Assunto / Subassunto',
    'edit-topic': 'Editar Assunto',
  };

  const descriptionMap: Record<NodeFormModalProps['mode'], string> = {
    'create-subject': 'Crie uma disciplina principal na raiz da sua taxonomia.',
    'edit-subject': 'Alterar o nome preserva o identificador e todos os vínculos históricos.',
    'create-topic': parentPathLabel
      ? `Será criado dentro de: ${parentPathLabel}`
      : 'Crie um assunto dentro da matéria selecionada.',
    'edit-topic':
      'Alterar o nome ou descrição mantém estáveis o ID, os descendentes e as questões.',
  };

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onSubmit({ name, description });
  }

  return (
    <Dialog open={open} onClose={onClose} title={titleMap[mode]} description={descriptionMap[mode]}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? (
          <Alert variant="error" role="alert" className="space-y-2">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
            {duplicateSuggestion ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onSelectExisting(duplicateSuggestion)}
              >
                Selecionar &ldquo;{duplicateSuggestion.name}&rdquo; existente
              </Button>
            ) : null}
          </Alert>
        ) : null}

        <div className="space-y-1.5">
          <label
            htmlFor="taxonomy-node-name"
            className="block text-sm font-medium text-[var(--text-primary)]"
          >
            Nome
          </label>
          <Input
            id="taxonomy-node-name"
            name="name"
            required
            aria-required="true"
            placeholder={
              mode.includes('subject') ? 'Ex.: Direito Previdenciário' : 'Ex.: Salário-família'
            }
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={isSubmitting}
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="taxonomy-node-description"
            className="block text-sm font-medium text-[var(--text-primary)]"
          >
            Descrição (opcional)
          </label>
          <textarea
            id="taxonomy-node-description"
            name="description"
            rows={3}
            maxLength={500}
            placeholder="Notas de escopo do edital ou observações de estudo..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={isSubmitting}
            className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none disabled:opacity-50"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
            Cancelar
          </Button>
          <Button type="submit" disabled={isSubmitting || !name.trim()}>
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Salvando...
              </>
            ) : (
              'Salvar'
            )}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

interface MoveNodeModalProps {
  open: boolean;
  node: TopicNodeTreeDto | null;
  tree: SubjectTreeDto[];
  isSubmitting: boolean;
  error: string | null;
  onClose: () => void;
  onConfirmMove: (params: {
    targetSubjectId: string;
    targetParentId: string | null;
  }) => Promise<void>;
}

function collectDescendantIds(node: TopicNodeTreeDto): Set<string> {
  const ids = new Set<string>([node.id]);
  for (const child of node.children) {
    for (const id of collectDescendantIds(child)) {
      ids.add(id);
    }
  }
  return ids;
}

function flattenTopicsForSelect(
  nodes: TopicNodeTreeDto[],
  blockedIds: Set<string>,
): Array<{ id: string; label: string; disabled: boolean }> {
  const result: Array<{ id: string; label: string; disabled: boolean }> = [];
  for (const item of nodes) {
    const prefix = '— '.repeat(Math.max(0, item.depth - 1));
    const isBlocked = blockedIds.has(item.id) || !item.isActive;
    result.push({
      id: item.id,
      label: `${prefix}${item.name}${blockedIds.has(item.id) ? ' (bloqueado: ciclo)' : !item.isActive ? ' (inativo)' : ''}`,
      disabled: isBlocked,
    });
    result.push(...flattenTopicsForSelect(item.children, blockedIds));
  }
  return result;
}

export function MoveNodeModal(props: MoveNodeModalProps) {
  if (!props.open || !props.node) return null;
  return <MoveNodeModalContent key={props.node.id} {...props} node={props.node} />;
}

function MoveNodeModalContent({
  open,
  node,
  tree,
  isSubmitting,
  error,
  onClose,
  onConfirmMove,
}: Omit<MoveNodeModalProps, 'node'> & { node: TopicNodeTreeDto }) {
  const [targetSubjectId, setTargetSubjectId] = React.useState(node.subjectId);
  const [targetParentId, setTargetParentId] = React.useState<string>(node.parentId ?? '');

  const blockedIds = collectDescendantIds(node);
  const activeSubjects = tree.filter((subject) => subject.isActive);
  const selectedSubject = tree.find((subject) => subject.id === targetSubjectId);
  const candidateParents = selectedSubject
    ? flattenTopicsForSelect(selectedSubject.children, blockedIds)
    : [];

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onConfirmMove({
      targetSubjectId,
      targetParentId: targetParentId ? targetParentId : null,
    });
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Mover "${node.name}"`}
      description="Toda a ramificação descendente e as questões classificadas serão preservadas automaticamente."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? (
          <Alert variant="error" role="alert" className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </Alert>
        ) : null}

        <div className="space-y-1.5">
          <label
            htmlFor="move-target-subject"
            className="block text-sm font-medium text-[var(--text-primary)]"
          >
            Matéria de destino
          </label>
          <select
            id="move-target-subject"
            value={targetSubjectId}
            onChange={(e) => {
              setTargetSubjectId(e.target.value);
              setTargetParentId('');
            }}
            disabled={isSubmitting}
            className="flex h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
          >
            {activeSubjects.map((subject) => (
              <option key={subject.id} value={subject.id}>
                {subject.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="move-target-parent"
            className="block text-sm font-medium text-[var(--text-primary)]"
          >
            Categoria pai de destino
          </label>
          <select
            id="move-target-parent"
            value={targetParentId}
            onChange={(e) => setTargetParentId(e.target.value)}
            disabled={isSubmitting}
            className="flex h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
          >
            <option value="">Raiz da matéria (1º nível)</option>
            {candidateParents.map((option) => (
              <option key={option.id} value={option.id} disabled={option.disabled}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
            Cancelar
          </Button>
          <Button type="submit" disabled={isSubmitting || !targetSubjectId}>
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Movendo...
              </>
            ) : (
              <>
                <FolderInput className="h-4 w-4" aria-hidden="true" />
                Confirmar movimentação
              </>
            )}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

interface DeleteProtectedModalProps {
  open: boolean;
  label: string;
  childrenCount: number;
  questionCount: number;
  isActive: boolean;
  isSubmitting: boolean;
  error: string | null;
  onClose: () => void;
  onDeactivateInstead: () => Promise<void>;
  onConfirmDelete: () => Promise<void>;
}

export function DeleteProtectedModal({
  open,
  label,
  childrenCount,
  questionCount,
  isActive,
  isSubmitting,
  error,
  onClose,
  onDeactivateInstead,
  onConfirmDelete,
}: DeleteProtectedModalProps) {
  const hasDependencies = childrenCount > 0 || questionCount > 0;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={hasDependencies ? `Exclusão bloqueada: "${label}"` : `Excluir "${label}"?`}
      description={
        hasDependencies
          ? 'A integridade da árvore impede exclusão silenciosa de itens com descendentes ou questões vinculadas.'
          : 'Esta categoria não possui subassuntos nem questões vinculadas e pode ser removida com segurança.'
      }
    >
      <div className="space-y-4">
        {error ? (
          <Alert variant="error" role="alert">
            {error}
          </Alert>
        ) : null}

        {hasDependencies ? (
          <Alert variant="warning" className="space-y-1">
            <p className="font-medium">Dependências encontradas:</p>
            <p className="text-xs tabular-nums">
              • Subassuntos vinculados: <strong>{childrenCount}</strong>
            </p>
            <p className="text-xs tabular-nums">
              • Questões classificadas: <strong>{questionCount}</strong>
            </p>
            <p className="pt-1 text-xs">
              Recomendação segura: desative a categoria para ocultá-la de novas classificações
              mantendo todo o histórico preservado.
            </p>
          </Alert>
        ) : (
          <Alert variant="info" className="text-xs">
            A exclusão definitiva será registrada na trilha de auditoria da sua conta.
          </Alert>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
            Cancelar
          </Button>
          {hasDependencies ? (
            isActive ? (
              <Button type="button" onClick={onDeactivateInstead} disabled={isSubmitting}>
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Archive className="h-4 w-4" aria-hidden="true" />
                )}
                Desativar em vez de excluir
              </Button>
            ) : null
          ) : (
            <Button
              type="button"
              onClick={onConfirmDelete}
              disabled={isSubmitting}
              className="bg-[var(--status-incorrect-fg)] text-white hover:bg-rose-800"
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              )}
              Confirmar exclusão
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
