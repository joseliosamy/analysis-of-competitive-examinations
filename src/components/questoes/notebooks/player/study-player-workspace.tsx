'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Ban,
  BookMarked,
  Check,
  CheckCircle2,
  GraduationCap,
  Link2,
  Loader2,
  MessagesSquare,
  MinusCircle,
  MoreVertical,
  Pencil,
  PieChart,
  PlusCircle,
  RotateCcw,
  Save,
  Scissors,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Star,
  X,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LoadingButton } from '@/components/ui/loading-button';
import {
  buildQuestionShortPath,
  encodeQuestionShortCode,
} from '@/lib/question-short-link';
import { cn } from '@/lib/utils';
import {
  QuestionImageGallery,
  splitQuestionMaterials,
} from './question-image-gallery';
import {
  formatOptionDisplayKey,
  formatUniqueQuestionCode,
  type AiCommentaryResponseDto,
  type NotebookPlayerBootstrapDto,
  type PlayerIndexItemDto,
  type PlayerQuestionDto,
  type SubmitAnswerResponseDto,
} from './player-types';
import { QuestionIndexGrid, type IndexFilterMode } from './question-index-grid';
import { QuestionCommentsPanel } from './question-comments-panel';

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

type OnDemandPanel = 'AI_COMMENTARY' | 'INDEX' | 'COMMUNITY_COMMENTS' | 'PRIVATE_NOTES' | null;

function PrismCompactLogo() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="h-5 w-5">
      <path
        d="M12 3L21 19H3L12 3Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M12 3V19" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.65" />
      <path d="M7.5 11L16.5 19" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.45" />
    </svg>
  );
}

function JumpToSquareIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="h-4 w-4">
      <path
        d="M2.5 10H10.5M10.5 10L7.5 7M10.5 10L7.5 13"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="12.5"
        y="6.5"
        width="5"
        height="7"
        rx="1"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  );
}

const SQUARE_TOOL_BTN =
  'inline-flex h-8 w-8 items-center justify-center rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none';

const HEADER_ICON_BTN =
  'relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-transparent transition-colors focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50';

function buildOriginLine(question: PlayerQuestionDto): string {
  const parts: string[] = [];
  if (question.board?.trim()) parts.push(question.board.trim().toUpperCase());
  if (question.examYear) parts.push(String(question.examYear));

  const role = question.positionName?.trim() || question.contestName?.trim() || '';
  const inst = question.institution?.trim() || '';
  if (role && inst) {
    parts.push(`${role} (${inst})`);
  } else if (role) {
    parts.push(role);
  } else if (inst) {
    parts.push(inst);
  }
  return parts.join(' - ');
}

interface QuestionCardEditorProps {
  notebookId: string;
  folderId: string;
  totalQuestions: number;
  question: PlayerQuestionDto;
  items: PlayerIndexItemDto[];
  currentIndex: number;
  indexFilter: IndexFilterMode;
  onIndexFilterChange: (next: IndexFilterMode) => void;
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
  onNavigateRandom: () => void;
  onOpenSummary: () => void;
  canGoPrev: boolean;
  canGoNext: boolean;
  canGoRandom: boolean;
  initialPanel?: OnDemandPanel;
}

function QuestionCardEditor({
  notebookId,
  folderId,
  totalQuestions,
  question,
  items,
  currentIndex,
  indexFilter,
  onIndexFilterChange,
  strikethroughKeys,
  onToggleStrike,
  onToggleFavorite,
  favoritePending,
  onSubmitAnswer,
  submittingAnswer,
  answerError,
  onQuestionPatched,
  onNavigate,
  onNavigateRandom,
  onOpenSummary,
  canGoPrev,
  canGoNext,
  canGoRandom,
  initialPanel = null,
}: QuestionCardEditorProps) {
  const alreadyAnswered = question.userState.attemptsCount > 0 || question.isVoid;
  const [selectedOption, setSelectedOption] = React.useState<string | null>(null);
  const [isRetrying, setIsRetrying] = React.useState(false);
  const [showMaterials, setShowMaterials] = React.useState(false);
  const [activePanel, setActivePanel] = React.useState<OnDemandPanel>(initialPanel);
  const [menuOpen, setMenuOpen] = React.useState(false);

  // Comentario IA
  const [aiLoading, setAiLoading] = React.useState(false);
  const [aiError, setAiError] = React.useState<string | null>(null);
  const [aiCachedBadge, setAiCachedBadge] = React.useState(Boolean(question.aiCommentary));
  const [aiModelLabel, setAiModelLabel] = React.useState<string | null>(
    question.aiCommentaryModel ?? null,
  );
  const [aiGeneratedAt, setAiGeneratedAt] = React.useState<string | null>(
    question.aiCommentaryGeneratedAt ?? null,
  );
  const [commentsCount, setCommentsCount] = React.useState<number>(question.commentsCount ?? 0);

  // Anotacao pessoal com auto-save debounce 600ms
  const [noteDraft, setNoteDraft] = React.useState(question.userState.personalNote ?? '');
  const [noteSaveState, setNoteSaveState] = React.useState<'idle' | 'saving' | 'saved' | 'error'>(
    'idle',
  );
  const noteDebounceRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const noteVersionRef = React.useRef(0);
  const noteAbortRef = React.useRef<AbortController | null>(null);
  const noteTextareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const jumpInputRef = React.useRef<HTMLInputElement | null>(null);
  const menuContainerRef = React.useRef<HTMLDivElement | null>(null);
  const copyTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [linkCopied, setLinkCopied] = React.useState(false);

  React.useEffect(() => {
    return () => {
      if (noteDebounceRef.current) clearTimeout(noteDebounceRef.current);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      noteAbortRef.current?.abort();
    };
  }, []);

  React.useEffect(() => {
    if (!menuOpen) return;
    function handleOutside(event: MouseEvent) {
      if (menuContainerRef.current && !menuContainerRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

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
    if (
      !selectedOption ||
      strikethroughKeys.includes(selectedOption) ||
      submittingAnswer ||
      (alreadyAnswered && !isRetrying)
    ) {
      return;
    }
    const res = await onSubmitAnswer(question, selectedOption);
    if (res) {
      setIsRetrying(false);
      setSelectedOption(null);
    }
  }, [
    alreadyAnswered,
    isRetrying,
    onSubmitAnswer,
    question,
    selectedOption,
    strikethroughKeys,
    submittingAnswer,
  ]);

  // Atalhos de teclado: Setas para navegar, Enter para responder, Escape fecha menu/painel
  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (menuOpen) setMenuOpen(false);
        else if (activePanel !== null) setActivePanel(null);
        return;
      }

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
        !strikethroughKeys.includes(selectedOption) &&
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
    activePanel,
    alreadyAnswered,
    canGoNext,
    canGoPrev,
    handleConfirmAnswer,
    isRetrying,
    menuOpen,
    onNavigate,
    question.position,
    selectedOption,
    strikethroughKeys,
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
      setAiGeneratedAt(json.data.generatedAt ?? null);
      onQuestionPatched(question.position, {
        aiCommentary: json.data.commentary,
        aiCommentaryModel: json.data.modelUsed,
        aiCommentaryGeneratedAt: json.data.generatedAt ?? null,
      });
    } catch {
      setAiError('Falha de conexão ao solicitar comentário por IA.');
    } finally {
      setAiLoading(false);
    }
  };

  const openNotesAndFocus = () => {
    setActivePanel('PRIVATE_NOTES');
    requestAnimationFrame(() => {
      noteTextareaRef.current?.focus();
      noteTextareaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const toggleIndexAndFocusJump = () => {
    const opening = activePanel !== 'INDEX';
    setActivePanel(opening ? 'INDEX' : null);
    if (opening) {
      requestAnimationFrame(() => {
        jumpInputRef.current?.focus();
      });
    }
  };

  const handleCopyQuestionLink = async () => {
    if (typeof window === 'undefined') return;
    const shareUrl = `${window.location.origin}${buildQuestionShortPath(
      question.publicId ?? question.questionId,
    )}`;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      try {
        const temp = document.createElement('textarea');
        temp.value = shareUrl;
        temp.setAttribute('readonly', '');
        temp.style.position = 'fixed';
        temp.style.opacity = '0';
        document.body.appendChild(temp);
        temp.select();
        copied = document.execCommand('copy');
        document.body.removeChild(temp);
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setLinkCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setLinkCopied(false), 2000);
    }
  };

  const liveCounts = React.useMemo(() => {
    let correct = 0;
    let incorrect = 0;
    for (const item of items) {
      if (item.status === 'CORRECT') correct += 1;
      else if (item.status === 'INCORRECT') incorrect += 1;
    }
    return {
      resolved: correct + incorrect,
      correct,
      incorrect,
    };
  }, [items]);

  const originLine = buildOriginLine(question);
  const uniqueCode = formatUniqueQuestionCode(question.questionId, question.publicId);

  return (
    <div className="space-y-4">
      {/* CARD PRINCIPAL — PADRAO LIMPO EM 4 FAIXAS */}
      <article
        aria-label={`Questão ${question.position + 1} de ${totalQuestions}`}
        data-testid="study-player-card"
        className="overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] shadow-sm"
      >
        {/* ================================================================ */}
        {/* FAIXA 1 — CABECALHO DA QUESTAO                                   */}
        {/* ================================================================ */}
        <header className="flex flex-col gap-3 border-b border-[var(--border-subtle)] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[var(--brand-primary)] to-indigo-600 text-white shadow-sm">
              <PrismCompactLogo />
            </div>

            <div className="min-w-0 space-y-0.5">
              <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm text-[var(--text-primary)] tabular-nums sm:text-[15px]">
                <span className="font-semibold">
                  Questão {question.position + 1} de {totalQuestions}
                </span>
                <span className="text-xs font-normal text-[var(--text-secondary)]">
                  (
                  <strong className="font-semibold text-[var(--text-primary)]">
                    {liveCounts.resolved}
                  </strong>{' '}
                  {liveCounts.resolved === 1 ? 'Resolvida' : 'Resolvidas'},{' '}
                  <strong className="font-semibold text-emerald-600 dark:text-emerald-400">
                    {liveCounts.correct} {liveCounts.correct === 1 ? 'Acerto' : 'Acertos'}
                  </strong>{' '}
                  e{' '}
                  <strong className="font-semibold text-rose-600 dark:text-rose-400">
                    {liveCounts.incorrect} {liveCounts.incorrect === 1 ? 'Erro' : 'Erros'}
                  </strong>
                  )
                </span>
              </p>
              <p className="truncate text-xs text-[var(--text-secondary)]">
                Matéria:{' '}
                <span className="font-medium text-blue-600 dark:text-blue-400">
                  {question.subjectName ?? 'Geral'}
                </span>
              </p>
              <p className="truncate text-xs text-[var(--text-secondary)]">
                Assunto:{' '}
                <span className="text-blue-600 dark:text-blue-400">
                  {question.topicPath ?? 'Geral'}
                </span>
              </p>
            </div>
          </div>

          {/* Barra compacta de 7 icones com tooltip (sem textos longos) */}
          <div
            className="flex flex-wrap items-center gap-0.5 self-end sm:flex-nowrap sm:self-center"
            role="toolbar"
            aria-label="Ações da questão"
          >
            {/* 1. Comentario IA (chapeu de formatura com brilho) */}
            <button
              type="button"
              onClick={() =>
                setActivePanel((prev) => (prev === 'AI_COMMENTARY' ? null : 'AI_COMMENTARY'))
              }
              aria-pressed={activePanel === 'AI_COMMENTARY'}
              aria-label="Comentário IA"
              title="Comentário IA"
              className={cn(
                HEADER_ICON_BTN,
                activePanel === 'AI_COMMENTARY'
                  ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]'
                  : 'text-slate-700 hover:bg-[var(--bg-surface-subtle)] dark:text-slate-200',
              )}
            >
              <GraduationCap className="h-[19px] w-[19px]" aria-hidden="true" />
              <Sparkles
                className={cn(
                  'absolute top-1 right-1 h-2.5 w-2.5',
                  question.aiCommentary
                    ? 'text-emerald-500'
                    : 'text-slate-400 dark:text-slate-400',
                )}
                aria-hidden="true"
              />
            </button>

            {/* 2. Indice do caderno (caderno/livro) */}
            <button
              type="button"
              onClick={() => setActivePanel((prev) => (prev === 'INDEX' ? null : 'INDEX'))}
              aria-pressed={activePanel === 'INDEX'}
              aria-label="Índice do caderno"
              title="Índice do caderno"
              className={cn(
                HEADER_ICON_BTN,
                activePanel === 'INDEX'
                  ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]'
                  : 'text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10',
              )}
            >
              <BookMarked className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>

            {/* 3. Comentarios da Comunidade (baloes com badge numerico) */}
            <button
              type="button"
              onClick={() =>
                setActivePanel((prev) =>
                  prev === 'COMMUNITY_COMMENTS' ? null : 'COMMUNITY_COMMENTS',
                )
              }
              aria-pressed={activePanel === 'COMMUNITY_COMMENTS'}
              aria-label="Comentários da comunidade"
              title="Comentários da comunidade"
              className={cn(
                HEADER_ICON_BTN,
                activePanel === 'COMMUNITY_COMMENTS'
                  ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]'
                  : 'text-sky-600 hover:bg-sky-50 dark:text-sky-400 dark:hover:bg-sky-500/10',
              )}
            >
              <MessagesSquare className="h-[18px] w-[18px]" aria-hidden="true" />
              {commentsCount > 0 ? (
                <span className="absolute -right-0.5 -bottom-0.5 inline-flex min-w-[16px] items-center justify-center rounded-sm bg-emerald-600 px-1 text-[10px] leading-4 font-bold text-white tabular-nums">
                  {commentsCount > 99 ? '99+' : commentsCount}
                </span>
              ) : null}
            </button>

            {/* 4. Favoritar (estrela) */}
            <button
              type="button"
              onClick={() =>
                void onToggleFavorite(question.questionId, !question.userState.isFavorite)
              }
              disabled={favoritePending}
              aria-pressed={question.userState.isFavorite}
              aria-label={
                question.userState.isFavorite
                  ? 'Remover questão das favoritas'
                  : 'Favoritar questão'
              }
              title={question.userState.isFavorite ? 'Remover das favoritas' : 'Favoritar'}
              className={cn(
                HEADER_ICON_BTN,
                question.userState.isFavorite
                  ? 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-500/10'
                  : 'text-amber-500/80 hover:bg-amber-50 hover:text-amber-500 dark:text-amber-400/80 dark:hover:bg-amber-500/10',
              )}
            >
              <Star
                className={cn(
                  'h-[18px] w-[18px]',
                  question.userState.isFavorite && 'fill-amber-400 text-amber-500',
                )}
                aria-hidden="true"
              />
            </button>

            {/* 5. Minhas anotacoes privadas (lapis) */}
            <button
              type="button"
              onClick={openNotesAndFocus}
              aria-pressed={activePanel === 'PRIVATE_NOTES'}
              aria-label="Minhas anotações privadas"
              title="Minhas anotações (visível apenas para você)"
              className={cn(
                HEADER_ICON_BTN,
                activePanel === 'PRIVATE_NOTES'
                  ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]'
                  : 'text-purple-600 hover:bg-purple-50 dark:text-purple-400 dark:hover:bg-purple-500/10',
              )}
            >
              <Pencil className="h-[17px] w-[17px]" aria-hidden="true" />
            </button>

            {/* 6. Desempenho / Resumo (grafico de rosca) */}
            <button
              type="button"
              onClick={onOpenSummary}
              aria-label="Resumo e desempenho do caderno"
              title="Desempenho / Resumo"
              className={cn(
                HEADER_ICON_BTN,
                'text-teal-600 hover:bg-teal-50 dark:text-teal-400 dark:hover:bg-teal-500/10',
              )}
            >
              <PieChart className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>

            {/* 7. Menu mais opcoes */}
            <div ref={menuContainerRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label="Mais opções"
                title="Mais opções"
                className={cn(
                  HEADER_ICON_BTN,
                  menuOpen
                    ? 'bg-[var(--bg-surface-subtle)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]',
                )}
              >
                <MoreVertical className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>

              {menuOpen ? (
                <div
                  role="menu"
                  aria-label="Opções adicionais do caderno"
                  className="absolute right-0 z-30 mt-1.5 w-52 overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] py-1 shadow-lg"
                >
                  <Link
                    href={`/questoes/novo-caderno?editNotebookId=${notebookId}`}
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
                    Editar filtros do caderno
                  </Link>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={question.isVoid}
                    onClick={() => {
                      setMenuOpen(false);
                      setIsRetrying(true);
                      setSelectedOption(null);
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
                    Refazer esta questão
                  </button>
                  <Link
                    href={`/questoes/pastas/${folderId}`}
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]"
                  >
                    <ArrowLeft className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
                    Voltar para a pasta
                  </Link>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        {/* ================================================================ */}
        {/* FAIXA 2 — SUB-CABECALHO DE ORIGEM                                */}
        {/* ================================================================ */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-slate-50/90 px-4 py-2.5 sm:px-6 dark:bg-white/[0.03]">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs sm:text-sm">
            <button
              type="button"
              onClick={() => void handleCopyQuestionLink()}
              title="Copiar link desta questão"
              aria-label={`Copiar link da questão ${uniqueCode}`}
              className="relative inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-sm px-1 py-0.5 font-bold text-blue-600 tabular-nums transition-colors hover:bg-blue-500/10 hover:underline focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none dark:text-blue-400"
            >
              {linkCopied ? (
                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              ) : (
                <Link2 className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
              )}
              <span>{uniqueCode}</span>
              {linkCopied ? (
                <span
                  role="status"
                  className="pointer-events-none absolute -top-7 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-md border border-emerald-500/30 bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-emerald-400 shadow-md"
                >
                  Copiado!
                </span>
              ) : null}
            </button>
            {originLine ? (
              <span className="min-w-0 truncate font-semibold text-[var(--text-primary)]">
                {originLine}
              </span>
            ) : null}
            {question.isVoid ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-void-border)] bg-[var(--status-void-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-void-fg)]">
                <Ban className="h-2.5 w-2.5" aria-hidden="true" />
                Anulada
              </span>
            ) : null}
            {question.isOutdated ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-pending-border)] bg-[var(--status-pending-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-pending-fg)]">
                <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
                Desatualizada
              </span>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={!canGoPrev}
              onClick={() => onNavigate(question.position - 1)}
              title="Questão anterior (←)"
              aria-label="Questão anterior"
              className={SQUARE_TOOL_BTN}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={!canGoNext}
              onClick={() => onNavigate(question.position + 1)}
              title="Próxima questão (→)"
              aria-label="Próxima questão"
              className={SQUARE_TOOL_BTN}
            >
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* ================================================================ */}
        {/* FAIXA 3 — CORPO DA QUESTAO (ENUNCIADO E ALTERNATIVAS)            */}
        {/* ================================================================ */}
        <div className="px-4 py-6 sm:px-8 sm:py-7">
          {/* Texto associado (recolhivel) + Figuras/Graficos R2 visiveis acima do enunciado */}
          {(() => {
            const { imageMaterials, textMaterials } = splitQuestionMaterials(question.materials);
            return (
              <>
                {textMaterials.length > 0 ? (
                  <div className="mb-5">
                    <button
                      type="button"
                      onClick={() => setShowMaterials((v) => !v)}
                      aria-expanded={showMaterials}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm py-0.5 text-[14px] font-semibold text-blue-600 transition-colors hover:text-blue-700 hover:underline focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none dark:text-blue-400 dark:hover:text-blue-300"
                    >
                      {showMaterials ? (
                        <MinusCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      ) : (
                        <PlusCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      )}
                      <span>
                        {textMaterials.length === 1
                          ? 'Texto associado'
                          : `Texto associado (${textMaterials.length})`}
                      </span>
                    </button>
                    {showMaterials ? (
                      <div className="mt-2.5 space-y-3 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/70 p-4 text-[14.5px] leading-relaxed text-[var(--text-primary)]/90">
                        {textMaterials.map((mat) => (
                          <div key={mat.id} className="space-y-1.5">
                            {mat.title ? (
                              <p className="text-xs font-semibold text-[var(--text-primary)]">
                                {mat.title}
                              </p>
                            ) : null}
                            <p className="whitespace-pre-line">{mat.content}</p>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {imageMaterials.length > 0 ? (
                  <QuestionImageGallery images={imageMaterials} />
                ) : null}
              </>
            );
          })()}

          {/* Enunciado */}
          <div className="text-[15px] leading-relaxed whitespace-pre-line text-[var(--text-primary)] sm:text-base">
            {question.statement}
          </div>

          {/* Lista de alternativas contiguas com divisor 1px */}
          <div
            role="radiogroup"
            aria-label="Alternativas da questão"
            className="mt-6 border-t border-[var(--border-subtle)]"
          >
            {question.options.map((opt, idx) => {
              const optionKey = opt.key.trim().toUpperCase();
              const isStruck = strikethroughKeys.includes(optionKey);
              const isSelected = selectedOption === optionKey && !isStruck;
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

              const rowBg = isOfficial || isUserRightChoice
                ? 'bg-emerald-50/90 dark:bg-emerald-500/15'
                : isUserWrongChoice
                  ? 'bg-rose-50/90 dark:bg-rose-500/15'
                  : isSelected
                    ? 'bg-blue-50/90 dark:bg-blue-500/15'
                    : idx % 2 === 0
                      ? 'bg-slate-50/70 hover:bg-slate-100/90 dark:bg-white/[0.03] dark:hover:bg-white/[0.06]'
                      : 'bg-[var(--bg-surface-solid)] hover:bg-slate-100/70 dark:bg-transparent dark:hover:bg-white/[0.05]';

              const circleClass = isOfficial || isUserRightChoice
                ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500'
                : isUserWrongChoice
                  ? 'border-rose-600 bg-rose-600 text-white dark:border-rose-500 dark:bg-rose-500'
                  : isSelected
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                    : 'border-slate-300 bg-white text-slate-700 dark:border-white/20 dark:bg-transparent dark:text-slate-200';

              return (
                <div
                  key={optionKey}
                  className={cn(
                    'group flex items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-3 transition-colors sm:px-4',
                    rowBg,
                    isStruck && !showResult && 'opacity-55',
                  )}
                >
                  {/* Tesourinha discreta a esquerda */}
                  {!showResult ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (!isStruck && selectedOption === optionKey) {
                          setSelectedOption(null);
                        }
                        onToggleStrike(optionKey);
                      }}
                      aria-pressed={isStruck}
                      aria-label={
                        isStruck
                          ? `Desriscar alternativa ${optionKey}`
                          : `Riscar alternativa ${optionKey}`
                      }
                      title={isStruck ? 'Restaurar alternativa' : 'Riscar alternativa (tesourinha)'}
                      className={cn(
                        'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm transition-opacity focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none',
                        isStruck
                          ? 'text-[var(--status-pending-fg)] opacity-100'
                          : 'text-[var(--text-muted)] opacity-65 hover:text-[var(--text-primary)] md:opacity-0 md:group-hover:opacity-100',
                      )}
                    >
                      <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  ) : null}

                  <button
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    disabled={showResult || submittingAnswer || isStruck}
                    onClick={() => {
                      if (!isStruck) setSelectedOption(optionKey);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-3.5 text-left focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none disabled:cursor-not-allowed disabled:pointer-events-none"
                  >
                    <span
                      className={cn(
                        'flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums transition-colors',
                        circleClass,
                      )}
                    >
                      {optionKey}
                    </span>
                    <span
                      className={cn(
                        'min-w-0 flex-1 text-sm leading-relaxed text-[var(--text-primary)]',
                        isStruck && !showResult && 'line-through decoration-2',
                      )}
                    >
                      {opt.text || formatOptionDisplayKey(optionKey, question.questionType)}
                    </span>
                    {isOfficial || isUserRightChoice ? (
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        <span className="hidden sm:inline">Gabarito</span>
                      </span>
                    ) : isUserWrongChoice ? (
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-400">
                        <XCircle className="h-4 w-4" aria-hidden="true" />
                        <span className="hidden sm:inline">Sua marcação</span>
                      </span>
                    ) : null}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Erro de rede ao responder */}
          {answerError ? (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-sm border border-[var(--status-incorrect-border)] bg-[var(--status-incorrect-bg)] p-3 text-xs text-[var(--status-incorrect-fg)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{answerError}</span>
            </div>
          ) : null}

          {/* ============================================================== */}
          {/* FAIXA 4 — BARRA DE ACOES INFERIORES (ALINHADA A ESQUERDA)      */}
          {/* ============================================================== */}
          <div className="mt-5 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <LoadingButton
                type="button"
                disabled={
                  showResult ||
                  !selectedOption ||
                  strikethroughKeys.includes(selectedOption)
                }
                loading={submittingAnswer}
                loadingText="RESOLVENDO..."
                onClick={() => void handleConfirmAnswer()}
                className="rounded-sm bg-emerald-500 px-5 py-2.5 text-xs font-semibold tracking-wide text-white uppercase shadow-none transition-colors hover:bg-emerald-600 focus-visible:ring-emerald-500 disabled:cursor-not-allowed disabled:opacity-55"
              >
                RESOLVER QUESTÃO
              </LoadingButton>

              {showResult ? (
                question.isVoid ? (
                  <span
                    role="status"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--status-void-fg)]"
                  >
                    <Ban className="h-4 w-4" aria-hidden="true" />
                    Questão anulada pela banca.
                  </span>
                ) : question.userState.lastIsCorrect ? (
                  <div className="flex flex-wrap items-center gap-2.5 text-xs">
                    <span
                      role="status"
                      className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400"
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      Você acertou! Gabarito:{' '}
                      <strong>
                        {officialAnswer
                          ? formatOptionDisplayKey(officialAnswer, question.questionType)
                          : '—'}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setIsRetrying(true);
                        setSelectedOption(null);
                      }}
                      className="font-medium text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Refazer
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2.5 text-xs">
                    <span
                      role="status"
                      className="inline-flex items-center gap-1.5 font-semibold text-rose-700 dark:text-rose-400"
                    >
                      <XCircle className="h-4 w-4" aria-hidden="true" />
                      Você errou. Gabarito:{' '}
                      <strong>
                        {officialAnswer
                          ? formatOptionDisplayKey(officialAnswer, question.questionType)
                          : '—'}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setIsRetrying(true);
                        setSelectedOption(null);
                      }}
                      className="font-medium text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Refazer
                    </button>
                  </div>
                )
              ) : null}
            </div>

            {/* Fileira horizontal de 4 botoes quadrados compactos */}
            <div className="flex items-center gap-1.5" role="group" aria-label="Navegação rápida">
              <button
                type="button"
                disabled={!canGoPrev}
                onClick={() => onNavigate(question.position - 1)}
                title="Questão anterior (←)"
                aria-label="Questão anterior"
                className={SQUARE_TOOL_BTN}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={!canGoNext}
                onClick={() => onNavigate(question.position + 1)}
                title="Próxima questão (→)"
                aria-label="Próxima questão"
                className={SQUARE_TOOL_BTN}
              >
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={!canGoRandom}
                onClick={onNavigateRandom}
                title="Próxima questão aleatória não resolvida"
                aria-label="Ir para questão aleatória"
                className={SQUARE_TOOL_BTN}
              >
                <Shuffle className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={toggleIndexAndFocusJump}
                aria-pressed={activePanel === 'INDEX'}
                title="Pular para número específico / abrir índice do caderno"
                aria-label="Pular para número específico ou abrir índice"
                className={cn(
                  SQUARE_TOOL_BTN,
                  activePanel === 'INDEX' &&
                    'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]',
                )}
              >
                <JumpToSquareIcon />
              </button>
            </div>
          </div>
        </div>
      </article>

      {/* ================================================================== */}
      {/* PAINEIS SOB DEMANDA (FECHADOS POR PADRAO — ZERO POLUICAO VISUAL)   */}
      {/* ================================================================== */}
      {activePanel === 'AI_COMMENTARY' ? (
        <section
          aria-label="Comentário por IA"
          className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] p-4 shadow-sm sm:p-5"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <GraduationCap className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
              Comentário (IA)
            </h2>
            <button
              type="button"
              onClick={() => setActivePanel(null)}
              aria-label="Fechar comentário IA"
              className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {question.aiCommentary ? (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-correct-border)] bg-[var(--status-correct-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--status-correct-fg)]">
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  {aiCachedBadge ? 'Explicação compartilhada (0 tokens)' : 'Gerado agora por IA'}
                </span>
                {aiModelLabel ? (
                  <span className="text-[11px] text-[var(--text-muted)]">{aiModelLabel}</span>
                ) : null}
                {aiGeneratedAt ? (
                  <span className="text-[11px] text-[var(--text-muted)]">
                    · {new Date(aiGeneratedAt).toLocaleDateString('pt-BR')}
                  </span>
                ) : null}
              </div>
              <div className="text-sm leading-relaxed whitespace-pre-line text-[var(--text-primary)]">
                {question.aiCommentary}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Gere uma explicação didática sob demanda com IA. Depois de gerado, o comentário fica
                salvo para reutilização sem custo adicional.
              </p>
              {aiError ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-sm border border-[var(--status-pending-border)] bg-[var(--status-pending-bg)] p-2.5 text-xs text-[var(--status-pending-fg)]"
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
                Gerar explicação com IA
              </LoadingButton>
            </div>
          )}
        </section>
      ) : null}

      {activePanel === 'INDEX' ? (
        <QuestionIndexGrid
          items={items}
          currentIndex={currentIndex}
          filter={indexFilter}
          onFilterChange={onIndexFilterChange}
          onSelect={(pos) => {
            setActivePanel(null);
            onNavigate(pos);
          }}
          onClose={() => setActivePanel(null)}
          jumpInputRef={jumpInputRef}
        />
      ) : null}

      {activePanel === 'COMMUNITY_COMMENTS' ? (
        <QuestionCommentsPanel
          questionId={question.questionId}
          onClose={() => setActivePanel(null)}
          onCountChange={(count) => {
            setCommentsCount(count);
            onQuestionPatched(question.position, { commentsCount: count });
          }}
        />
      ) : null}

      {activePanel === 'PRIVATE_NOTES' ? (
        <section
          aria-label="Minhas anotações privadas"
          className="space-y-4 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] p-4 shadow-sm sm:p-5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                <Pencil className="h-4 w-4 text-purple-600 dark:text-purple-400" aria-hidden="true" />
                Minhas anotações
              </h2>
              <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                Visível apenas para você
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActivePanel(null)}
              aria-label="Fechar minhas anotações"
              className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-wrap gap-4 rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
            <span className="tabular-nums">
              Tentativas:{' '}
              <strong className="font-semibold text-[var(--text-primary)]">
                {question.userState.attemptsCount}
              </strong>
            </span>
            <span className="tabular-nums">
              Acertos:{' '}
              <strong className="font-semibold text-[var(--status-correct-fg)]">
                {question.userState.correctCount}
              </strong>
            </span>
            <span>
              Última resposta:{' '}
              <strong className="font-semibold text-[var(--text-primary)]">
                {question.userState.lastAnswer
                  ? formatOptionDisplayKey(question.userState.lastAnswer, question.questionType)
                  : '—'}
              </strong>
            </span>
          </div>

          <div className="space-y-2">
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
              ref={noteTextareaRef}
              id={`note-${question.questionId}`}
              value={noteDraft}
              onChange={(e) => handleNoteChange(e.target.value)}
              rows={4}
              maxLength={10_000}
              placeholder="Registre macetes, artigos de lei, dúvidas ou pontos de revisão..."
              className="w-full rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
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
        </section>
      ) : null}
    </div>
  );
}

export function StudyPlayerWorkspace({ initialData }: StudyPlayerWorkspaceProps) {
  const router = useRouter();
  const { notebook, folders } = initialData;
  const [items, setItems] = React.useState<PlayerIndexItemDto[]>(initialData.items);
  const [prevInitialItems, setPrevInitialItems] = React.useState<PlayerIndexItemDto[]>(
    initialData.items,
  );
  if (prevInitialItems !== initialData.items) {
    setPrevInitialItems(initialData.items);
    setItems(initialData.items);
  }
  const [currentIndex, setCurrentIndex] = React.useState(initialData.currentIndex);
  const [activeQuestion, setActiveQuestion] = React.useState<PlayerQuestionDto | null>(
    initialData.initialQuestion,
  );

  // Se o navegador restaurar a pagina via bfcache (botao Voltar/Avancar), busca estado atualizado do servidor
  React.useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        router.refresh();
      }
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, [router]);
  const [loadingPosition, setLoadingPosition] = React.useState<number | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [indexFilter, setIndexFilter] = React.useState<IndexFilterMode>('ALL');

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

  const incorrectCount = React.useMemo(() => {
    let count = 0;
    for (const item of items) {
      if (item.status === 'INCORRECT') count += 1;
    }
    return count;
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

  // Navega para proxima questao aleatoria nao resolvida (fallback: qualquer outra do caderno)
  const handleNavigateRandom = React.useCallback(() => {
    if (items.length <= 1) return;
    const unsolvedCandidates = items
      .filter((item) => item.status === 'UNSOLVED' && item.position !== currentIndex)
      .map((item) => item.position);
    const pool =
      unsolvedCandidates.length > 0
        ? unsolvedCandidates
        : items.filter((item) => item.position !== currentIndex).map((item) => item.position);
    if (pool.length === 0) return;
    const picked = pool[Math.floor(Math.random() * pool.length)]!;
    handleNavigate(picked);
  }, [currentIndex, handleNavigate, items]);

  React.useEffect(() => {
    prefetchPosition(initialData.currentIndex + 1);
    prefetchPosition(initialData.currentIndex - 1);
  }, [initialData.currentIndex, prefetchPosition]);

  // Mantem a URL sincronizada com o codigo curto da questao (?q=100017) sem recarregar a rota
  // (sobrevive a F5/reload e facilita compartilhar a questao dentro do caderno).
  React.useEffect(() => {
    if (!activeQuestion) return;
    const code =
      typeof activeQuestion.publicId === 'number' &&
      Number.isSafeInteger(activeQuestion.publicId) &&
      activeQuestion.publicId > 0
        ? String(activeQuestion.publicId)
        : encodeQuestionShortCode(activeQuestion.questionId);
    const url = new URL(window.location.href);
    if (url.searchParams.get('q') === code) return;
    url.searchParams.set('q', code);
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }, [activeQuestion]);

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
      <div className="scroll-stable mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] p-8 text-center shadow-sm">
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
    <div className="scroll-stable mx-auto w-full max-w-5xl space-y-3 px-4 py-5 sm:px-6">
      {/* Breadcrumb discreto */}
      <nav
        aria-label="Navegação estrutural"
        className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-secondary)]"
      >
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
        <span className="max-w-[260px] truncate font-medium text-[var(--text-primary)]">
          {notebook.name}
        </span>
      </nav>

      {loadError ? (
        <div
          role="alert"
          className="flex flex-col items-start gap-3 rounded-md border border-[var(--status-incorrect-border)] bg-[var(--status-incorrect-bg)] p-6 text-sm text-[var(--status-incorrect-fg)]"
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
        <div className="flex min-h-[340px] flex-col items-center justify-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] p-8 text-sm text-[var(--text-secondary)] shadow-sm">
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
          folderId={notebook.folderId}
          totalQuestions={items.length}
          question={activeQuestion}
          items={items}
          currentIndex={currentIndex}
          indexFilter={indexFilter}
          onIndexFilterChange={setIndexFilter}
          strikethroughKeys={strikeMap[activeQuestion.questionId] ?? []}
          onToggleStrike={handleToggleStrike}
          onToggleFavorite={handleToggleFavorite}
          favoritePending={favoritePending}
          onSubmitAnswer={handleSubmitAnswer}
          submittingAnswer={submittingAnswer}
          answerError={answerError}
          onQuestionPatched={handleQuestionPatched}
          onNavigate={handleNavigate}
          onNavigateRandom={handleNavigateRandom}
          onOpenSummary={() => setSummaryOpen(true)}
          canGoPrev={currentIndex > 0}
          canGoNext={currentIndex < items.length - 1}
          canGoRandom={items.length > 1}
        />
      )}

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
        wrongCount={incorrectCount}
        onClose={() => setWrongModalOpen(false)}
      />
    </div>
  );
}
