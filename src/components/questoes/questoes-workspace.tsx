'use client';

import * as React from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Eraser,
  Filter,
  Link2,
  List,
  Loader2,
  MinusCircle,
  PlusCircle,
  RotateCcw,
  Search,
  SkipForward,
} from 'lucide-react';
import { RESULT_STATUS_META, ResultStatusIcon } from '@/components/results/result-status';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatAnswerLabel } from '@/lib/human-formatters';
import { buildQuestionShortPath } from '@/lib/question-short-link';
import { cn } from '@/lib/utils';
import type { PracticeOutcome, PracticeStatusFilter } from '@/modules/question-bank/fingerprint';
import type {
  QuestionBankListResultDto,
  SharedQuestionItemDto,
  SubmitPracticeAnswerResultDto,
} from '@/modules/question-bank/service';

interface QuestoesWorkspaceProps {
  initialData: QuestionBankListResultDto;
  initialQuestionId?: string;
}

const OUTCOME_BADGE: Record<
  PracticeOutcome,
  { label: string; variant: 'correct' | 'incorrect' | 'blank' | 'void' }
> = {
  CORRECT: { label: 'Acerto', variant: 'correct' },
  INCORRECT: { label: 'Erro', variant: 'incorrect' },
  BLANK: { label: 'Em branco', variant: 'blank' },
  VOID: { label: 'Anulada', variant: 'void' },
};

interface MaterialBlock {
  id: string;
  label: string;
  isInstruction: boolean;
  isLong: boolean;
  content: string;
}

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

function parseMaterialBlocks(raw: string | null): MaterialBlock[] {
  if (!raw || !raw.trim()) return [];
  const parts = raw
    .split(/\n\s*---\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  let textIdx = 0;
  return parts.map((content, idx) => {
    const sample = content.slice(0, 320).toLowerCase();
    const isInstruction =
      sample.includes('folha de respostas') ||
      sample.includes('cada um dos itens das provas') ||
      sample.startsWith('[instru') ||
      sample.startsWith('instruções') ||
      sample.startsWith('instrucoes');

    if (isInstruction) {
      return {
        id: `mat-${idx}`,
        label: 'Instruções gerais da prova',
        isInstruction: true,
        isLong: true,
        content,
      };
    }

    textIdx += 1;
    const lineCount = content.split('\n').length;
    return {
      id: `mat-${idx}`,
      label: textIdx === 1 ? 'Texto associado' : `Texto associado ${textIdx}`,
      isInstruction: false,
      isLong: content.length > 420 || lineCount > 4,
      content,
    };
  });
}

function LongTextBlock({ block }: { block: MaterialBlock }) {
  const [expanded, setExpanded] = React.useState(false);
  return (
    <div>
      <button
        type="button"
        onClick={() => setExpanded((p) => !p)}
        aria-expanded={expanded}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm py-0.5 text-[14px] font-semibold text-blue-600 transition-colors hover:text-blue-700 hover:underline focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none dark:text-blue-400 dark:hover:text-blue-300"
      >
        {expanded ? (
          <MinusCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
        ) : (
          <PlusCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
        )}
        <span>{block.label}</span>
      </button>
      {expanded ? (
        <div className="mt-2.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/70 p-4 text-[14.5px] leading-relaxed whitespace-pre-line text-[var(--text-primary)]/90">
          {block.content}
        </div>
      ) : null}
    </div>
  );
}

const SELECT_CLASS =
  'h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--brand-primary)] focus:outline-none';

export function QuestoesWorkspace({ initialData, initialQuestionId }: QuestoesWorkspaceProps) {
  const [data, setData] = React.useState<QuestionBankListResultDto>(initialData);
  const [viewMode, setViewMode] = React.useState<'solve' | 'list'>('solve');
  const [currentIdx, setCurrentIdx] = React.useState(0);

  // Filtros
  const [questionIdFilter, setQuestionIdFilter] = React.useState(initialQuestionId ?? '');
  const [searchText, setSearchText] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<PracticeStatusFilter>('ALL');
  const [subject, setSubject] = React.useState('');
  const [topic, setTopic] = React.useState('');
  const [board, setBoard] = React.useState('');
  const [year, setYear] = React.useState('');
  const [contest, setContest] = React.useState('');
  const [position, setPosition] = React.useState('');
  const [questionType, setQuestionType] = React.useState<'' | 'TRUE_FALSE' | 'MULTIPLE_CHOICE'>('');
  const [showMoreFilters, setShowMoreFilters] = React.useState(false);

  // Estado de carregamento / erro / resolucao na sessao
  const [isLoading, setIsLoading] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);
  const [showInstructions, setShowInstructions] = React.useState(false);

  // Questoes reveladas nesta sessao (gabarito comeca OCULTO por padrao!)
  const [sessionRevealed, setSessionRevealed] = React.useState<
    Record<string, SubmitPracticeAnswerResultDto>
  >({});
  const [stagedOption, setStagedOption] = React.useState<{
    questionKey: string;
    selectedAnswer: string;
  } | null>(null);

  const fetchAbortRef = React.useRef<AbortController | null>(null);
  const searchMountedRef = React.useRef(false);
  const [linkCopied, setLinkCopied] = React.useState(false);

  React.useEffect(() => {
    if (!linkCopied) return undefined;
    const timer = window.setTimeout(() => setLinkCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [linkCopied]);

  const fetchQuestions = React.useCallback(
    async (
      overrides?: Partial<{
        questionId: string;
        q: string;
        status: PracticeStatusFilter;
        subject: string;
        topic: string;
        board: string;
        year: string;
        contest: string;
        position: string;
        questionType: '' | 'TRUE_FALSE' | 'MULTIPLE_CHOICE';
        page: number;
      }>,
      targetIdx = 0,
    ) => {
      const nextQuestionId = overrides?.questionId ?? questionIdFilter;
      const nextQ = overrides?.q ?? searchText;
      const nextStatus = overrides?.status ?? statusFilter;
      const nextSubject = overrides?.subject ?? subject;
      const nextTopic = overrides?.topic ?? topic;
      const nextBoard = overrides?.board ?? board;
      const nextYear = overrides?.year ?? year;
      const nextContest = overrides?.contest ?? contest;
      const nextPosition = overrides?.position ?? position;
      const nextType = overrides?.questionType ?? questionType;
      const nextPage = overrides?.page ?? 1;

      fetchAbortRef.current?.abort();
      const controller = new AbortController();
      fetchAbortRef.current = controller;

      setIsLoading(true);
      setErrorMessage(null);

      const params = new URLSearchParams();
      if (nextQuestionId) {
        if (/^\d+$/.test(nextQuestionId)) {
          params.set('publicId', nextQuestionId);
        } else {
          params.set('questionId', nextQuestionId);
        }
      }
      if (nextQ.trim()) params.set('q', nextQ.trim());
      if (nextStatus !== 'ALL') params.set('status', nextStatus);
      if (nextSubject) params.set('subject', nextSubject);
      if (nextTopic) params.set('topic', nextTopic);
      if (nextBoard) params.set('board', nextBoard);
      if (nextYear) params.set('year', nextYear);
      if (nextContest) params.set('contest', nextContest);
      if (nextPosition) params.set('position', nextPosition);
      if (nextType) params.set('questionType', nextType);
      params.set('page', String(nextPage));
      params.set('pageSize', String(data.pageSize));

      try {
        const res = await fetch(`/api/question-bank?${params.toString()}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        const payload = (await res.json()) as {
          ok: boolean;
          data?: QuestionBankListResultDto;
          error?: { message: string };
        };
        if (!res.ok || !payload.ok || !payload.data) {
          setErrorMessage(payload.error?.message ?? 'Não foi possível carregar as questões.');
          return;
        }
        setData(payload.data);
        setCurrentIdx(
          targetIdx < 0
            ? Math.max(0, payload.data.items.length - 1)
            : Math.min(targetIdx, Math.max(0, payload.data.items.length - 1)),
        );
        setStagedOption(null);
        setShowInstructions(false);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setErrorMessage('Erro de conexão ao consultar o Banco de Questões.');
      } finally {
        if (fetchAbortRef.current === controller) {
          setIsLoading(false);
        }
      }
    },
    [
      questionIdFilter,
      searchText,
      statusFilter,
      subject,
      topic,
      board,
      year,
      contest,
      position,
      questionType,
      data.pageSize,
    ],
  );

  // Debounce de 450ms na busca textual para evitar rajadas de requests ao digitar
  React.useEffect(() => {
    if (!searchMountedRef.current) {
      searchMountedRef.current = true;
      return undefined;
    }
    const timer = window.setTimeout(() => {
      void fetchQuestions({ q: searchText, page: 1 });
    }, 450);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText]);

  const hasActiveFilters = Boolean(
    questionIdFilter ||
      searchText.trim() ||
      statusFilter !== 'ALL' ||
      subject ||
      topic ||
      board ||
      year ||
      contest ||
      position ||
      questionType,
  );

  function handleClearFilters() {
    setQuestionIdFilter('');
    setSearchText('');
    setStatusFilter('ALL');
    setSubject('');
    setTopic('');
    setBoard('');
    setYear('');
    setContest('');
    setPosition('');
    setQuestionType('');
    void fetchQuestions({
      questionId: '',
      q: '',
      status: 'ALL',
      subject: '',
      topic: '',
      board: '',
      year: '',
      contest: '',
      position: '',
      questionType: '',
      page: 1,
    });
  }

  const currentQuestion: SharedQuestionItemDto | undefined = data.items[currentIdx];
  const globalPosition = (data.page - 1) * data.pageSize + currentIdx + 1;
  const hasPrev = currentIdx > 0 || data.page > 1;
  const hasNext = currentIdx < data.items.length - 1 || data.page < data.totalPages;

  const goPrev = React.useCallback(() => {
    if (currentIdx > 0) {
      setCurrentIdx((i) => i - 1);
      setStagedOption(null);
      setShowInstructions(false);
      setLinkCopied(false);
    } else if (data.page > 1) {
      void fetchQuestions({ page: data.page - 1 }, -1);
    }
  }, [currentIdx, data.page, fetchQuestions]);

  const goNext = React.useCallback(() => {
    if (currentIdx < data.items.length - 1) {
      setCurrentIdx((i) => i + 1);
      setStagedOption(null);
      setShowInstructions(false);
      setLinkCopied(false);
    } else if (data.page < data.totalPages) {
      void fetchQuestions({ page: data.page + 1 }, 0);
    }
  }, [currentIdx, data.items.length, data.page, data.totalPages, fetchQuestions]);

  const handleCopyQuestionLink = React.useCallback(async (questionIdOrPublicId: string | number) => {
    if (typeof window === 'undefined') return;
    const shareUrl = `${window.location.origin}${buildQuestionShortPath(questionIdOrPublicId)}`;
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
    }
  }, []);

  const handleSubmitPractice = React.useCallback(
    async (answerState: 'ANSWERED' | 'BLANK', explicitSelection?: string | null) => {
      if (!currentQuestion || isSaving) return;
      const selected =
        answerState === 'ANSWERED'
          ? (explicitSelection ??
            (stagedOption?.questionKey === currentQuestion.questionKey
              ? stagedOption.selectedAnswer
              : null))
          : null;

      if (answerState === 'ANSWERED' && !selected) return;

      setIsSaving(true);
      setErrorMessage(null);

      // Atualizacao otimista imediata (< 16ms) com rollback seguro em caso de erro
      const optimisticOutcome: PracticeOutcome = currentQuestion.isVoid
        ? 'VOID'
        : answerState === 'BLANK'
          ? 'BLANK'
          : currentQuestion.officialAnswer &&
              selected &&
              currentQuestion.officialAnswer.trim().toUpperCase() === selected.trim().toUpperCase()
            ? 'CORRECT'
            : 'INCORRECT';

      const prevRevealed = sessionRevealed[currentQuestion.questionKey];
      const optimisticResult: SubmitPracticeAnswerResultDto = {
        questionKey: currentQuestion.questionKey,
        outcome: optimisticOutcome,
        officialAnswer: currentQuestion.officialAnswer,
        isVoid: currentQuestion.isVoid,
        userPractice: {
          attemptsCount: (currentQuestion.userPractice?.attemptsCount ?? 0) + 1,
          correctCount:
            (currentQuestion.userPractice?.correctCount ?? 0) +
            (optimisticOutcome === 'CORRECT' ? 1 : 0),
          incorrectCount:
            (currentQuestion.userPractice?.incorrectCount ?? 0) +
            (optimisticOutcome === 'INCORRECT' ? 1 : 0),
          lastAnswerState: answerState,
          lastSelectedAnswer: selected,
          lastOutcome: optimisticOutcome,
          lastAnsweredAt: new Date().toISOString(),
        },
        userStats: data.userStats,
      };
      setSessionRevealed((prev) => ({
        ...prev,
        [currentQuestion.questionKey]: optimisticResult,
      }));
      setStagedOption(null);

      const rollbackOptimistic = () => {
        setSessionRevealed((prev) => {
          const next = { ...prev };
          if (prevRevealed) {
            next[currentQuestion.questionKey] = prevRevealed;
          } else {
            delete next[currentQuestion.questionKey];
          }
          return next;
        });
      };

      try {
        const res = await fetch('/api/question-bank/answer', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            questionKey: currentQuestion.questionKey,
            answerState,
            selectedAnswer: selected,
          }),
        });
        const payload = (await res.json()) as {
          ok: boolean;
          data?: SubmitPracticeAnswerResultDto;
          error?: { message: string };
        };
        if (!res.ok || !payload.ok || !payload.data) {
          rollbackOptimistic();
          setErrorMessage(payload.error?.message ?? 'Não foi possível registrar sua resposta.');
          return;
        }
        const saved = payload.data;
        setSessionRevealed((prev) => ({ ...prev, [saved.questionKey]: saved }));
        setData((prev) => ({
          ...prev,
          userStats: saved.userStats,
          items: prev.items.map((item) =>
            item.questionKey === saved.questionKey
              ? { ...item, userPractice: saved.userPractice }
              : item,
          ),
        }));
      } catch {
        rollbackOptimistic();
        setErrorMessage('Erro de comunicação ao salvar sua resposta.');
      } finally {
        setIsSaving(false);
      }
    },
    [currentQuestion, data.userStats, isSaving, sessionRevealed, stagedOption],
  );

  // Atalhos de teclado seguros no modo resolucao
  React.useEffect(() => {
    if (viewMode !== 'solve' || !currentQuestion) return;
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (event.key === 'ArrowLeft' && hasPrev) {
        event.preventDefault();
        goPrev();
      } else if (event.key === 'ArrowRight' && hasNext) {
        event.preventDefault();
        goNext();
      } else if (
        event.key === 'Enter' &&
        stagedOption?.questionKey === currentQuestion?.questionKey
      ) {
        event.preventDefault();
        void handleSubmitPractice('ANSWERED');
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [viewMode, currentQuestion, hasPrev, hasNext, goPrev, goNext, stagedOption, handleSubmitPractice]);

  const availableTopics = subject ? (data.facets.topicsBySubject[subject] ?? []) : [];

  const nextUnansweredIdx = React.useMemo(() => {
    if (data.items.length <= 1) return -1;
    for (let offset = 1; offset < data.items.length; offset += 1) {
      const idx = (currentIdx + offset) % data.items.length;
      const item = data.items[idx];
      if (item && (!item.userPractice || item.userPractice.lastAnswerState !== 'ANSWERED')) {
        return idx;
      }
    }
    return -1;
  }, [data.items, currentIdx]);

  const toolbarBtnClass =
    'inline-flex h-8 w-9 items-center justify-center rounded-sm border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)] disabled:cursor-not-allowed disabled:opacity-40';

  return (
    <div className="space-y-5">
      {/* Cabecalho da pagina */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Banco de Questões
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Pratique questões reais compartilhadas pela comunidade sem alterar as notas de suas
            provas.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('solve')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 font-medium transition-colors',
                viewMode === 'solve'
                  ? 'bg-[var(--brand-primary)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              Resolução
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 font-medium transition-colors',
                viewMode === 'list'
                  ? 'bg-[var(--brand-primary)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              <List className="h-3.5 w-3.5" aria-hidden="true" />
              Lista ({data.totalCount})
            </button>
          </div>
        </div>
      </div>

      {/* BARRA DE FILTROS LIMPA */}
      <section
        aria-label="Filtros do Banco de Questões"
        className="space-y-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 backdrop-blur-md"
      >
        {/* Linha 1: Busca + Status pessoal + Mais filtros */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void fetchQuestions({ q: searchText, page: 1 });
            }}
            className="relative flex-1 lg:max-w-md"
          >
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Buscar texto no enunciado e pressionar Enter..."
              aria-label="Buscar no enunciado"
              className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] pr-3 pl-9 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--brand-primary)] focus:outline-none"
            />
          </form>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'ALL', label: 'Todas' },
                { id: 'UNRESOLVED', label: 'Não resolvidas' },
                { id: 'INCORRECT', label: 'Que errei' },
                { id: 'CORRECT', label: 'Que acertei' },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => {
                  setStatusFilter(pill.id);
                  void fetchQuestions({ status: pill.id, page: 1 });
                }}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                  statusFilter === pill.id
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                )}
              >
                {pill.label}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setShowMoreFilters((p) => !p)}
              className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Filter className="h-3 w-3" aria-hidden="true" />
              {showMoreFilters ? 'Menos filtros' : 'Mais filtros'}
            </button>
          </div>
        </div>

        {/* Linha 2: Filtros principais (Materia, Assunto, Banca, Ano) */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <select
            aria-label="Filtrar por matéria"
            value={subject}
            onChange={(e) => {
              const nextSubj = e.target.value;
              setSubject(nextSubj);
              setTopic('');
              void fetchQuestions({ subject: nextSubj, topic: '', page: 1 });
            }}
            className={SELECT_CLASS}
          >
            <option value="">Todas as matérias</option>
            {data.facets.subjects.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por assunto"
            value={topic}
            disabled={!subject || availableTopics.length === 0}
            onChange={(e) => {
              const nextTopic = e.target.value;
              setTopic(nextTopic);
              void fetchQuestions({ topic: nextTopic, page: 1 });
            }}
            className={cn(SELECT_CLASS, 'disabled:opacity-50')}
          >
            <option value="">
              {subject ? 'Todos os assuntos da matéria' : 'Selecione uma matéria primeiro'}
            </option>
            {availableTopics.map((t) => (
              <option key={t} value={t.replace(/ › /g, ' > ')}>
                {t}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por banca"
            value={board}
            onChange={(e) => {
              const nextBoard = e.target.value;
              setBoard(nextBoard);
              void fetchQuestions({ board: nextBoard, page: 1 });
            }}
            className={SELECT_CLASS}
          >
            <option value="">Todas as bancas</option>
            {data.facets.boards.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por ano"
            value={year}
            onChange={(e) => {
              const nextYear = e.target.value;
              setYear(nextYear);
              void fetchQuestions({ year: nextYear, page: 1 });
            }}
            className={SELECT_CLASS}
          >
            <option value="">Todos os anos</option>
            {data.facets.years.map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>
        </div>

        {/* Filtros extras (Concurso/Orgao, Cargo, Tipo) */}
        {showMoreFilters ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <select
              aria-label="Filtrar por concurso ou órgão"
              value={contest}
              onChange={(e) => {
                const nextContest = e.target.value;
                setContest(nextContest);
                void fetchQuestions({ contest: nextContest, page: 1 });
              }}
              className={SELECT_CLASS}
            >
              <option value="">Todos os concursos / órgãos</option>
              {data.facets.contests.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por cargo"
              value={position}
              onChange={(e) => {
                const nextPos = e.target.value;
                setPosition(nextPos);
                void fetchQuestions({ position: nextPos, page: 1 });
              }}
              className={SELECT_CLASS}
            >
              <option value="">Todos os cargos</option>
              {data.facets.positions.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por tipo de questão"
              value={questionType}
              onChange={(e) => {
                const nextType = e.target.value as '' | 'TRUE_FALSE' | 'MULTIPLE_CHOICE';
                setQuestionType(nextType);
                void fetchQuestions({ questionType: nextType, page: 1 });
              }}
              className={SELECT_CLASS}
            >
              <option value="">Todos os tipos</option>
              <option value="TRUE_FALSE">Certo ou Errado</option>
              <option value="MULTIPLE_CHOICE">Múltipla Escolha</option>
            </select>
          </div>
        ) : null}

        {/* Rodape dos filtros: contagem real + limpar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5 text-xs text-[var(--text-secondary)]">
          <div className="flex items-center gap-2">
            <span className="tabular-nums">
              <strong className="text-[var(--text-primary)]">{data.totalCount}</strong>{' '}
              {data.totalCount === 1 ? 'questão encontrada' : 'questões encontradas'}
              {data.totalPages > 1 ? ` · Página ${data.page} de ${data.totalPages}` : ''}
            </span>
            {isLoading ? (
              <span
                role="status"
                aria-live="polite"
                className="inline-flex items-center gap-1.5 font-medium text-[var(--brand-primary)]"
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Atualizando...
              </span>
            ) : null}
          </div>
          {hasActiveFilters ? (
            <button
              type="button"
              disabled={isLoading}
              onClick={handleClearFilters}
              className="inline-flex items-center gap-1 font-medium text-[var(--brand-primary)] hover:underline disabled:opacity-50"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Limpar filtros
            </button>
          ) : null}
        </div>
      </section>

      {errorMessage ? (
        <Alert variant="error" role="alert" className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </Alert>
      ) : null}

      {/* ESTADO DE CARREGAMENTO (SKELETON) */}
      {isLoading ? (
        <div
          role="status"
          aria-label="Carregando questões"
          className="space-y-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] p-6"
        >
          <div className="h-5 w-1/3 animate-pulse rounded bg-[var(--bg-surface-subtle)] motion-reduce:animate-none" />
          <div className="h-4 w-2/3 animate-pulse rounded bg-[var(--bg-surface-subtle)] motion-reduce:animate-none" />
          <div className="h-24 w-full animate-pulse rounded bg-[var(--bg-surface-subtle)] motion-reduce:animate-none" />
          <div className="h-10 w-full animate-pulse rounded bg-[var(--bg-surface-subtle)] motion-reduce:animate-none" />
          <div className="h-10 w-full animate-pulse rounded bg-[var(--bg-surface-subtle)] motion-reduce:animate-none" />
        </div>
      ) : data.items.length === 0 ? (
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center">
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            Nenhuma questão encontrada com os filtros selecionados.
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Tente remover alguns filtros ou importe novas provas com enunciado completo.
          </p>
          {hasActiveFilters ? (
            <Button type="button" variant="secondary" size="sm" className="mt-4" onClick={handleClearFilters}>
              Limpar filtros
            </Button>
          ) : null}
        </div>
      ) : viewMode === 'list' ? (
        /* MODO LISTA COMPACTA */
        <div className="space-y-2.5">
          {data.items.map((item, idx) => {
            const pBadge = item.userPractice ? OUTCOME_BADGE[item.userPractice.lastOutcome] : null;
            return (
              <button
                key={item.questionKey}
                type="button"
                onClick={() => {
                  setCurrentIdx(idx);
                  setViewMode('solve');
                }}
                className="block w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-subtle)]/40"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-bold text-blue-600 tabular-nums dark:text-blue-400">
                      #{item.publicId ?? item.questionNumber}
                    </span>
                    <span className="font-semibold text-[var(--text-primary)]">
                      {item.subjectName ?? 'Geral'}
                    </span>
                    {item.board ? (
                      <span className="text-[var(--text-secondary)]">
                        · {item.board}
                        {item.examYear ? ` (${item.examYear})` : ''}
                      </span>
                    ) : null}
                  </div>
                  {pBadge ? (
                    <Badge variant={pBadge.variant}>
                      <ResultStatusIcon
                        status={item.userPractice!.lastOutcome}
                        className="h-3 w-3"
                      />
                      <span className="ml-1">{pBadge.label}</span>
                    </Badge>
                  ) : (
                    <Badge variant="neutral">Não resolvida</Badge>
                  )}
                </div>
                <p className="mt-2 line-clamp-2 text-sm text-[var(--text-primary)]/90">
                  {item.statement}
                </p>
              </button>
            );
          })}

          {data.totalPages > 1 ? (
            <div className="flex items-center justify-between pt-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={data.page <= 1}
                onClick={() => void fetchQuestions({ page: data.page - 1 })}
              >
                Página anterior
              </Button>
              <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                Página {data.page} de {data.totalPages}
              </span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={data.page >= data.totalPages}
                onClick={() => void fetchQuestions({ page: data.page + 1 })}
              >
                Próxima página
              </Button>
            </div>
          ) : null}
        </div>
      ) : currentQuestion ? (
        /* MODO RESOLUCAO ESTILO TEC CONCURSOS (3 FAIXAS) */
        (() => {
          const revealedResult = sessionRevealed[currentQuestion.questionKey] ?? null;
          const isRevealed = Boolean(revealedResult);
          const isBoolean = currentQuestion.questionType === 'TRUE_FALSE';
          const options: Array<{ badge: string; value: string; text: string }> = isBoolean
            ? [
                { badge: 'C', value: 'TRUE', text: 'Certo' },
                { badge: 'E', value: 'FALSE', text: 'Errado' },
              ]
            : currentQuestion.options.length > 0
              ? currentQuestion.options.map((opt) => ({
                  badge: opt.key.toUpperCase(),
                  value: opt.key.toUpperCase(),
                  text: opt.text ?? opt.key,
                }))
              : ['A', 'B', 'C', 'D', 'E'].map((k) => ({
                  badge: k,
                  value: k,
                  text: `Alternativa ${k}`,
                }));

          const allMaterials = parseMaterialBlocks(currentQuestion.complementaryContent);
          const instructionBlocks = allMaterials.filter((b) => b.isInstruction);
          const supportBlocks = allMaterials.filter((b) => !b.isInstruction);

          const provenanceText = [
            currentQuestion.board ? currentQuestion.board.toUpperCase() : null,
            currentQuestion.examYear ? String(currentQuestion.examYear) : null,
            [currentQuestion.contestName || currentQuestion.institution, currentQuestion.position]
              .filter(Boolean)
              .join(' / ') || null,
          ]
            .filter(Boolean)
            .join(' - ');

          const selectedVal =
            stagedOption?.questionKey === currentQuestion.questionKey
              ? stagedOption.selectedAnswer
              : isRevealed
                ? revealedResult?.userPractice.lastSelectedAnswer ?? null
                : null;

          const normalizedOfficial = revealedResult?.officialAnswer?.trim().toUpperCase() ?? null;
          const hasStaged = stagedOption?.questionKey === currentQuestion.questionKey;
          const outcomeBadge = revealedResult ? OUTCOME_BADGE[revealedResult.outcome] : null;

          return (
            <div className="overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] shadow-sm">
              {/* FAIXA 1 — CABECALHO SUPERIOR */}
              <header className="flex flex-col gap-3 border-b border-[var(--border-subtle)] px-4 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:px-6">
                <div className="flex min-w-0 items-start gap-3.5">
                  <div className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[var(--brand-primary)] to-indigo-600 text-white shadow-sm">
                    <PrismCompactLogo />
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm text-[var(--text-primary)] tabular-nums sm:text-[15px]">
                      <span className="font-semibold">
                        Questão {globalPosition} de {data.totalCount}
                      </span>{' '}
                      <span className="text-xs text-[var(--text-secondary)]">
                        ({data.userStats.resolvedCount} Resolvidas,{' '}
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          {data.userStats.correctCount}{' '}
                          {data.userStats.correctCount === 1 ? 'Acerto' : 'Acertos'}
                        </span>{' '}
                        e{' '}
                        <span className="font-semibold text-rose-600 dark:text-rose-400">
                          {data.userStats.incorrectCount}{' '}
                          {data.userStats.incorrectCount === 1 ? 'Erro' : 'Erros'}
                        </span>
                        )
                      </span>
                    </p>
                    <p className="truncate text-xs text-[var(--text-secondary)]">
                      Matéria:{' '}
                      <span className="font-medium text-blue-600 underline decoration-blue-600/50 underline-offset-2 dark:text-blue-400 dark:decoration-blue-400/50">
                        {currentQuestion.subjectName ?? 'Geral'}
                      </span>
                    </p>
                    <p className="truncate text-xs text-[var(--text-secondary)]">
                      Assunto:{' '}
                      <span className="text-blue-600 underline decoration-blue-600/50 underline-offset-2 dark:text-blue-400 dark:decoration-blue-400/50">
                        {currentQuestion.topicPath.length > 0
                          ? currentQuestion.topicPath.join(' › ')
                          : 'Geral'}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5 self-end sm:self-center">
                  {instructionBlocks.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setShowInstructions((p) => !p)}
                      aria-expanded={showInstructions}
                      title="Ver instruções gerais da prova"
                      className={cn(
                        'inline-flex h-8 w-8 items-center justify-center rounded-sm border transition-colors',
                        showInstructions
                          ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]'
                          : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]',
                      )}
                    >
                      <BookOpen className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : null}
                  {currentQuestion.userPractice && !isRevealed ? (
                    <Badge variant="neutral">
                      {currentQuestion.userPractice.attemptsCount}{' '}
                      {currentQuestion.userPractice.attemptsCount === 1
                        ? 'tentativa anterior'
                        : 'tentativas anteriores'}
                    </Badge>
                  ) : null}
                </div>
              </header>

              {/* FAIXA 2 — BARRA DE PROCEDENCIA E NAVEGACAO */}
              <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-slate-50/90 px-4 py-2.5 sm:px-6 dark:bg-white/[0.03]">
                <div className="flex min-w-0 items-center gap-1.5 text-xs sm:text-sm">
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyQuestionLink(
                        currentQuestion.publicId ?? currentQuestion.questionId,
                      )
                    }
                    title="Copiar link reduzido desta questão"
                    aria-label={`Copiar link reduzido da questão #${currentQuestion.publicId ?? currentQuestion.questionNumber}`}
                    className="relative inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-sm px-1.5 py-0.5 font-bold text-blue-600 tabular-nums transition-colors hover:bg-blue-500/10 hover:underline focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none dark:text-blue-400"
                  >
                    {linkCopied ? (
                      <Check
                        className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                        aria-hidden="true"
                      />
                    ) : (
                      <Link2
                        className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
                        aria-hidden="true"
                      />
                    )}
                    <span>#{currentQuestion.publicId ?? currentQuestion.questionNumber}</span>
                    {linkCopied ? (
                      <span
                        role="status"
                        className="pointer-events-none absolute -top-7 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-md border border-emerald-500/30 bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-emerald-400 shadow-md"
                      >
                        Copiado!
                      </span>
                    ) : null}
                  </button>
                  {provenanceText ? (
                    <span
                      className="truncate font-semibold text-[var(--text-primary)]"
                      title={provenanceText}
                    >
                      {provenanceText}
                    </span>
                  ) : null}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    disabled={!hasPrev}
                    onClick={goPrev}
                    title="Questão anterior (←)"
                    aria-label="Questão anterior"
                    className={toolbarBtnClass}
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={!hasNext}
                    onClick={goNext}
                    title="Próxima questão (→)"
                    aria-label="Próxima questão"
                    className={toolbarBtnClass}
                  >
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* FAIXA 3 — CORPO, ALTERNATIVAS COLADAS E ACOES */}
              <div className="px-4 py-6 sm:px-8 sm:py-7">
                {showInstructions && instructionBlocks.length > 0 ? (
                  <div className="mb-6 rounded-sm border border-[var(--border-subtle)] bg-slate-50/80 p-4 text-xs leading-relaxed whitespace-pre-line text-[var(--text-secondary)] dark:bg-white/[0.03]">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="font-semibold text-[var(--text-primary)]">
                        Instruções gerais da prova
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowInstructions(false)}
                        className="text-xs text-blue-600 hover:underline dark:text-blue-400"
                      >
                        Ocultar
                      </button>
                    </div>
                    {instructionBlocks.map((b) => b.content).join('\n\n')}
                  </div>
                ) : null}

                <div className="space-y-4">
                  {supportBlocks.map((block) =>
                    block.isLong ? (
                      <LongTextBlock key={block.id} block={block} />
                    ) : (
                      <p
                        key={block.id}
                        className="text-[15px] leading-relaxed whitespace-pre-line text-[var(--text-primary)] sm:text-base"
                      >
                        {block.content}
                      </p>
                    ),
                  )}

                  <p className="text-[15px] leading-relaxed whitespace-pre-line text-[var(--text-primary)] sm:text-base">
                    {currentQuestion.statement}
                  </p>
                </div>

                {/* Alternativas coladas estilo TEC */}
                <div
                  role="group"
                  aria-label="Alternativas da questão"
                  className="mt-6 border-t border-[var(--border-subtle)]"
                >
                  {options.map((opt) => {
                    const isSelected =
                      selectedVal !== null &&
                      (selectedVal.toUpperCase() === opt.value ||
                        formatAnswerLabel(selectedVal, currentQuestion.questionType) === opt.text);
                    const isOfficial =
                      isRevealed &&
                      !currentQuestion.isVoid &&
                      normalizedOfficial !== null &&
                      (normalizedOfficial === opt.value ||
                        formatAnswerLabel(normalizedOfficial, currentQuestion.questionType) ===
                          opt.text);

                    const showAsCorrect = isRevealed && !hasStaged && isOfficial;
                    const showAsIncorrect =
                      isRevealed && !hasStaged && isSelected && !isOfficial && !currentQuestion.isVoid;

                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={isSaving}
                        onClick={() =>
                          setStagedOption({
                            questionKey: currentQuestion.questionKey,
                            selectedAnswer: opt.value,
                          })
                        }
                        className={cn(
                          'flex w-full items-center gap-3.5 border-b border-[var(--border-subtle)] px-3.5 py-3 text-left transition-colors disabled:opacity-60 sm:px-4',
                          showAsCorrect
                            ? 'bg-emerald-50/90 dark:bg-emerald-500/15'
                            : showAsIncorrect
                              ? 'bg-rose-50/90 dark:bg-rose-500/15'
                              : isSelected
                                ? 'bg-blue-50/90 dark:bg-blue-500/15'
                                : 'bg-slate-50/70 hover:bg-slate-100/90 dark:bg-white/[0.03] dark:hover:bg-white/[0.06]',
                        )}
                      >
                        <span
                          className={cn(
                            'flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold transition-colors',
                            showAsCorrect
                              ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500'
                              : showAsIncorrect
                                ? 'border-rose-600 bg-rose-600 text-white dark:border-rose-500 dark:bg-rose-500'
                                : isSelected
                                  ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                                  : 'border-slate-300 bg-white text-slate-700 dark:border-white/20 dark:bg-transparent dark:text-slate-200',
                          )}
                        >
                          {opt.badge}
                        </span>
                        <span className="flex-1 text-sm leading-relaxed text-[var(--text-primary)]">
                          {opt.text}
                        </span>
                        {showAsCorrect ? (
                          <span
                            className={cn(
                              'shrink-0 text-xs font-semibold',
                              RESULT_STATUS_META.CORRECT.textClass,
                            )}
                          >
                            Gabarito
                          </span>
                        ) : null}
                        {showAsIncorrect ? (
                          <span
                            className={cn(
                              'shrink-0 text-xs font-semibold',
                              RESULT_STATUS_META.INCORRECT.textClass,
                            )}
                          >
                            Sua marcação
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>

                {/* Botao RESOLVER QUESTAO + feedback inline */}
                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={isSaving || !hasStaged}
                    onClick={() => void handleSubmitPractice('ANSWERED')}
                    className="inline-flex items-center gap-2 rounded-sm bg-emerald-500 px-5 py-2.5 text-xs font-semibold tracking-wide text-white uppercase transition-colors hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isSaving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : null}
                    RESOLVER QUESTÃO
                  </button>

                  {isRevealed && !hasStaged && outcomeBadge ? (
                    <div className="flex flex-wrap items-center gap-2.5 text-xs">
                      <Badge variant={outcomeBadge.variant}>
                        <ResultStatusIcon status={revealedResult!.outcome} className="h-3.5 w-3.5" />
                        <span className="ml-1">{outcomeBadge.label}</span>
                      </Badge>
                      <span className="text-[var(--text-secondary)]">
                        Gabarito:{' '}
                        <strong className="text-[var(--text-primary)]">
                          {currentQuestion.isVoid
                            ? 'Anulada'
                            : formatAnswerLabel(normalizedOfficial, currentQuestion.questionType)}
                        </strong>
                      </span>
                    </div>
                  ) : hasStaged ? (
                    <span className="text-xs text-[var(--text-secondary)]">
                      Clique em <strong>RESOLVER QUESTÃO</strong> (ou pressione Enter) para
                      conferir.
                    </span>
                  ) : (
                    <span className="text-xs text-[var(--text-secondary)]">
                      Selecione uma alternativa para resolver (gabarito oculto até confirmar).
                    </span>
                  )}
                </div>

                {/* Barra de ferramentas compacta */}
                <div className="mt-4 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!hasPrev}
                    onClick={goPrev}
                    title="Questão anterior (←)"
                    aria-label="Questão anterior"
                    className={toolbarBtnClass}
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={!hasNext}
                    onClick={goNext}
                    title="Próxima questão (→)"
                    aria-label="Próxima questão"
                    className={toolbarBtnClass}
                  >
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => void handleSubmitPractice('BLANK', null)}
                    title="Deixar em branco"
                    aria-label="Deixar em branco"
                    className={toolbarBtnClass}
                  >
                    <Eraser className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={nextUnansweredIdx < 0}
                    onClick={() => {
                      if (nextUnansweredIdx >= 0) {
                        setCurrentIdx(nextUnansweredIdx);
                        setStagedOption(null);
                      }
                    }}
                    title="Pular para próxima não respondida"
                    aria-label="Pular para próxima não respondida"
                    className={toolbarBtnClass}
                  >
                    <SkipForward className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          );
        })()
      ) : null}
    </div>
  );
}
