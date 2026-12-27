'use client';

import * as React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Eraser,
  Eye,
  EyeOff,
  Info,
  Link2,
  Loader2,
  SkipForward,
  X,
} from 'lucide-react';
import { RESULT_STATUS_META, ResultStatusIcon } from '@/components/results/result-status';
import { Badge } from '@/components/ui/badge';
import {
  formatAnswerLabel,
  formatScoreHuman,
  normalizeSubjectDisplayName,
} from '@/lib/human-formatters';
import { cn } from '@/lib/utils';
import type { QuestionOutcome, UserAnswerState } from '@/modules/assessment/engine';
import type {
  ExamAssessmentDetailDto,
  ExamQuestionAssessmentItemDto,
} from '@/modules/assessment/service';

interface QuestionViewerProps {
  exam: ExamAssessmentDetailDto['exam'];
  summary: ExamAssessmentDetailDto['summary'];
  questions: ExamQuestionAssessmentItemDto[];
  currentIndex: number;
  savingQuestionId: string | null;
  onSelectIndex: (index: number) => void;
  onClose: () => void;
  onSaveAnswer: (
    question: ExamQuestionAssessmentItemDto,
    answerState: UserAnswerState,
    selectedAnswer: string | null,
  ) => Promise<void>;
}

const OUTCOME_BADGE: Record<
  QuestionOutcome,
  { label: string; variant: 'correct' | 'incorrect' | 'blank' | 'void' | 'pending' }
> = {
  CORRECT: { label: 'Acerto', variant: 'correct' },
  INCORRECT: { label: 'Erro', variant: 'incorrect' },
  BLANK: { label: 'Em branco', variant: 'blank' },
  VOID: { label: 'Anulada', variant: 'void' },
  PENDING: { label: 'Pendente', variant: 'pending' },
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
    const isLong = content.length > 420 || lineCount > 4;
    return {
      id: `mat-${idx}`,
      label: textIdx === 1 ? 'Texto de apoio' : `Texto de apoio ${textIdx}`,
      isInstruction: false,
      isLong,
      content,
    };
  });
}

function extractPositionsFromDescription(description: string | null): string | null {
  if (!description) return null;
  const match = /^Cargo\(s\):\s*(.+)$/i.exec(description.trim());
  return match?.[1]?.trim() ?? null;
}

function LongTextBlock({ block }: { block: MaterialBlock }) {
  const [expanded, setExpanded] = React.useState(true);

  return (
    <div className="border-l-2 border-blue-500/40 pl-4 dark:border-blue-400/40">
      <button
        type="button"
        onClick={() => setExpanded((p) => !p)}
        aria-expanded={expanded}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
      >
        <span>{block.label}</span>
        {expanded ? (
          <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        )}
      </button>
      {expanded ? (
        <div className="mt-2 text-[14.5px] leading-relaxed whitespace-pre-line text-[var(--text-primary)]/90">
          {block.content}
        </div>
      ) : null}
    </div>
  );
}

function formatPointsSigned(points: number): string {
  const formatted = formatScoreHuman(Math.abs(points));
  if (points > 0) return `+${formatted}`;
  if (points < 0) return `-${formatted}`;
  return formatScoreHuman(0);
}

export function QuestionViewer({
  exam,
  summary,
  questions,
  currentIndex,
  savingQuestionId,
  onSelectIndex,
  onClose,
  onSaveAnswer,
}: QuestionViewerProps) {
  const question = questions[currentIndex] ?? questions[0];
  const [trainingMode, setTrainingMode] = React.useState(false);
  const [showInstructions, setShowInstructions] = React.useState(false);
  const [revealedIds, setRevealedIds] = React.useState<Set<string>>(() => new Set());
  const [stagedOption, setStagedOption] = React.useState<{
    questionId: string;
    answerState: UserAnswerState;
    selectedAnswer: string | null;
  } | null>(null);

  const totalInSlice = questions.length;
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex < totalInSlice - 1;
  const isSaving = question ? savingQuestionId === question.id : false;

  const isRevealed = question ? !trainingMode || revealedIds.has(question.id) : true;

  const activeSelection = React.useMemo(() => {
    if (!question) return { answerState: 'MISSING' as UserAnswerState, selectedAnswer: null };
    if (stagedOption && stagedOption.questionId === question.id) {
      return {
        answerState: stagedOption.answerState,
        selectedAnswer: stagedOption.selectedAnswer,
      };
    }
    return {
      answerState: question.answerState,
      selectedAnswer: question.selectedAnswer,
    };
  }, [question, stagedOption]);

  const nextUnansweredIndex = React.useMemo(() => {
    if (questions.length <= 1) return -1;
    for (let offset = 1; offset < questions.length; offset += 1) {
      const idx = (currentIndex + offset) % questions.length;
      const item = questions[idx];
      if (item && item.answerState !== 'ANSWERED') {
        return idx;
      }
    }
    return -1;
  }, [questions, currentIndex]);

  const handleResolveQuestion = React.useCallback(async () => {
    if (!question || isSaving) return;
    if (stagedOption && stagedOption.questionId === question.id) {
      await onSaveAnswer(question, stagedOption.answerState, stagedOption.selectedAnswer);
      setStagedOption(null);
    }
    setRevealedIds((prev) => {
      const next = new Set(prev);
      next.add(question.id);
      return next;
    });
  }, [question, isSaving, stagedOption, onSaveAnswer]);

  // Atalhos de teclado seguros (nao disparam dentro de inputs/textareas/selects)
  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowLeft' && hasPrev) {
        event.preventDefault();
        onSelectIndex(currentIndex - 1);
      } else if (event.key === 'ArrowRight' && hasNext) {
        event.preventDefault();
        onSelectIndex(currentIndex + 1);
      } else if (event.key === 'Enter' && question) {
        const hasPendingChange = stagedOption?.questionId === question.id;
        if (hasPendingChange || (trainingMode && !isRevealed)) {
          event.preventDefault();
          void handleResolveQuestion();
        }
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [
    onClose,
    onSelectIndex,
    currentIndex,
    hasPrev,
    hasNext,
    trainingMode,
    isRevealed,
    question,
    stagedOption,
    handleResolveQuestion,
  ]);

  // Trava scroll do fundo enquanto o visualizador esta aberto
  React.useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  if (!question) return null;

  const isBoolean = question.questionType === 'TRUE_FALSE';
  const options: Array<{ badge: string; value: string; text: string }> = isBoolean
    ? [
        { badge: 'C', value: 'TRUE', text: 'Certo' },
        { badge: 'E', value: 'FALSE', text: 'Errado' },
      ]
    : question.options.length > 0
      ? question.options.map((opt) => ({
          badge: opt.key.toUpperCase(),
          value: opt.key.toUpperCase(),
          text: opt.text ?? opt.key,
        }))
      : ['A', 'B', 'C', 'D', 'E'].map((k) => ({ badge: k, value: k, text: `Alternativa ${k}` }));

  const allMaterials = parseMaterialBlocks(question.complementaryContent);
  const instructionBlocks = allMaterials.filter((b) => b.isInstruction);
  const supportBlocks = allMaterials.filter((b) => !b.isInstruction);

  const pathParts = question.classification?.fullPath
    ? question.classification.fullPath.split(' > ').map((s) => normalizeSubjectDisplayName(s))
    : [];
  const subjectName = pathParts[0] ?? 'Sem matéria definida';
  const topicBreadcrumb = pathParts.slice(1).join(' › ') || 'Geral';
  const positions = extractPositionsFromDescription(exam.description);

  const provenanceText = [
    exam.board ? exam.board.toUpperCase() : null,
    exam.examYear ? String(exam.examYear) : null,
    [exam.contestName || exam.institution, positions].filter(Boolean).join(' / ') || null,
  ]
    .filter(Boolean)
    .join(' - ');

  const normalizedOfficial = question.officialAnswer?.trim().toUpperCase() ?? null;
  const normalizedSelected = activeSelection.selectedAnswer?.trim().toUpperCase() ?? null;
  const badgeMeta = OUTCOME_BADGE[question.evaluation.outcome];
  const hasStagedForCurrent = stagedOption?.questionId === question.id;

  function handleSelectOption(value: string) {
    if (!question || isSaving) return;
    setStagedOption({
      questionId: question.id,
      answerState: 'ANSWERED',
      selectedAnswer: value,
    });
  }

  async function handleClearToBlank() {
    if (!question || isSaving) return;
    setStagedOption(null);
    await onSaveAnswer(question, 'BLANK', null);
    if (trainingMode) {
      setRevealedIds((prev) => {
        const next = new Set(prev);
        next.add(question.id);
        return next;
      });
    }
  }

  const canResolve =
    !isSaving &&
    (hasStagedForCurrent ||
      (trainingMode && !isRevealed && activeSelection.answerState !== 'MISSING'));

  const toolbarBtnClass =
    'inline-flex h-8 w-9 items-center justify-center rounded-sm border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)] disabled:cursor-not-allowed disabled:opacity-40';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Visualizador da Questão ${question.questionNumber}`}
      onClick={onClose}
      className="scroll-stable fixed inset-0 z-[60] overflow-y-auto bg-[var(--bg-canvas)]/95 px-2.5 py-3 backdrop-blur-sm sm:px-5 sm:py-5"
    >
      <div
        onClick={(ev) => ev.stopPropagation()}
        className="mx-auto w-full max-w-6xl overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] shadow-sm"
      >
        {/* FAIXA 1 — CABECALHO SUPERIOR */}
        <header className="flex flex-col gap-3 border-b border-[var(--border-subtle)] px-4 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:px-6">
          <div className="flex min-w-0 items-start gap-3.5">
            <button
              type="button"
              onClick={onClose}
              title="Voltar para lista de questões"
              aria-label="Voltar para lista de questões"
              className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[var(--brand-primary)] to-indigo-600 text-white shadow-sm transition-opacity hover:opacity-90"
            >
              <PrismCompactLogo />
            </button>

            <div className="min-w-0 space-y-0.5">
              <p className="text-sm text-[var(--text-primary)] tabular-nums sm:text-[15px]">
                <span className="font-semibold">
                  Questão {currentIndex + 1} de {totalInSlice}
                </span>{' '}
                <span className="text-xs text-[var(--text-secondary)]">
                  ({summary.answeredQuestions} Resolvidas,{' '}
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    {summary.correctCount} {summary.correctCount === 1 ? 'Acerto' : 'Acertos'}
                  </span>{' '}
                  e{' '}
                  <span className="font-semibold text-rose-600 dark:text-rose-400">
                    {summary.incorrectCount} {summary.incorrectCount === 1 ? 'Erro' : 'Erros'}
                  </span>
                  )
                </span>
              </p>

              <p className="truncate text-xs text-[var(--text-secondary)]">
                Matéria:{' '}
                <span className="font-medium text-blue-600 underline decoration-blue-600/50 underline-offset-2 dark:text-blue-400 dark:decoration-blue-400/50">
                  {subjectName}
                </span>
              </p>

              <p className="truncate text-xs text-[var(--text-secondary)]">
                Assunto:{' '}
                <span className="text-blue-600 underline decoration-blue-600/50 underline-offset-2 dark:text-blue-400 dark:decoration-blue-400/50">
                  {topicBreadcrumb}
                </span>
              </p>
            </div>
          </div>

          {/* Acoes minimalistas a direita */}
          <div className="flex shrink-0 items-center gap-1.5 self-end sm:self-center">
            {instructionBlocks.length > 0 ? (
              <button
                type="button"
                onClick={() => setShowInstructions((p) => !p)}
                aria-expanded={showInstructions}
                title="Ver instruções gerais da prova"
                aria-label="Ver instruções gerais da prova"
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

            <button
              type="button"
              onClick={() => {
                setTrainingMode((prev) => {
                  const next = !prev;
                  if (next) setRevealedIds(new Set());
                  return next;
                });
              }}
              aria-pressed={trainingMode}
              title={
                trainingMode
                  ? 'Modo treino ativo (gabarito oculto até resolver)'
                  : 'Ativar modo treino (ocultar gabarito)'
              }
              aria-label={
                trainingMode ? 'Mostrar gabarito automaticamente' : 'Ocultar gabarito (modo treino)'
              }
              className={cn(
                'inline-flex h-8 w-8 items-center justify-center rounded-sm border transition-colors',
                trainingMode
                  ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]',
              )}
            >
              {trainingMode ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              title="Sair e voltar para lista de questões (Esc)"
              aria-label="Sair do visualizador de questões"
              className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span>Sair</span>
            </button>
          </div>
        </header>

        {/* FAIXA 2 — BARRA DE PROCEDENCIA E NAVEGACAO */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-slate-50/90 px-4 py-2.5 sm:px-6 dark:bg-white/[0.03]">
          <div
            className="flex min-w-0 items-center gap-1.5 text-xs sm:text-sm"
            title={`#${question.questionNumber} ${provenanceText}`}
          >
            <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
            <span className="shrink-0 font-bold text-blue-600 tabular-nums dark:text-blue-400">
              #{question.questionNumber}
            </span>
            {provenanceText ? (
              <span className="truncate font-semibold text-[var(--text-primary)]">
                {provenanceText}
              </span>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={!hasPrev}
              onClick={() => onSelectIndex(currentIndex - 1)}
              title="Questão anterior (←)"
              aria-label="Questão anterior"
              className={toolbarBtnClass}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={!hasNext}
              onClick={() => onSelectIndex(currentIndex + 1)}
              title="Próxima questão (→)"
              aria-label="Próxima questão"
              className={toolbarBtnClass}
            >
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* FAIXA 3 — CORPO DA QUESTAO, ALTERNATIVAS E ACOES */}
        <div className="px-4 py-6 sm:px-8 sm:py-7">
          {/* Painel opcional de instrucoes gerais da prova */}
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

          {/* Textos de apoio e enunciado */}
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

            {question.statement ? (
              <p className="text-[15px] leading-relaxed whitespace-pre-line text-[var(--text-primary)] sm:text-base">
                {question.statement}
              </p>
            ) : (
              <div className="flex items-start gap-2 rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3.5 text-xs text-[var(--text-secondary)]">
                <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Esta prova foi importada sem o texto integral do enunciado. Você ainda pode marcar
                  suas respostas e conferir o gabarito normalmente abaixo.
                </span>
              </div>
            )}
          </div>

          {/* Alternativas — linhas retangulares coladas estilo TEC */}
          <div
            role="group"
            aria-label="Alternativas da questão"
            className="mt-6 border-t border-[var(--border-subtle)]"
          >
            {options.map((opt) => {
              const isSelected =
                activeSelection.answerState === 'ANSWERED' &&
                (normalizedSelected === opt.value ||
                  formatAnswerLabel(normalizedSelected, question.questionType) === opt.text);
              const isOfficial =
                !question.isVoid &&
                normalizedOfficial !== null &&
                (normalizedOfficial === opt.value ||
                  formatAnswerLabel(normalizedOfficial, question.questionType) === opt.text);

              const showRevealed = isRevealed && !hasStagedForCurrent;
              const showAsCorrect = showRevealed && isOfficial;
              const showAsIncorrect = showRevealed && isSelected && !isOfficial && !question.isVoid;

              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={isSaving}
                  onClick={() => handleSelectOption(opt.value)}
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

          {/* Botao principal RESOLVER QUESTAO + feedback inline */}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={!canResolve}
              onClick={() => void handleResolveQuestion()}
              className="inline-flex items-center gap-2 rounded-sm bg-emerald-500 px-5 py-2.5 text-xs font-semibold tracking-wide text-white uppercase transition-colors hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
              RESOLVER QUESTÃO
            </button>

            {isRevealed && !hasStagedForCurrent ? (
              <div className="flex flex-wrap items-center gap-2.5 text-xs tabular-nums">
                <Badge variant={badgeMeta.variant}>
                  <ResultStatusIcon status={question.evaluation.outcome} className="h-3.5 w-3.5" />
                  <span className="ml-1">{badgeMeta.label}</span>
                </Badge>
                <span className="font-semibold text-[var(--text-primary)]">
                  {formatPointsSigned(question.evaluation.awardedPoints)} pt
                </span>
                <span className="text-[var(--text-secondary)]">
                  Gabarito:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {question.isVoid
                      ? 'Anulada'
                      : formatAnswerLabel(normalizedOfficial, question.questionType)}
                  </strong>
                </span>
              </div>
            ) : hasStagedForCurrent ? (
              <span className="text-xs text-[var(--text-secondary)]">
                Clique em <strong>RESOLVER QUESTÃO</strong> (ou pressione Enter) para confirmar.
              </span>
            ) : (
              <span className="text-xs text-[var(--text-secondary)]">
                Modo treino ativo — selecione uma alternativa e clique em resolver.
              </span>
            )}
          </div>

          {/* Barra de ferramentas compacta alinhada a esquerda */}
          <div className="mt-4 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={!hasPrev}
              onClick={() => onSelectIndex(currentIndex - 1)}
              title="Questão anterior (←)"
              aria-label="Questão anterior"
              className={toolbarBtnClass}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              disabled={!hasNext}
              onClick={() => onSelectIndex(currentIndex + 1)}
              title="Próxima questão (→)"
              aria-label="Próxima questão"
              className={toolbarBtnClass}
            >
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              disabled={isSaving}
              onClick={() => void handleClearToBlank()}
              title="Deixar em branco / limpar resposta"
              aria-label="Deixar em branco"
              className={cn(
                toolbarBtnClass,
                activeSelection.answerState === 'BLANK' &&
                  !hasStagedForCurrent &&
                  'border-[var(--brand-primary)] text-[var(--brand-primary)]',
              )}
            >
              <Eraser className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              disabled={nextUnansweredIndex < 0}
              onClick={() => {
                if (nextUnansweredIndex >= 0) onSelectIndex(nextUnansweredIndex);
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
    </div>
  );
}
