'use client';

import * as React from 'react';
import {
  AlertCircle,
  Loader2,
  MessagesSquare,
  Pencil,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LoadingButton } from '@/components/ui/loading-button';
import { cn } from '@/lib/utils';
import type { QuestionCommentClientDto } from './player-types';

type CommentsSort = 'top' | 'recent';

interface QuestionCommentsPanelProps {
  questionId: string;
  onClose: () => void;
  onCountChange?: (count: number) => void;
}

function formatRelativePtBr(iso: string): string {
  const diffMs = Date.now() - Date.parse(iso);
  const mins = Math.max(0, Math.floor(diffMs / 60_000));
  if (mins < 1) return 'agora';
  if (mins < 60) return `há ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `há ${days} d`;
  return new Date(iso).toLocaleDateString('pt-BR');
}

function sortCommentsList(
  list: QuestionCommentClientDto[],
  sort: CommentsSort,
): QuestionCommentClientDto[] {
  return [...list].sort((a, b) => {
    if (sort === 'recent') {
      return Date.parse(b.createdAt) - Date.parse(a.createdAt);
    }
    return (
      b.score - a.score ||
      b.upvotesCount - a.upvotesCount ||
      Date.parse(b.createdAt) - Date.parse(a.createdAt)
    );
  });
}

export function QuestionCommentsPanel({
  questionId,
  onClose,
  onCountChange,
}: QuestionCommentsPanelProps) {
  const [sort, setSort] = React.useState<CommentsSort>('top');
  const [comments, setComments] = React.useState<QuestionCommentClientDto[] | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [newContent, setNewContent] = React.useState('');
  const [publishing, setPublishing] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);

  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editingDraft, setEditingDraft] = React.useState('');
  const [savingEdit, setSavingEdit] = React.useState(false);
  const [votingId, setVotingId] = React.useState<string | null>(null);

  const onCountChangeRef = React.useRef(onCountChange);
  React.useEffect(() => {
    onCountChangeRef.current = onCountChange;
  }, [onCountChange]);

  React.useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function load() {
      try {
        const res = await fetch(
          `/api/questions/${questionId}/comments?sort=${sort}`,
          { cache: 'no-store', signal: controller.signal },
        );
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          data?: { comments?: QuestionCommentClientDto[]; total?: number };
          error?: { message?: string };
        } | null;

        if (!active) return;

        if (!res.ok || !json?.ok || !json.data?.comments) {
          setLoadError(json?.error?.message ?? 'Não foi possível carregar os comentários.');
          setComments([]);
          return;
        }
        setLoadError(null);
        setComments(json.data.comments);
        onCountChangeRef.current?.(json.data.total ?? json.data.comments.length);
      } catch (err) {
        if (!active || (err instanceof Error && err.name === 'AbortError')) return;
        setLoadError('Falha de conexão ao carregar comentários.');
        setComments([]);
      }
    }

    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [questionId, sort]);

  const handlePublish = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = newContent.trim();
    if (trimmed.length < 5) {
      setFormError('Escreva pelo menos 5 caracteres para publicar.');
      return;
    }

    setPublishing(true);
    setFormError(null);
    try {
      const res = await fetch(`/api/questions/${questionId}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: trimmed }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: { comment?: QuestionCommentClientDto };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.ok || !json.data?.comment) {
        setFormError(json?.error?.message ?? 'Não foi possível publicar o comentário.');
        return;
      }

      const nextList = sortCommentsList([...(comments ?? []), json.data.comment], sort);
      setComments(nextList);
      onCountChange?.(nextList.length);
      setNewContent('');
    } catch {
      setFormError('Falha de conexão ao publicar comentário.');
    } finally {
      setPublishing(false);
    }
  };

  // Optimistic UI (< 16ms) com rollback seguro nos votos + reordenacao automatica
  const handleVote = async (commentId: string, vote: 1 | -1) => {
    if (!comments || votingId === commentId) return;
    const prev = comments;

    const optimistic = comments.map((c) => {
      if (c.id !== commentId) return c;
      let up = c.upvotesCount;
      let down = c.downvotesCount;
      let nextVote: -1 | 0 | 1 = 0;

      if (c.userVote === 0) {
        if (vote === 1) up += 1;
        else down += 1;
        nextVote = vote;
      } else if (c.userVote === vote) {
        if (vote === 1) up = Math.max(0, up - 1);
        else down = Math.max(0, down - 1);
        nextVote = 0;
      } else {
        if (vote === 1) {
          up += 1;
          down = Math.max(0, down - 1);
        } else {
          up = Math.max(0, up - 1);
          down += 1;
        }
        nextVote = vote;
      }

      return {
        ...c,
        upvotesCount: up,
        downvotesCount: down,
        score: up - down,
        userVote: nextVote,
      };
    });

    setComments(sortCommentsList(optimistic, sort));
    setVotingId(commentId);

    try {
      const res = await fetch(`/api/questions/comments/${commentId}/vote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vote }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: {
          commentId: string;
          upvotesCount: number;
          downvotesCount: number;
          score: number;
          userVote: -1 | 0 | 1;
        };
      } | null;
      if (!res.ok || !json?.ok || !json.data) {
        throw new Error('Falha ao registrar voto');
      }

      const confirmed = json.data;
      setComments((curr) =>
        sortCommentsList(
          (curr ?? []).map((c) =>
            c.id === confirmed.commentId
              ? {
                  ...c,
                  upvotesCount: confirmed.upvotesCount,
                  downvotesCount: confirmed.downvotesCount,
                  score: confirmed.score,
                  userVote: confirmed.userVote,
                }
              : c,
          ),
          sort,
        ),
      );
    } catch {
      setComments(prev);
    } finally {
      setVotingId(null);
    }
  };

  const handleSaveEdit = async (commentId: string) => {
    const trimmed = editingDraft.trim();
    if (trimmed.length < 5) {
      setFormError('O comentário deve ter pelo menos 5 caracteres.');
      return;
    }

    setSavingEdit(true);
    setFormError(null);
    try {
      const res = await fetch(`/api/questions/${questionId}/comments/${commentId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: trimmed }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: { comment?: QuestionCommentClientDto };
        error?: { message?: string };
      } | null;
      if (!res.ok || !json?.ok || !json.data?.comment) {
        setFormError(json?.error?.message ?? 'Não foi possível editar o comentário.');
        return;
      }
      const updated = json.data.comment;
      setComments((curr) => (curr ?? []).map((c) => (c.id === updated.id ? updated : c)));
      setEditingId(null);
      setEditingDraft('');
    } catch {
      setFormError('Falha de conexão ao editar comentário.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (commentId: string) => {
    if (!comments) return;
    const prev = comments;
    const nextList = comments.filter((c) => c.id !== commentId);
    setComments(nextList);
    onCountChange?.(nextList.length);

    try {
      const res = await fetch(`/api/questions/${questionId}/comments/${commentId}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Falha ao excluir');
    } catch {
      setComments(prev);
      onCountChange?.(prev.length);
      setFormError('Não foi possível excluir o comentário.');
    }
  };

  return (
    <section
      aria-label="Comentários da comunidade"
      className="space-y-4 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessagesSquare className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Comentários da comunidade
          </h2>
          {comments ? (
            <span className="text-xs text-[var(--text-muted)] tabular-nums">
              ({comments.length})
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Ordenar comentários"
            className="inline-flex rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-0.5 text-[11px]"
          >
            <button
              type="button"
              onClick={() => setSort('top')}
              aria-pressed={sort === 'top'}
              className={cn(
                'rounded-sm px-2 py-1 font-medium transition-colors',
                sort === 'top'
                  ? 'bg-[var(--bg-surface-solid)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              Mais votados
            </button>
            <button
              type="button"
              onClick={() => setSort('recent')}
              aria-pressed={sort === 'recent'}
              className={cn(
                'rounded-sm px-2 py-1 font-medium transition-colors',
                sort === 'recent'
                  ? 'bg-[var(--bg-surface-solid)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              Mais recentes
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar comentários da comunidade"
            className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Formulario de publicacao */}
      <form onSubmit={handlePublish} className="space-y-2">
        <label htmlFor={`community-comment-${questionId}`} className="sr-only">
          Publicar comentário público
        </label>
        <textarea
          id={`community-comment-${questionId}`}
          value={newContent}
          onChange={(e) => setNewContent(e.target.value)}
          rows={3}
          maxLength={4000}
          placeholder="Compartilhe uma explicação, artigo de lei ou macete com outros estudantes..."
          className="w-full rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-[var(--text-muted)]">
            Público para a comunidade · exibe apenas seu nome público.
          </span>
          <LoadingButton
            type="submit"
            size="sm"
            variant="primary"
            loading={publishing}
            loadingText="Publicando..."
            disabled={newContent.trim().length < 5}
          >
            Publicar comentário
          </LoadingButton>
        </div>
      </form>

      {formError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-sm border border-[var(--status-incorrect-border)] bg-[var(--status-incorrect-bg)] p-2.5 text-xs text-[var(--status-incorrect-fg)]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      ) : null}

      {loadError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-sm border border-[var(--status-pending-border)] bg-[var(--status-pending-bg)] p-2.5 text-xs text-[var(--status-pending-fg)]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{loadError}</span>
        </div>
      ) : null}

      {/* Lista rolavel de comentarios */}
      {comments === null ? (
        <div className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--text-secondary)]">
          <Loader2 className="h-4 w-4 animate-spin text-[var(--brand-primary)]" aria-hidden="true" />
          Carregando comentários...
        </div>
      ) : comments.length === 0 ? (
        <p className="rounded-sm border border-dashed border-[var(--border-subtle)] px-4 py-8 text-center text-xs text-[var(--text-muted)]">
          Nenhum comentário ainda. Seja o primeiro a ajudar a comunidade nesta questão!
        </p>
      ) : (
        <ul className="scroll-stable max-h-[420px] space-y-3 overflow-y-auto pr-1">
          {comments.map((comment) => {
            const isEditing = editingId === comment.id;
            return (
              <li
                key={comment.id}
                className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/60 p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--brand-primary-soft)] text-[11px] font-bold text-[var(--brand-primary)]">
                      {comment.authorInitials}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {comment.authorDisplayName}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {formatRelativePtBr(comment.createdAt)}
                        {comment.updatedAt !== comment.createdAt ? ' · editado' : ''}
                      </p>
                    </div>
                  </div>

                  {comment.canEdit || comment.canDelete ? (
                    <div className="flex shrink-0 items-center gap-1">
                      {comment.canEdit && !isEditing ? (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(comment.id);
                            setEditingDraft(comment.content);
                          }}
                          aria-label="Editar comentário"
                          title="Editar"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      ) : null}
                      {comment.canDelete ? (
                        <button
                          type="button"
                          onClick={() => void handleDelete(comment.id)}
                          aria-label="Excluir comentário"
                          title="Excluir"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-[var(--text-muted)] hover:bg-[var(--status-incorrect-bg)] hover:text-[var(--status-incorrect-fg)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {isEditing ? (
                  <div className="mt-2.5 space-y-2">
                    <textarea
                      value={editingDraft}
                      onChange={(e) => setEditingDraft(e.target.value)}
                      rows={3}
                      maxLength={4000}
                      className="w-full rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                    />
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setEditingId(null);
                          setEditingDraft('');
                        }}
                      >
                        Cancelar
                      </Button>
                      <LoadingButton
                        type="button"
                        size="sm"
                        variant="primary"
                        loading={savingEdit}
                        loadingText="Salvando..."
                        onClick={() => void handleSaveEdit(comment.id)}
                      >
                        Salvar
                      </LoadingButton>
                    </div>
                  </div>
                ) : (
                  <p className="mt-2.5 text-sm leading-relaxed whitespace-pre-line text-[var(--text-primary)]">
                    {comment.content}
                  </p>
                )}

                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleVote(comment.id, 1)}
                    aria-pressed={comment.userVote === 1}
                    aria-label={`Voto positivo (${comment.upvotesCount})`}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-sm border px-2 py-1 text-[11px] font-medium tabular-nums transition-colors',
                      comment.userVote === 1
                        ? 'border-[var(--status-correct-border)] bg-[var(--status-correct-bg)] text-[var(--status-correct-fg)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    )}
                  >
                    <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                    {comment.upvotesCount}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleVote(comment.id, -1)}
                    aria-pressed={comment.userVote === -1}
                    aria-label={`Voto negativo (${comment.downvotesCount})`}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-sm border px-2 py-1 text-[11px] font-medium tabular-nums transition-colors',
                      comment.userVote === -1
                        ? 'border-[var(--status-incorrect-border)] bg-[var(--status-incorrect-bg)] text-[var(--status-incorrect-fg)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    )}
                  >
                    <ThumbsDown className="h-3 w-3" aria-hidden="true" />
                    {comment.downvotesCount}
                  </button>

                  <span
                    className={cn(
                      'ml-1 text-[11px] font-semibold tabular-nums',
                      comment.score > 0
                        ? 'text-[var(--status-correct-fg)]'
                        : comment.score < 0
                          ? 'text-[var(--status-incorrect-fg)]'
                          : 'text-[var(--text-muted)]',
                    )}
                  >
                    Saldo: {comment.score > 0 ? `+${comment.score}` : comment.score}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
