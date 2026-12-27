'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  BarChart3,
  BookOpenText,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Grid2x2,
  ListX,
  Loader2,
  RotateCcw,
  Save,
  Scissors,
  Sparkles,
  Star,
  StickyNote,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LoadingButton } from '@/components/ui/loading-button';
import { cn } from '@/lib/utils';
import {
  computeAccuracyPct,
  formatAccuracyPct,
  formatOptionDisplayKey,
  type AiCommentaryResponseDto,
  type NotebookPlayerBootstrapDto,
  type PlayerIndexItemDto,
  type PlayerQuestionDto,
  type SubmitAnswerResponseDto,
} from './player-types';
import { QuestionIndexGrid, type IndexFilterMode } from './question-index-grid';

const NotebookSummaryModal = dynamic(
  () => import('./notebook-summary-modal').then((mod) => mod.NotebookSummaryModal),
  { ssr: false },
);

const WrongQuestionsModal = dynamic(
  () => import('./wrong-questions-modal').then((mod) => mod.WrongQuestionsModal),
  { ssr: false },
);

interface StudyPlayerWorkspaceProps {
  initialData: NotebookPlayerBootstrapDto;
}

type BottomTab = 'AI_COMMENTARY' | 'PERSONAL_NOTE' | null;

interface QuestionCardEditorProps {
  notebookId: string;
  totalQuestions: number;
  question: PlayerQuestionDto;
  strikethroughKeys: string[];
  onToggleStrike: (key: string) => void;
  onToggleFavorite: (questionId: string, nextValue: boolean) => Promise<void>;
  favoritePending: boolean;
  onSubmitAnswer: (
    question: PlayerQuestionDto,
    selectedAnswer: string,
  ) => Promise<SubmitAnswerResponseDto | null>;
  submittingAnswer: boolean;
  answerError: string | null;
  onQuestionPatched: (position: number, patch: Partial<PlayerQuestionDto>) => void;
  onNavigate: (nextPosition: number) => void;
  canGoPrev: boolean;
  canGoNext: boolean;
}

function QuestionCardEditor({
  notebookId,
  totalQuestions,
  question,
  strikethroughKeys,
  onToggleStrike,
  onToggleFavorite,
  favoritePending,
  onSubmitAnswer,
  submittingAnswer,
  answerError,
  onQuestionPatched,
  onNavigate,
  canGoPrev,
  canGoNext,
}: QuestionCardEditorProps) {
  const alreadyAnswered = question.userState.attemptsCount > 0 || question.isVoid;
  const [selectedOption, setSelectedOption] = React.useState<string | null>(
    alreadyAnswered ? null : null,
  );
  const [isRetrying, setIsRetrying] = React.useState(false);
  const [showMaterials, setShowMaterials] = React.useState(question.materials.length > 0);
  const [activeTab, setActiveTab] = React.useState<BottomTab>(
    question.aiCommentary ? 'AI_COMMENTARY' : null,
  );

  // Comentario IA
  const [aiLoading, setAiLoading] = React.useState(false);
  const [aiError, setAiError] = React.useState<string | null>(null);
  const [aiCachedBadge, setAiCachedBadge] = React.useState(Boolean(question.aiCommentary));
  const [aiModelLabel, setAiModelLabel] = React.useState<string | null>(null);

  // Anotacao pessoal com auto-save debounce 600ms
  const [noteDraft, setNoteDraft] = React.useState(question.userState.personalNote ?? '');
  const [noteSaveState, setNoteSaveState] = React.useState<'idle' | 'saving' | 'saved' | 'error'>(
    'idle',
  );
  const noteDebounceRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const noteVersionRef = React.useRef(0);
  const noteAbortRef = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    return () => {
      if (noteDebounceRef.current) clearTimeout(noteDebounceRef.current);
      noteAbortRef.current?.abort();
    };
  }, []);

  const showResult = alreadyAnswered && !isRetrying;
  const lastAnswer = question.userState.lastAnswer;
  const officialAnswer = question.officialAnswer;

  const persistPersonalNote = React.useCallback(
    async (valueToSave: string, version: number) => {
      noteAbortRef.current?.abort();
      const controller = new AbortController();
      noteAbortRef.current = controller;
      setNoteSaveState('saving');

      try {
        const res = await fetch(`/api/study-notebooks/${notebookId}/question-state`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            questionId: question.questionId,
            personalNote: valueToSave.length > 0 ? valueToSave : null,
          }),
          signal: controller.signal,
        });

        const json = (await res.json().catch(() => null)) as { ok?: boolean } | null;
        if (noteVersionRef.current !== version) return;

        if (!res.ok || !json?.ok) {
          setNoteSaveState('error');
          return;
        }

        setNoteSaveState('saved');
        onQuestionPatched(question.position, {
          userState: {
            ...question.userState,
            personalNote: valueToSave.length > 0 ? valueToSave : null,
          },
        });
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        if (noteVersionRef.current === version) setNoteSaveState('error');
      }
    },
    [notebookId, onQuestionPatched, question.position, question.questionId, question.userState],
  );

  const handleNoteChange = (nextValue: string) => {
    setNoteDraft(nextValue);
    noteVersionRef.current += 1;
    const version = noteVersionRef.current;
    if (noteDebounceRef.current) clearTimeout(noteDebounceRef.current);
    setNoteSaveState('saving');
    noteDebounceRef.current = setTimeout(() => {
      void persistPersonalNote(nextValue, version);
    }, 600);
  };

  const handleSaveNoteNow = () => {
    if (noteDebounceRef.current) clearTimeout(noteDebounceRef.current);
    noteVersionRef.current += 1;
    void persistPersonalNote(noteDraft, noteVersionRef.current);
  };

  const handleConfirmAnswer = React.useCallback(async () => {
    if (!selectedOption || submittingAnswer || (alreadyAnswered && !isRetrying)) return;
    const res = await onSubmitAnswer(question, selectedOption);
    if (res) {
      setIsRetrying(false);
      setSelectedOption(null);
    }
  }, [alreadyAnswered, isRetrying, onSubmitAnswer, question, selectedOption, submittingAnswer]);

  // Atalhos de teclado: Setas para navegar, Enter para responder
  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }

      if (event.key === 'ArrowLeft' && canGoPrev) {
        event.preventDefault();
        onNavigate(question.position - 1);
      } else if (event.key === 'ArrowRight' && canGoNext) {
        event.preventDefault();
        onNavigate(question.position + 1);
      } else if (
        event.key === 'Enter' &&
        selectedOption &&
        !submittingAnswer &&
        (!alreadyAnswered || isRetrying)
      ) {
        event.preventDefault();
        void handleConfirmAnswer();
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    alreadyAnswered,
    canGoNext,
    canGoPrev,
    handleConfirmAnswer,
    isRetrying,
    onNavigate,
    question.position,
    selectedOption,
    submittingAnswer,
  ]);

  const handleGenerateAiCommentary = async () => {
    if (aiLoading) return;
    setAiLoading(true);
    setAiError(null);

    try {
      const res = await fetch(`/api/study-notebooks/${notebookId}/ai-commentary`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ questionId: question.questionId }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: AiCommentaryResponseDto;
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.ok || !json.data) {
        setAiError(
          json?.error?.message ?? 'Não foi possível gerar o comentário com IA no momento.',
        );
        return;
      }

      setAiCachedBadge(json.data.cached);
      setAiModelLabel(json.data.modelUsed);
      onQuestionPatched(question.position, {
        aiCommentary: json.data.commentary,
      });
    } catch {
      setAiError('Falha de conexão ao solicitar comentário por IA.');
    } finally {
      setAiLoading(false);
    }
  };

  const metadataBadges = [
    question.board,
    question.institution,
    question.contestName,
    question.positionName,
    question.examYear ? String(question.examYear) : null,
  ].filter((v): v is string => Boolean(v && v.trim()));

  return (
    <article
      aria-label={`Questão ${question.position + 1} de ${totalQuestions}`}
      className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm"
    >
      {/* Cabecalho da Questao */}
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-[var(--radius-sm)] bg-[var(--brand-primary-soft)] px-2.5 py-1 text-xs font-bold text-[var(--brand-primary)] tabular-nums">
              Questão {question.position + 1} de {totalQuestions}
            </span>

            {question.isVoid ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-void-border)] bg-[var(--status-void-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--status-void-fg)]">
                <Ban className="h-3 w-3" aria-hidden="true" />
                Anulada
              </span>
            ) : null}

            {question.isOutdated ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-pending-border)] bg-[var(--status-pending-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--status-pending-fg)]">
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                Desatualizada
              </span>
            ) : null}

            {question.subjectName ? (
              <span className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                {question.subjectName}
                {question.topicPath ? ` • ${question.topicPath}` : ''}
              </span>
            ) : null}
          </div>

          {metadataBadges.length > 0 ? (
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {metadataBadges.join(' • ')}
            </p>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => void onToggleFavorite(question.questionId, !question.userState.isFavorite)}
          disabled={favoritePending}
          aria-pressed={question.userState.isFavorite}
          aria-label={
            question.userState.isFavorite
              ? 'Remover questão das favoritas'
              : 'Marcar questão como favorita'
          }
          className={cn(
            'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--radius-md)] border px-3 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none',
            question.userState.isFavorite
              ? 'border-amber-400/50 bg-amber-500/10 text-amber-600 dark:text-amber-400'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
          )}
        >
          <Star
            className={cn(
              'h-4 w-4',
              question.userState.isFavorite && 'fill-amber-400 text-amber-500',
            )}
            aria-hidden="true"
          />
          <span className="hidden sm:inline">
            {question.userState.isFavorite ? 'Favorita' : 'Favoritar'}
          </span>
        </button>
      </header>

      <div className="space-y-5 p-5 sm:p-6">
        {/* Texto Associado */}
        {question.materials.length > 0 ? (
          <div className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]">
            <button
              type="button"
              onClick={() => setShowMaterials((v) => !v)}
              aria-expanded={showMaterials}
              className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface)]/60 focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
            >
              <span className="inline-flex items-center gap-2">
                <BookOpenText className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
                Texto associado ({question.materials.length})
              </span>
              {showMaterials ? (
                <ChevronUp className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
              )}
            </button>
            {showMaterials ? (
              <div className="space-y-3 border-t border-[var(--border-subtle)] px-4 py-3.5 text-sm leading-relaxed text-[var(--text-secondary)]">
                {question.materials.map((mat) => (
                  <div key={mat.id} className="space-y-1">
                    {mat.title ? (
                      <p className="text-xs font-semibold text-[var(--text-primary)]">{mat.title}</p>
                    ) : null}
                    <p className="whitespace-pre-line">{mat.content}</p>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Enunciado */}
        <div className="max-w-3xl text-[15px] leading-relaxed whitespace-pre-line text-[var(--text-primary)] sm:text-base">
          {question.statement}
        </div>

        {/* Alternativas + Tesourinha */}
        <div className="space-y-2.5" role="radiogroup" aria-label="Alternativas da questão">
          {question.options.map((opt) => {
            const optionKey = opt.key.trim().toUpperCase();
            const isStruck = strikethroughKeys.includes(optionKey);
            const isSelected = selectedOption === optionKey;
            const isOfficial = showResult && !question.isVoid && officialAnswer === optionKey;
            const isUserWrongChoice =
              showResult &&
              !question.isVoid &&
              lastAnswer === optionKey &&
              officialAnswer !== optionKey;
            const isUserRightChoice =
              showResult &&
              !question.isVoid &&
              lastAnswer === optionKey &&
              officialAnswer === optionKey;

            const cardClass = isOfficial || isUserRightChoice
              ? 'border-[var(--status-correct-border)] bg-[var(--status-correct-bg)]'
              : isUserWrongChoice
                ? 'border-[var(--status-incorrect-border)] bg-[var(--status-incorrect-bg)]'
                : isSelected
                  ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] ring-1 ring-[var(--brand-primary)]/40'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]';

            const badgeClass = isOfficial || isUserRightChoice
              ? 'border-[var(--status-correct-border)] bg-[var(--status-correct-fg)] text-white'
              : isUserWrongChoice
                ? 'border-[var(--status-incorrect-border)] bg-[var(--status-incorrect-fg)] text-white'
                : isSelected
                  ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                  : 'border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] text-[var(--text-primary)]';

            return (
              <div
                key={optionKey}
                className={cn(
                  'group flex items-stretch gap-2 rounded-[var(--radius-md)] border p-2 transition-colors',
                  cardClass,
                  isStruck && !showResult && 'opacity-60',
                )}
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  disabled={showResult || submittingAnswer}
                  onClick={() => setSelectedOption(optionKey)}
                  className="flex min-w-0 flex-1 items-start gap-3 rounded-[var(--radius-sm)] px-2 py-1.5 text-left focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none disabled:cursor-default"
                >
                  <span
                    className={cn(
                      'mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-bold tabular-nums transition-colors',
                      badgeClass,
                    )}
                  >
                    {optionKey}
                  </span>
                  <span
                    className={cn(
                      'min-w-0 flex-1 pt-0.5 text-sm leading-relaxed text-[var(--text-primary)]',
                      isStruck && !showResult && 'line-through decoration-2',
                    )}
                  >
                    {opt.text || formatOptionDisplayKey(optionKey, question.questionType)}
                  </span>
                  {isOfficial || isUserRightChoice ? (
                    <CheckCircle2
                      className="mt-1 h-4 w-4 shrink-0 text-[var(--status-correct-fg)]"
                      aria-hidden="true"
                    />
                  ) : isUserWrongChoice ? (
                    <XCircle
                      className="mt-1 h-4 w-4 shrink-0 text-[var(--status-incorrect-fg)]"
                      aria-hidden="true"
                    />
                  ) : null}
                </button>

                {!showResult ? (
                  <button
                    type="button"
                    onClick={() => onToggleStrike(optionKey)}
                    aria-pressed={isStruck}
                    aria-label={
                      isStruck
                        ? `Desriscar alternativa ${optionKey}`
                        : `Riscar alternativa ${optionKey}`
                    }
                    title={isStruck ? 'Restaurar alternativa' : 'Riscar alternativa (tesourinha)'}
                    className={cn(
                      'inline-flex h-9 w-9 shrink-0 items-center justify-center self-center rounded-[var(--radius-sm)] border transition-colors focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none',
                      isStruck
                        ? 'border-[var(--status-pending-border)] bg-[var(--status-pending-bg)] text-[var(--status-pending-fg)]'
                        : 'border-transparent text-[var(--text-muted)] hover:border-[var(--border-subtle)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]',
                    )}
                  >
                    <Scissors className="h-4 w-4" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>

        {/* Erro de rede ao responder */}
        {answerError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--status-incorrect-border)] bg-[var(--status-incorrect-bg)] p-3 text-xs text-[var(--status-incorrect-fg)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{answerError}</span>
          </div>
        ) : null}

        {/* Banner de Feedback */}
        {showResult ? (
          question.isVoid ? (
            <div
              role="status"
              className="flex items-center gap-2.5 rounded-[var(--radius-md)] border border-[var(--status-void-border)] bg-[var(--status-void-bg)] px-4 py-3 text-sm font-medium text-[var(--status-void-fg)]"
            >
              <Ban className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Questão anulada pela banca.</span>
            </div>
          ) : question.userState.lastIsCorrect ? (
            <div
              role="status"
              className="flex items-center gap-2.5 rounded-[var(--radius-md)] border border-[var(--status-correct-border)] bg-[var(--status-correct-bg)] px-4 py-3 text-sm font-medium text-[var(--status-correct-fg)]"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Você acertou! Gabarito oficial:{' '}
                <strong>
                  {officialAnswer
                    ? formatOptionDisplayKey(officialAnswer, question.questionType)
                    : '—'}
                </strong>
              </span>
            </div>
          ) : (
            <div
              role="status"
              className="flex items-center gap-2.5 rounded-[var(--radius-md)] border border-[var(--status-incorrect-border)] bg-[var(--status-incorrect-bg)] px-4 py-3 text-sm font-medium text-[var(--status-incorrect-fg)]"
            >
              <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Você errou. Sua resposta:{' '}
                <strong>
                  {lastAnswer ? formatOptionDisplayKey(lastAnswer, question.questionType) : '—'}
                </strong>{' '}
                • Gabarito oficial:{' '}
                <strong>
                  {officialAnswer
                    ? formatOptionDisplayKey(officialAnswer, question.questionType)
                    : '—'}
                </strong>
              </span>
            </div>
          )
        ) : null}

        {/* Barra de acoes e navegacao */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
          <div className="flex items-center gap-2">
            {!showResult ? (
              <LoadingButton
                type="button"
                variant="primary"
                disabled={!selectedOption}
                loading={submittingAnswer}
                loadingText="Confirmando..."
                onClick={() => void handleConfirmAnswer()}
              >
                Responder
              </LoadingButton>
            ) : !question.isVoid ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setIsRetrying(true);
                  setSelectedOption(null);
                }}
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Responder novamente
              </Button>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={!canGoPrev}
              onClick={() => onNavigate(question.position - 1)}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              Anterior
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={!canGoNext}
              onClick={() => onNavigate(question.position + 1)}
            >
              Próxima
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>

        {/* Abas colapsaveis: Comentario (IA) e Minha anotacao */}
        <div className="border-t border-[var(--border-subtle)] pt-4">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                setActiveTab((prev) => (prev === 'AI_COMMENTARY' ? null : 'AI_COMMENTARY'))
              }
              aria-expanded={activeTab === 'AI_COMMENTARY'}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none',
                activeTab === 'AI_COMMENTARY'
                  ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Comentário (IA)
              {question.aiCommentary ? (
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-correct-fg)]" />
              ) : null}
            </button>

            <button
              type="button"
              onClick={() =>
                setActiveTab((prev) => (prev === 'PERSONAL_NOTE' ? null : 'PERSONAL_NOTE'))
              }
              aria-expanded={activeTab === 'PERSONAL_NOTE'}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none',
                activeTab === 'PERSONAL_NOTE'
                  ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              <StickyNote className="h-3.5 w-3.5" aria-hidden="true" />
              Minha anotação
              {noteDraft.trim().length > 0 ? (
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--brand-primary)]" />
              ) : null}
            </button>
          </div>

          {activeTab === 'AI_COMMENTARY' ? (
            <div className="mt-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-4">
              {question.aiCommentary ? (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-correct-border)] bg-[var(--status-correct-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--status-correct-fg)]">
                      <Sparkles className="h-3 w-3" aria-hidden="true" />
                      {aiCachedBadge ? 'Comentário em cache (0 tokens)' : 'Gerado agora por IA'}
                    </span>
                    {aiModelLabel ? (
                      <span className="text-[11px] text-[var(--text-muted)]">{aiModelLabel}</span>
                    ) : null}
                  </div>
                  <div className="text-sm leading-relaxed whitespace-pre-line text-[var(--text-primary)]">
                    {question.aiCommentary}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    Gere uma explicação didática sob demanda com IA. Depois de gerado, o comentário
                    fica salvo para reutilização sem custo adicional.
                  </p>
                  {aiError ? (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-[var(--radius-sm)] border border-[var(--status-pending-border)] bg-[var(--status-pending-bg)] p-2.5 text-xs text-[var(--status-pending-fg)]"
                    >
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{aiError}</span>
                    </div>
                  ) : null}
                  <LoadingButton
                    type="button"
                    variant="secondary"
                    loading={aiLoading}
                    loadingText="Gerando comentário..."
                    onClick={() => void handleGenerateAiCommentary()}
                  >
                    <Sparkles className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
                    Gerar comentário com IA
                  </LoadingButton>
                </div>
              )}
            </div>
          ) : null}

          {activeTab === 'PERSONAL_NOTE' ? (
            <div className="mt-3 space-y-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-4">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={`note-${question.questionId}`}
                  className="text-xs font-semibold text-[var(--text-primary)]"
                >
                  Anotação pessoal (privada)
                </label>
                <span className="text-[11px] text-[var(--text-muted)]" aria-live="polite">
                  {noteSaveState === 'saving'
                    ? 'Salvando...'
                    : noteSaveState === 'saved'
                      ? 'Salvo'
                      : noteSaveState === 'error'
                        ? 'Erro ao salvar'
                        : 'Auto-save ativo'}
                </span>
              </div>
              <textarea
                id={`note-${question.questionId}`}
                value={noteDraft}
                onChange={(e) => handleNoteChange(e.target.value)}
                rows={4}
                maxLength={10_000}
                placeholder="Registre macetes, artigos de lei, dúvidas ou pontos de revisão..."
                className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
              />
              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={noteSaveState === 'saving'}
                  onClick={handleSaveNoteNow}
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  Salvar anotação
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </article>
  );
}

export function StudyPlayerWorkspace({ initialData }: StudyPlayerWorkspaceProps) {
  const { notebook, folders } = initialData;
  const [items, setItems] = React.useState<PlayerIndexItemDto[]>(initialData.items);
  const [currentIndex, setCurrentIndex] = React.useState(initialData.currentIndex);
  const [activeQuestion, setActiveQuestion] = React.useState<PlayerQuestionDto | null>(
    initialData.initialQuestion,
  );
  const [loadingPosition, setLoadingPosition] = React.useState<number | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [indexFilter, setIndexFilter] = React.useState<IndexFilterMode>('ALL');
  const [mobileIndexOpen, setMobileIndexOpen] = React.useState(false);

  const [favoritePending, setFavoritePending] = React.useState(false);
  const [submittingAnswer, setSubmittingAnswer] = React.useState(false);
  const [answerError, setAnswerError] = React.useState<string | null>(null);

  const [strikeMap, setStrikeMap] = React.useState<Record<string, string[]>>({});
  const [summaryOpen, setSummaryOpen] = React.useState(false);
  const [wrongModalOpen, setWrongModalOpen] = React.useState(false);

  const questionCacheRef = React.useRef<Map<number, PlayerQuestionDto>>(new Map());
  const inFlightNavAbortRef = React.useRef<AbortController | null>(null);
  const progressTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    if (initialData.initialQuestion) {
      questionCacheRef.current.set(
        initialData.initialQuestion.position,
        initialData.initialQuestion,
      );
    }
    return () => {
      inFlightNavAbortRef.current?.abort();
      if (progressTimerRef.current) clearTimeout(progressTimerRef.current);
    };
  }, [initialData.initialQuestion]);

  const stats = React.useMemo(() => {
    let correct = 0;
    let incorrect = 0;
    let voidCount = 0;
    let favorites = 0;
    for (const item of items) {
      if (item.status === 'CORRECT') correct += 1;
      else if (item.status === 'INCORRECT') incorrect += 1;
      else if (item.status === 'VOID') voidCount += 1;
      if (item.isFavorite) favorites += 1;
    }
    const solvedValid = correct + incorrect;
    const completed = solvedValid + voidCount;
    const progressPct = items.length > 0 ? Math.round((completed / items.length) * 100) : 0;
    return {
      total: items.length,
      correct,
      incorrect,
      voidCount,
      favorites,
      solvedValid,
      completed,
      progressPct,
      accuracyPct: computeAccuracyPct(correct, solvedValid),
    };
  }, [items]);

  const persistProgressDebounced = React.useCallback(
    (nextIndex: number) => {
      if (progressTimerRef.current) clearTimeout(progressTimerRef.current);
      progressTimerRef.current = setTimeout(() => {
        void fetch(`/api/study-notebooks/${notebook.id}/progress`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ currentIndex: nextIndex }),
        }).catch(() => undefined);
      }, 350);
    },
    [notebook.id],
  );

  const prefetchPosition = React.useCallback(
    (pos: number) => {
      if (pos < 0 || pos >= items.length || questionCacheRef.current.has(pos)) return;
      void fetch(`/api/study-notebooks/${notebook.id}/question/${pos}`, { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((json: { ok?: boolean; data?: { question?: PlayerQuestionDto } } | null) => {
          if (json?.ok && json.data?.question) {
            questionCacheRef.current.set(pos, json.data.question);
          }
        })
        .catch(() => undefined);
    },
    [items.length, notebook.id],
  );

  const handleNavigate = React.useCallback(
    (nextPosition: number) => {
      if (nextPosition < 0 || nextPosition >= items.length) return;
      setAnswerError(null);
      setLoadError(null);
      setMobileIndexOpen(false);
      setCurrentIndex(nextPosition);
      persistProgressDebounced(nextPosition);

      const cached = questionCacheRef.current.get(nextPosition);
      if (cached) {
        inFlightNavAbortRef.current?.abort();
        setLoadingPosition(null);
        setActiveQuestion(cached);
        prefetchPosition(nextPosition + 1);
        prefetchPosition(nextPosition - 1);
        return;
      }

      inFlightNavAbortRef.current?.abort();
      const controller = new AbortController();
      inFlightNavAbortRef.current = controller;
      setLoadingPosition(nextPosition);

      void fetch(`/api/study-notebooks/${notebook.id}/question/${nextPosition}`, {
        cache: 'no-store',
        signal: controller.signal,
      })
        .then(async (res) => {
          const json = (await res.json().catch(() => null)) as {
            ok?: boolean;
            data?: { question?: PlayerQuestionDto };
            error?: { message?: string };
          } | null;
          if (controller.signal.aborted) return;

          if (!res.ok || !json?.ok || !json.data?.question) {
            setLoadError(json?.error?.message ?? 'Não foi possível carregar esta questão.');
            setLoadingPosition(null);
            return;
          }

          questionCacheRef.current.set(nextPosition, json.data.question);
          setActiveQuestion(json.data.question);
          setLoadingPosition(null);
          prefetchPosition(nextPosition + 1);
          prefetchPosition(nextPosition - 1);
        })
        .catch((err: unknown) => {
          if (err instanceof Error && err.name === 'AbortError') return;
          setLoadError('Falha de conexão ao carregar a questão.');
          setLoadingPosition(null);
        });
    },
    [items.length, notebook.id, persistProgressDebounced, prefetchPosition],
  );

  // Pre-busca leve da proxima questao apos hidratacao
  React.useEffect(() => {
    prefetchPosition(initialData.currentIndex + 1);
    prefetchPosition(initialData.currentIndex - 1);
  }, [initialData.currentIndex, prefetchPosition]);

  const handleQuestionPatched = React.useCallback(
    (position: number, patch: Partial<PlayerQuestionDto>) => {
      const existing = questionCacheRef.current.get(position);
      if (existing) {
        const updated = { ...existing, ...patch };
        questionCacheRef.current.set(position, updated);
        setActiveQuestion((curr) => (curr?.position === position ? updated : curr));
      }
    },
    [],
  );

  const handleToggleStrike = React.useCallback(
    (optionKey: string) => {
      if (!activeQuestion) return;
      const qid = activeQuestion.questionId;
      setStrikeMap((prev) => {
        const current = prev[qid] ?? [];
        const exists = current.includes(optionKey);
        return {
          ...prev,
          [qid]: exists ? current.filter((k) => k !== optionKey) : [...current, optionKey],
        };
      });
    },
    [activeQuestion],
  );

  // Optimistic UI (< 16ms) para Favoritar com rollback seguro
  const handleToggleFavorite = React.useCallback(
    async (questionId: string, nextValue: boolean) => {
      const prevItems = items;
      const prevActive = activeQuestion;

      setItems((curr) =>
        curr.map((item) =>
          item.questionId === questionId ? { ...item, isFavorite: nextValue } : item,
        ),
      );
      if (activeQuestion?.questionId === questionId) {
        const optimisticQuestion = {
          ...activeQuestion,
          userState: { ...activeQuestion.userState, isFavorite: nextValue },
        };
        questionCacheRef.current.set(activeQuestion.position, optimisticQuestion);
        setActiveQuestion(optimisticQuestion);
      }

      setFavoritePending(true);
      try {
        const res = await fetch(`/api/study-notebooks/${notebook.id}/question-state`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ questionId, isFavorite: nextValue }),
        });
        const json = (await res.json().catch(() => null)) as { ok?: boolean } | null;
        if (!res.ok || !json?.ok) {
          throw new Error('Falha ao favoritar');
        }
      } catch {
        setItems(prevItems);
        if (prevActive) {
          questionCacheRef.current.set(prevActive.position, prevActive);
          setActiveQuestion(prevActive);
        }
      } finally {
        setFavoritePending(false);
      }
    },
    [activeQuestion, items, notebook.id],
  );

  const handleSubmitAnswer = React.useCallback(
    async (
      question: PlayerQuestionDto,
      selectedAnswer: string,
    ): Promise<SubmitAnswerResponseDto | null> => {
      setSubmittingAnswer(true);
      setAnswerError(null);

      try {
        const res = await fetch(`/api/study-notebooks/${notebook.id}/answer`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            questionId: question.questionId,
            position: question.position,
            selectedAnswer,
          }),
        });

        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          data?: SubmitAnswerResponseDto;
          error?: { message?: string };
        } | null;

        if (!res.ok || !json?.ok || !json.data) {
          setAnswerError(json?.error?.message ?? 'Não foi possível registrar sua resposta.');
          return null;
        }

        const payload = json.data;
        const updatedQuestion: PlayerQuestionDto = {
          ...question,
          isVoid: payload.isAnnulled,
          officialAnswer: payload.officialAnswer,
          userState: payload.userState,
        };
        questionCacheRef.current.set(question.position, updatedQuestion);
        setActiveQuestion((curr) => (curr?.position === question.position ? updatedQuestion : curr));
        setItems((curr) =>
          curr.map((item) =>
            item.questionId === question.questionId ? { ...item, status: payload.status } : item,
          ),
        );
        return payload;
      } catch {
        setAnswerError('Falha de conexão ao registrar resposta. Tente novamente.');
        return null;
      } finally {
        setSubmittingAnswer(false);
      }
    },
    [notebook.id],
  );

  if (items.length === 0) {
    return (
      <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-8 sm:px-6">
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center">
          <h1 className="text-lg font-semibold text-[var(--text-primary)]">{notebook.name}</h1>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            Este caderno ainda não possui questões.
          </p>
          <div className="mt-5">
            <Link href={`/questoes/pastas/${notebook.folderId}`}>
              <Button variant="secondary">Voltar para a pasta</Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-6 sm:px-6">
      {/* Breadcrumb e Cabecalho */}
      <div className="space-y-3">
        <nav aria-label="Navegação estrutural" className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-secondary)]">
          <Link href="/questoes" className="hover:text-[var(--text-primary)]">
            Questões
          </Link>
          <span aria-hidden="true">›</span>
          <Link href="/questoes" className="hover:text-[var(--text-primary)]">
            Minhas pastas
          </Link>
          <span aria-hidden="true">›</span>
          <Link
            href={`/questoes/pastas/${notebook.folderId}`}
            className="max-w-[180px] truncate hover:text-[var(--text-primary)]"
          >
            {notebook.folderName}
          </Link>
          <span aria-hidden="true">›</span>
          <span className="max-w-[240px] truncate font-medium text-[var(--text-primary)]">
            {notebook.name}
          </span>
        </nav>

        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold tracking-tight text-[var(--text-primary)] sm:text-xl">
                {notebook.name}
              </h1>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)]">
                <span className="tabular-nums">
                  <strong className="font-semibold text-[var(--text-primary)]">
                    {stats.solvedValid}
                  </strong>
                  /{stats.total} resolvidas
                </span>
                {stats.voidCount > 0 ? (
                  <span className="inline-flex items-center gap-1 font-medium text-[var(--status-void-fg)] tabular-nums">
                    <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                    {stats.voidCount} {stats.voidCount === 1 ? 'anulada' : 'anuladas'}
                  </span>
                ) : null}
                <span className="inline-flex items-center gap-1 font-medium text-[var(--status-correct-fg)] tabular-nums">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {stats.correct} {stats.correct === 1 ? 'acerto' : 'acertos'}
                </span>
                <span className="inline-flex items-center gap-1 font-medium text-[var(--status-incorrect-fg)] tabular-nums">
                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  {stats.incorrect} {stats.incorrect === 1 ? 'erro' : 'erros'}
                </span>
                <span className="tabular-nums">
                  Aproveitamento:{' '}
                  <strong className="font-semibold text-[var(--text-primary)]">
                    {formatAccuracyPct(stats.accuracyPct)}
                  </strong>
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {stats.incorrect > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setWrongModalOpen(true)}
                >
                  <ListX className="h-4 w-4" aria-hidden="true" />
                  Só com as erradas ({stats.incorrect})
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setSummaryOpen(true)}
              >
                <BarChart3 className="h-4 w-4" aria-hidden="true" />
                Resumo
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="lg:hidden"
                aria-expanded={mobileIndexOpen}
                onClick={() => setMobileIndexOpen((v) => !v)}
              >
                <Grid2x2 className="h-4 w-4" aria-hidden="true" />
                Índice ({currentIndex + 1}/{stats.total})
              </Button>
            </div>
          </div>

          <div
            className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--bg-surface-subtle)]"
            role="progressbar"
            aria-valuenow={stats.progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Progresso de resolução do caderno"
          >
            <div
              className="h-full rounded-full bg-[var(--brand-primary)] transition-all duration-300"
              style={{ width: `${stats.progressPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Indice mobile expansivel */}
      {mobileIndexOpen ? (
        <div className="lg:hidden">
          <QuestionIndexGrid
            items={items}
            currentIndex={currentIndex}
            filter={indexFilter}
            onFilterChange={setIndexFilter}
            onSelect={handleNavigate}
          />
        </div>
      ) : null}

      {/* Grid principal: Questao + Indice Lateral */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_290px]">
        <div className="min-w-0">
          {loadError ? (
            <div
              role="alert"
              className="flex flex-col items-start gap-3 rounded-[var(--radius-lg)] border border-[var(--status-incorrect-border)] bg-[var(--status-incorrect-bg)] p-6 text-sm text-[var(--status-incorrect-fg)]"
            >
              <div className="flex items-center gap-2 font-semibold">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{loadError}</span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => handleNavigate(currentIndex)}
              >
                Tentar novamente
              </Button>
            </div>
          ) : loadingPosition !== null || !activeQuestion ? (
            <div className="flex min-h-[340px] flex-col items-center justify-center gap-2 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-sm text-[var(--text-secondary)]">
              <Loader2
                className="h-5 w-5 animate-spin text-[var(--brand-primary)]"
                aria-hidden="true"
              />
              <span>Carregando questão {currentIndex + 1}...</span>
            </div>
          ) : (
            <QuestionCardEditor
              key={activeQuestion.questionId}
              notebookId={notebook.id}
              totalQuestions={stats.total}
              question={activeQuestion}
              strikethroughKeys={strikeMap[activeQuestion.questionId] ?? []}
              onToggleStrike={handleToggleStrike}
              onToggleFavorite={handleToggleFavorite}
              favoritePending={favoritePending}
              onSubmitAnswer={handleSubmitAnswer}
              submittingAnswer={submittingAnswer}
              answerError={answerError}
              onQuestionPatched={handleQuestionPatched}
              onNavigate={handleNavigate}
              canGoPrev={currentIndex > 0}
              canGoNext={currentIndex < stats.total - 1}
            />
          )}
        </div>

        <div className="hidden lg:block">
          <div className="sticky top-20">
            <QuestionIndexGrid
              items={items}
              currentIndex={currentIndex}
              filter={indexFilter}
              onFilterChange={setIndexFilter}
              onSelect={handleNavigate}
            />
          </div>
        </div>
      </div>

      {/* Modais sob demanda (next/dynamic) */}
      <NotebookSummaryModal
        open={summaryOpen}
        notebookId={notebook.id}
        notebookName={notebook.name}
        onClose={() => setSummaryOpen(false)}
        onOpenWrongModal={() => setWrongModalOpen(true)}
      />

      <WrongQuestionsModal
        open={wrongModalOpen}
        notebookId={notebook.id}
        notebookName={notebook.name}
        defaultFolderId={notebook.folderId}
        folders={folders}
        wrongCount={stats.incorrect}
        onClose={() => setWrongModalOpen(false)}
      />
    </div>
  );
}
