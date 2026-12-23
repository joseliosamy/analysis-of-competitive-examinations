'use client';

import * as React from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  EyeOff,
  FileText,
  Info,
  Loader2,
} from 'lucide-react';
import { RESULT_STATUS_META, ResultStatusIcon } from '@/components/results/result-status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
  content: string;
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
        content,
      };
    }

    textIdx += 1;
    return {
      id: `mat-${idx}`,
      label: textIdx === 1 && parts.length === 1 ? 'Texto de apoio' : `Texto de apoio ${textIdx}`,
      isInstruction: false,
      content,
    };
  });
}

function extractPositionsFromDescription(description: string | null): string | null {
  if (!description) return null;
  const match = /^Cargo\(s\):\s*(.+)$/i.exec(description.trim());
  return match?.[1]?.trim() ?? null;
}

function MaterialCard({ block }: { block: MaterialBlock }) {
  // Textos e situacoes hipoteticas iniciam expandidos; instrucoes gerais iniciam recolhidas.
  const [expanded, setExpanded] = React.useState(!block.isInstruction);

  return (
    <div className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/70">
      <button
        type="button"
        onClick={() => setExpanded((p) => !p)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
      >
        <span className="inline-flex items-center gap-1.5">
          {block.isInstruction ? (
            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--brand-primary)]" aria-hidden="true" />
          )}
          {block.label}
        </span>
        {expanded ? (
          <ChevronUp className="h-4 w-4 shrink-0" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
        )}
      </button>
      {expanded ? (
        <div className="border-t border-[var(--border-subtle)] px-4 py-3.5 text-sm leading-relaxed whitespace-pre-line text-[var(--text-primary)]/90">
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

  const isRevealed = question
    ? !trainingMode || revealedIds.has(question.id)
    : true;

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

  const handleConfirm = React.useCallback(async () => {
    if (!question) return;
    if (stagedOption && stagedOption.questionId === question.id) {
      await onSaveAnswer(question, stagedOption.answerState, stagedOption.selectedAnswer);
      setStagedOption(null);
    }
    setRevealedIds((prev) => {
      const next = new Set(prev);
      next.add(question.id);
      return next;
    });
  }, [question, stagedOption, onSaveAnswer]);

  // Atalhos de teclado seguros (ignoram inputs/textareas/selects)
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
      } else if (event.key === 'Enter' && trainingMode && !isRevealed && question) {
        event.preventDefault();
        void handleConfirm();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, onSelectIndex, currentIndex, hasPrev, hasNext, trainingMode, isRevealed, question, handleConfirm]);

  // Trava scroll da pagina principal enquanto o visualizador esta aberto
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

  const materialBlocks = parseMaterialBlocks(question.complementaryContent);
  const pathParts = question.classification?.fullPath
    ? question.classification.fullPath.split(' > ').map((s) => normalizeSubjectDisplayName(s))
    : [];
  const subjectName = pathParts[0] ?? 'Sem matéria definida';
  const topicBreadcrumb = pathParts.slice(1).join(' › ');
  const positions = extractPositionsFromDescription(exam.description);

  const originParts = [
    `#${question.questionNumber}`,
    exam.board,
    exam.examYear ? String(exam.examYear) : null,
    exam.contestName || exam.institution,
    positions,
  ].filter(Boolean);

  const normalizedOfficial = question.officialAnswer?.trim().toUpperCase() ?? null;
  const normalizedSelected = activeSelection.selectedAnswer?.trim().toUpperCase() ?? null;
  const badgeMeta = OUTCOME_BADGE[question.evaluation.outcome];
  const hasStagedForCurrent = stagedOption?.questionId === question.id;

  async function handleOptionClick(value: string) {
    if (!question || isSaving) return;
    if (trainingMode && !isRevealed) {
      setStagedOption({
        questionId: question.id,
        answerState: 'ANSWERED',
        selectedAnswer: value,
      });
      return;
    }
    await onSaveAnswer(question, 'ANSWERED', value);
  }

  async function handleBlankClick() {
    if (!question || isSaving) return;
    if (trainingMode && !isRevealed) {
      setStagedOption({
        questionId: question.id,
        answerState: 'BLANK',
        selectedAnswer: null,
      });
      return;
    }
    await onSaveAnswer(question, 'BLANK', null);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Visualizador da Questão ${question.questionNumber}`}
      className="fixed inset-0 z-[60] flex flex-col bg-[var(--bg-canvas)]/96 backdrop-blur-md"
    >
      {/* CABECALHO SUPERIOR FIXO */}
      <header className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-solid)]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Voltar para lista</span>
              <span className="sm:hidden">Lista</span>
            </button>

            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--text-primary)] tabular-nums sm:text-sm">
                Questão {currentIndex + 1} de {totalInSlice}
              </p>
              <p className="hidden text-[11px] text-[var(--text-secondary)] tabular-nums sm:block">
                {summary.answeredQuestions} respondidas · {summary.correctCount} acertos ·{' '}
                {summary.incorrectCount} erros
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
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
              title="Ocultar gabarito ao responder (modo treino)"
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors',
                trainingMode
                  ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              {trainingMode ? (
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="hidden md:inline">
                {trainingMode ? 'Gabarito oculto' : 'Ocultar gabarito'}
              </span>
            </button>

            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!hasPrev}
                onClick={() => onSelectIndex(currentIndex - 1)}
                aria-label="Questão anterior"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Anterior</span>
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!hasNext}
                onClick={() => onSelectIndex(currentIndex + 1)}
                aria-label="Próxima questão"
              >
                <span className="hidden sm:inline">Próxima</span>
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </div>
      </header>

      {/* CORPO ROLAVEL */}
      <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-7">
        <div className="mx-auto max-w-4xl space-y-5">
          {/* Card principal da questao */}
          <article className="rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] p-5 shadow-sm sm:p-7">
            {/* Materia e caminho */}
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-[var(--brand-primary)] dark:text-sky-400">
                    {subjectName}
                  </span>
                  {topicBreadcrumb ? (
                    <span className="text-xs text-[var(--text-secondary)]">› {topicBreadcrumb}</span>
                  ) : null}
                </div>
                <p className="text-xs text-[var(--text-muted)] tabular-nums">
                  {originParts.join(' · ')}
                </p>
              </div>

              {isRevealed ? (
                <div className="flex shrink-0 items-center gap-2">
                  <Badge variant={badgeMeta.variant}>
                    <ResultStatusIcon status={question.evaluation.outcome} className="h-3.5 w-3.5" />
                    <span className="ml-1">{badgeMeta.label}</span>
                  </Badge>
                  <span className="text-xs font-semibold text-[var(--text-primary)] tabular-nums">
                    {formatPointsSigned(question.evaluation.awardedPoints)} pt
                  </span>
                </div>
              ) : (
                <Badge variant="neutral">Modo treino</Badge>
              )}
            </div>

            {/* Materiais compartilhados / Textos de apoio */}
            {materialBlocks.length > 0 ? (
              <div className="mt-5 space-y-2.5">
                {materialBlocks.map((block) => (
                  <MaterialCard key={block.id} block={block} />
                ))}
              </div>
            ) : null}

            {/* Enunciado integral */}
            <div className="mt-5">
              {question.statement ? (
                <p className="text-[15px] leading-relaxed whitespace-pre-line text-[var(--text-primary)] sm:text-base">
                  {question.statement}
                </p>
              ) : (
                <div className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3.5 text-xs text-[var(--text-secondary)]">
                  <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    Esta prova foi importada sem o texto integral do enunciado. Os controles de
                    resposta e o cálculo de pontuação funcionam normalmente abaixo.
                  </span>
                </div>
              )}
            </div>

            {/* Alternativas interativas */}
            <div className="mt-6 space-y-2.5" role="group" aria-label="Alternativas da questão">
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

                const showAsCorrect = isRevealed && isOfficial;
                const showAsIncorrect = isRevealed && isSelected && !isOfficial && !question.isVoid;

                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={isSaving}
                    onClick={() => void handleOptionClick(opt.value)}
                    className={cn(
                      'flex w-full items-start gap-3 rounded-[var(--radius-md)] border p-3.5 text-left transition-all disabled:opacity-60',
                      showAsCorrect
                        ? 'border-[var(--status-correct-border)] bg-[var(--status-correct-bg)]'
                        : showAsIncorrect
                          ? 'border-[var(--status-incorrect-border)] bg-[var(--status-incorrect-bg)]'
                          : isSelected
                            ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-subtle)]/70',
                    )}
                  >
                    <span
                      className={cn(
                        'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-bold transition-colors',
                        showAsCorrect
                          ? 'border-[var(--status-correct-fg)] bg-[var(--status-correct-fg)] text-white'
                          : showAsIncorrect
                            ? 'border-[var(--status-incorrect-fg)] bg-[var(--status-incorrect-fg)] text-white'
                            : isSelected
                              ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                              : 'border-[var(--border-strong)] bg-[var(--bg-surface-solid)] text-[var(--text-primary)]',
                      )}
                    >
                      {opt.badge}
                    </span>
                    <span className="flex-1 text-sm leading-relaxed text-[var(--text-primary)]">
                      {opt.text}
                    </span>
                    {isRevealed && isOfficial ? (
                      <span className={cn('shrink-0 text-xs font-semibold', RESULT_STATUS_META.CORRECT.textClass)}>
                        Gabarito
                      </span>
                    ) : null}
                    {showAsIncorrect ? (
                      <span className={cn('shrink-0 text-xs font-semibold', RESULT_STATUS_META.INCORRECT.textClass)}>
                        Sua marcação
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            {/* Barra de acoes: Deixar em branco + Resolver Questao (modo treino) */}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleBlankClick()}
                  className={cn(
                    'inline-flex h-9 items-center rounded-full border px-3.5 text-xs font-medium transition-colors disabled:opacity-60',
                    activeSelection.answerState === 'BLANK'
                      ? 'border-[var(--text-secondary)] bg-[var(--text-secondary)] text-white'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                  )}
                >
                  Deixar em branco
                </button>
                {isSaving ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--brand-primary)]" />
                    Salvando...
                  </span>
                ) : null}
              </div>

              {trainingMode && !isRevealed ? (
                <Button
                  type="button"
                  disabled={isSaving || (!hasStagedForCurrent && activeSelection.answerState === 'MISSING')}
                  onClick={() => void handleConfirm()}
                >
                  Resolver Questão
                </Button>
              ) : isRevealed && question.isVoid ? (
                <span className="text-xs font-medium text-[var(--status-void-fg)]">
                  Questão anulada pela banca
                </span>
              ) : isRevealed && normalizedOfficial ? (
                <span className="text-xs text-[var(--text-secondary)]">
                  Gabarito oficial:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {formatAnswerLabel(normalizedOfficial, question.questionType)}
                  </strong>
                </span>
              ) : null}
            </div>
          </article>
        </div>
      </div>

      {/* RODAPE DE NAVEGACAO */}
      <footer className="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-solid)]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!hasPrev}
            onClick={() => onSelectIndex(currentIndex - 1)}
          >
            <ChevronLeft className="mr-1 h-4 w-4" aria-hidden="true" />
            Anterior
          </Button>

          <p className="hidden text-xs text-[var(--text-muted)] sm:block">
            Atalhos: <kbd className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10px]">←</kbd>{' '}
            <kbd className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10px]">→</kbd> navegar ·{' '}
            <kbd className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10px]">Enter</kbd> confirmar
          </p>

          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={!hasNext}
            onClick={() => onSelectIndex(currentIndex + 1)}
          >
            Próxima
            <ChevronRight className="ml-1 h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </footer>
    </div>
  );
}
