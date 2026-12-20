'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Ban,
  BarChart3,
  CheckCircle2,
  CircleDashed,
  ClipboardEdit,
  FolderTree,
  HelpCircle,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Target,
  XCircle,
} from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import type { VoidPolicy } from '@/modules/assessment/engine';
import type {
  ExamAssessmentDetailDto,
  ExamQuestionAssessmentItemDto,
} from '@/modules/assessment/service';
import {
  EXAM_STATUS_META,
  formatPctOrDash,
  formatScorePtBr,
  OUTCOME_META,
  VOID_POLICY_LABELS,
} from './formatters';
import { TaxonomyPerformanceTree } from './taxonomy-performance-tree';

interface ExamAssessmentWorkspaceProps {
  initialDetail: ExamAssessmentDetailDto;
}

type AssessmentTab = 'solve' | 'results' | 'taxonomy' | 'scoring';

export function ExamAssessmentWorkspace({ initialDetail }: ExamAssessmentWorkspaceProps) {
  const [detail, setDetail] = React.useState<ExamAssessmentDetailDto>(initialDetail);
  const [activeTab, setActiveTab] = React.useState<AssessmentTab>(() =>
    initialDetail.exam.status === 'ANALYZED' || initialDetail.exam.status === 'CORRECTED'
      ? 'results'
      : 'solve',
  );
  const [currentIndex, setCurrentIndex] = React.useState(0);

  // Estado de salvamento de resposta
  const [savingQuestionId, setSavingQuestionId] = React.useState<string | null>(null);
  const [lastSavedQuestionNumber, setLastSavedQuestionNumber] = React.useState<number | null>(null);
  const [saveError, setSaveError] = React.useState<string | null>(null);

  // Estado de conclusao / reavaliacao
  const [isEvaluating, setIsEvaluating] = React.useState(false);
  const [evaluateMessage, setEvaluateMessage] = React.useState<{
    variant: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  // Formulario de regras de pontuacao
  const [pointsCorrectStr, setPointsCorrectStr] = React.useState(() =>
    String(initialDetail.exam.scoring.pointsPerCorrect),
  );
  const [pointsWrongStr, setPointsWrongStr] = React.useState(() =>
    String(initialDetail.exam.scoring.pointsPerWrong),
  );
  const [pointsBlankStr, setPointsBlankStr] = React.useState(() =>
    String(initialDetail.exam.scoring.pointsPerBlank),
  );
  const [voidPolicy, setVoidPolicy] = React.useState<VoidPolicy>(
    initialDetail.exam.scoring.voidPolicy,
  );
  const [allowNegativeScore, setAllowNegativeScore] = React.useState<boolean>(
    initialDetail.exam.scoring.allowNegativeScore,
  );
  const [isSavingScoring, setIsSavingScoring] = React.useState(false);

  const totalQuestions = detail.questions.length;
  const safeIndex = totalQuestions > 0 ? Math.min(currentIndex, totalQuestions - 1) : 0;
  const currentQuestion = detail.questions[safeIndex] ?? null;

  const answeredInputCount = detail.questions.filter((q) => q.answerState === 'ANSWERED').length;
  const blankInputCount = detail.questions.filter((q) => q.answerState === 'BLANK').length;
  const missingInputCount = detail.questions.filter((q) => q.answerState === 'MISSING').length;

  const statusMeta = EXAM_STATUS_META[detail.exam.status] ?? {
    label: detail.exam.status,
    variant: 'neutral' as const,
  };

  async function persistQuestionAnswer(
    question: ExamQuestionAssessmentItemDto,
    answerState: 'ANSWERED' | 'BLANK' | 'MISSING',
    selectedAnswer: string | null,
  ) {
    setSaveError(null);
    setEvaluateMessage(null);
    setSavingQuestionId(question.id);

    try {
      const response = await fetch(`/api/exams/${detail.exam.id}/questions/${question.id}/answer`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          answerState,
          selectedAnswer,
          expectedVersion: question.version,
        }),
      });

      const payload = (await response.json()) as {
        ok: boolean;
        data?: {
          question: ExamQuestionAssessmentItemDto;
          examStatus: string;
          summary: ExamAssessmentDetailDto['summary'];
          taxonomyRollup: ExamAssessmentDetailDto['taxonomyRollup'];
          lastSnapshot: ExamAssessmentDetailDto['lastSnapshot'];
        };
        error?: { message: string };
      };

      if (!response.ok || !payload.ok || !payload.data) {
        setSaveError(payload.error?.message ?? 'Não foi possível salvar a resposta no servidor.');
        return;
      }

      const data = payload.data;
      // Somente atualiza o estado visual APOS confirmacao real do backend!
      setDetail((prev) => ({
        ...prev,
        exam: {
          ...prev.exam,
          status: data.examStatus,
        },
        summary: data.summary,
        taxonomyRollup: data.taxonomyRollup,
        lastSnapshot: data.lastSnapshot,
        questions: prev.questions.map((q) => (q.id === data.question.id ? data.question : q)),
      }));
      setLastSavedQuestionNumber(question.questionNumber);
    } catch {
      setSaveError('Falha de comunicação ao salvar a resposta. Verifique sua conexão.');
    } finally {
      setSavingQuestionId(null);
    }
  }

  async function handleConcludeEvaluation() {
    setIsEvaluating(true);
    setEvaluateMessage(null);
    setSaveError(null);

    try {
      const response = await fetch(`/api/exams/${detail.exam.id}/evaluate`, {
        method: 'POST',
      });
      const payload = (await response.json()) as {
        ok: boolean;
        data?: { detail: ExamAssessmentDetailDto };
        error?: { message: string };
      };

      if (!response.ok || !payload.ok || !payload.data) {
        setEvaluateMessage({
          variant: 'error',
          text: payload.error?.message ?? 'Falha ao concluir a avaliação da prova.',
        });
        return;
      }

      setDetail(payload.data.detail);
      setActiveTab('results');
      setEvaluateMessage({
        variant: 'success',
        text: 'Avaliação concluída e snapshot reproduzível registrado no servidor.',
      });
    } catch {
      setEvaluateMessage({
        variant: 'error',
        text: 'Erro de conexão ao processar a avaliação.',
      });
    } finally {
      setIsEvaluating(false);
    }
  }

  async function handleUpdateScoring(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setEvaluateMessage(null);

    const pc = Number(pointsCorrectStr.replace(',', '.'));
    const pw = Number(pointsWrongStr.replace(',', '.'));
    const pb = Number(pointsBlankStr.replace(',', '.'));

    if (!Number.isFinite(pc) || !Number.isFinite(pw) || !Number.isFinite(pb)) {
      setEvaluateMessage({
        variant: 'error',
        text: 'Informe valores numéricos válidos para as pontuações.',
      });
      return;
    }

    setIsSavingScoring(true);
    try {
      const response = await fetch(`/api/exams/${detail.exam.id}/scoring`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pointsPerCorrect: pc,
          pointsPerWrong: pw,
          pointsPerBlank: pb,
          voidPolicy,
          allowNegativeScore,
          expectedVersion: detail.exam.version,
        }),
      });

      const payload = (await response.json()) as {
        ok: boolean;
        data?: { detail: ExamAssessmentDetailDto };
        error?: { message: string };
      };

      if (!response.ok || !payload.ok || !payload.data) {
        setEvaluateMessage({
          variant: 'error',
          text: payload.error?.message ?? 'Não foi possível salvar a configuração de pontuação.',
        });
        return;
      }

      setDetail(payload.data.detail);
      setEvaluateMessage({
        variant: 'success',
        text: 'Regras de pontuação atualizadas e resultados recalculados no servidor.',
      });
    } catch {
      setEvaluateMessage({
        variant: 'error',
        text: 'Erro de conexão ao atualizar as regras de pontuação.',
      });
    } finally {
      setIsSavingScoring(false);
    }
  }

  function renderOutcomeBadge(outcome: ExamQuestionAssessmentItemDto['evaluation']['outcome']) {
    const meta = OUTCOME_META[outcome];
    return (
      <Badge variant={meta.variant}>
        {outcome === 'CORRECT' ? (
          <CheckCircle2 className="mr-1 h-3 w-3" aria-hidden="true" />
        ) : outcome === 'INCORRECT' ? (
          <XCircle className="mr-1 h-3 w-3" aria-hidden="true" />
        ) : outcome === 'BLANK' ? (
          <CircleDashed className="mr-1 h-3 w-3" aria-hidden="true" />
        ) : outcome === 'VOID' ? (
          <Ban className="mr-1 h-3 w-3" aria-hidden="true" />
        ) : (
          <HelpCircle className="mr-1 h-3 w-3" aria-hidden="true" />
        )}
        {meta.label}
      </Badge>
    );
  }

  return (
    <div className="space-y-6">
      {/* Breadcrumb e Cabecalho da Prova */}
      <div className="space-y-2">
        <nav aria-label="Navegação da prova" className="text-xs text-[var(--text-secondary)]">
          <Link href="/exams" className="font-medium text-[var(--brand-primary)] hover:underline">
            Provas e Avaliações
          </Link>{' '}
          / <span className="text-[var(--text-primary)]">{detail.exam.name}</span>
        </nav>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                {detail.exam.name}
              </h1>
              <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
            </div>
            <p className="mt-1 text-xs text-[var(--text-secondary)] tabular-nums">
              {[detail.exam.contestName, detail.exam.board].filter(Boolean).join(' · ') ||
                'Sem banca informada'}{' '}
              · Data: {detail.exam.takenAt} · Regra: +
              {formatScorePtBr(detail.exam.scoring.pointsPerCorrect)} /{' '}
              {formatScorePtBr(detail.exam.scoring.pointsPerWrong)} /{' '}
              {formatScorePtBr(detail.exam.scoring.pointsPerBlank)} · Anuladas:{' '}
              {VOID_POLICY_LABELS[detail.exam.scoring.voidPolicy]}
            </p>
          </div>

          <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:flex-row">
            <Link
              href={`/simulator?examId=${detail.exam.id}`}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium whitespace-nowrap text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]"
            >
              <Target className="h-3.5 w-3.5" aria-hidden="true" />
              Comparar nota com concursos
            </Link>
            <Button
              type="button"
              onClick={handleConcludeEvaluation}
              disabled={isEvaluating || totalQuestions === 0}
              className="w-full shrink-0 whitespace-nowrap sm:w-auto"
            >
              {isEvaluating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Calculando...
                </>
              ) : detail.exam.status === 'ANALYZED' || detail.exam.status === 'CORRECTED' ? (
                <>
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Reavaliar Prova
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Concluir Avaliação
                </>
              )}
            </Button>
          </div>
        </div>
      </div>

      {/* Abas */}
      <div
        role="tablist"
        aria-label="Visões da avaliação"
        className="flex flex-wrap gap-2 border-b border-[var(--border-subtle)] pb-3"
      >
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === 'solve'}
          variant={activeTab === 'solve' ? 'primary' : 'outline'}
          size="sm"
          onClick={() => setActiveTab('solve')}
        >
          <ClipboardEdit className="h-3.5 w-3.5" aria-hidden="true" />
          Resolução e Respostas ({answeredInputCount + blankInputCount}/{totalQuestions})
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === 'results'}
          variant={activeTab === 'results' ? 'primary' : 'outline'}
          size="sm"
          onClick={() => setActiveTab('results')}
        >
          <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
          Resultado Geral
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === 'taxonomy'}
          variant={activeTab === 'taxonomy' ? 'primary' : 'outline'}
          size="sm"
          onClick={() => setActiveTab('taxonomy')}
        >
          <FolderTree className="h-3.5 w-3.5" aria-hidden="true" />
          Por Matéria e Assunto
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === 'scoring'}
          variant={activeTab === 'scoring' ? 'primary' : 'outline'}
          size="sm"
          onClick={() => setActiveTab('scoring')}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          Regras de Pontuação
        </Button>
      </div>

      {evaluateMessage ? (
        <Alert
          variant={evaluateMessage.variant}
          role={evaluateMessage.variant === 'error' ? 'alert' : 'status'}
        >
          {evaluateMessage.text}
        </Alert>
      ) : null}

      {saveError ? (
        <Alert variant="error" role="alert" className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{saveError}</span>
        </Alert>
      ) : null}

      {/* ABA 1: RESOLUCAO E REGISTRO DE RESPOSTAS */}
      {activeTab === 'solve' ? (
        totalQuestions === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-[var(--text-secondary)]">
              Esta prova não possui questões cadastradas para avaliação.
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Mapa de Navegacao das Questoes */}
            <Card className="lg:col-span-4">
              <CardHeader className="border-b border-[var(--border-subtle)] pb-3">
                <CardTitle>Progresso e Questões</CardTitle>
                <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                  {answeredInputCount} respondida(s) · {blankInputCount} em branco ·{' '}
                  {missingInputCount} não informada(s)
                </p>
              </CardHeader>
              <CardContent className="space-y-4 pt-4">
                <div className="flex flex-wrap gap-1.5">
                  {detail.questions.map((q, idx) => {
                    const isCurrent = idx === safeIndex;
                    const stateClass = q.isVoid
                      ? 'border-purple-300 bg-[var(--status-void-bg)] text-[var(--status-void-fg)]'
                      : q.answerState === 'ANSWERED'
                        ? 'border-blue-400 bg-blue-50 text-[var(--brand-primary)] font-semibold'
                        : q.answerState === 'BLANK'
                          ? 'border-slate-400 bg-[var(--status-blank-bg)] text-[var(--status-blank-fg)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]';

                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => setCurrentIndex(idx)}
                        aria-label={`Ir para questão ${q.questionNumber} (${
                          q.isVoid
                            ? 'Anulada'
                            : q.answerState === 'ANSWERED'
                              ? `Respondida: ${q.selectedAnswer}`
                              : q.answerState === 'BLANK'
                                ? 'Em branco'
                                : 'Não informada'
                        })`}
                        aria-current={isCurrent ? 'step' : undefined}
                        className={`inline-flex h-9 min-w-9 items-center justify-center rounded-[var(--radius-sm)] border px-2 text-xs tabular-nums transition-colors ${stateClass} ${
                          isCurrent ? 'ring-2 ring-[var(--focus-ring)]' : ''
                        }`}
                      >
                        {q.questionNumber}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-1 border-t border-[var(--border-subtle)] pt-3 text-[11px] text-[var(--text-secondary)]">
                  <p>
                    <strong>Importante:</strong> Questões não informadas permanecem como{' '}
                    <em>Pendentes</em> e nunca são convertidas automaticamente em branco.
                  </p>
                </div>
              </CardContent>
            </Card>

            {/* Questao Ativa */}
            {currentQuestion ? (
              <Card className="lg:col-span-8">
                <CardHeader className="flex-col items-start gap-2 border-b border-[var(--border-subtle)] pb-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="tabular-nums">
                        Questão #{currentQuestion.questionNumber}
                      </CardTitle>
                      <Badge variant="neutral">{currentQuestion.questionType}</Badge>
                      {currentQuestion.isVoid ? (
                        <Badge variant="void">
                          <Ban className="mr-1 h-3 w-3" aria-hidden="true" />
                          Anulada Oficialmente
                        </Badge>
                      ) : currentQuestion.answerState === 'ANSWERED' ? (
                        <Badge variant="info">Respondida: {currentQuestion.selectedAnswer}</Badge>
                      ) : currentQuestion.answerState === 'BLANK' ? (
                        <Badge variant="blank">
                          <CircleDashed className="mr-1 h-3 w-3" aria-hidden="true" />
                          Deixada em branco
                        </Badge>
                      ) : (
                        <Badge variant="pending">
                          <HelpCircle className="mr-1 h-3 w-3" aria-hidden="true" />
                          Não informada
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">
                      {currentQuestion.classification
                        ? currentQuestion.classification.fullPath
                        : 'Sem classificação taxonômica'}
                    </p>
                  </div>

                  <div className="text-xs text-[var(--text-secondary)]">
                    {savingQuestionId === currentQuestion.id ? (
                      <span className="inline-flex items-center gap-1 font-medium text-[var(--brand-primary)]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        Salvando no servidor...
                      </span>
                    ) : lastSavedQuestionNumber === currentQuestion.questionNumber ? (
                      <span className="inline-flex items-center gap-1 font-medium text-[var(--status-correct-fg)]">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Salvo no servidor
                      </span>
                    ) : null}
                  </div>
                </CardHeader>

                <CardContent className="space-y-5 pt-5">
                  {currentQuestion.isVoid ? (
                    <Alert variant="info">
                      Esta questão foi oficialmente anulada pela banca. Seu tratamento seguirá a
                      política da prova ({VOID_POLICY_LABELS[detail.exam.scoring.voidPolicy]}).
                    </Alert>
                  ) : !currentQuestion.officialAnswer ? (
                    <Alert variant="warning">
                      Esta questão está sem gabarito oficial cadastrado e ficará como{' '}
                      <strong>Pendente</strong> até a regularização do gabarito.
                    </Alert>
                  ) : null}

                  <div className="space-y-2">
                    <p className="text-sm leading-relaxed whitespace-pre-wrap text-[var(--text-primary)]">
                      {currentQuestion.statement ?? 'Enunciado não informado.'}
                    </p>
                    {currentQuestion.complementaryContent ? (
                      <p className="rounded-[var(--radius-sm)] bg-[var(--bg-surface-subtle)] p-3 text-xs whitespace-pre-wrap text-[var(--text-secondary)]">
                        {currentQuestion.complementaryContent}
                      </p>
                    ) : null}
                  </div>

                  {/* Alternativas clicaveis */}
                  <div
                    role="group"
                    aria-label={`Alternativas da questão ${currentQuestion.questionNumber}`}
                    className="space-y-2"
                  >
                    {currentQuestion.options.map((opt) => {
                      const normalizedOptKey = opt.key.trim().toUpperCase();
                      const isSelected =
                        currentQuestion.answerState === 'ANSWERED' &&
                        currentQuestion.selectedAnswer?.toUpperCase() === normalizedOptKey;
                      const isSavingThis = savingQuestionId === currentQuestion.id;

                      return (
                        <button
                          key={normalizedOptKey}
                          type="button"
                          disabled={isSavingThis}
                          aria-pressed={isSelected}
                          onClick={() =>
                            persistQuestionAnswer(currentQuestion, 'ANSWERED', normalizedOptKey)
                          }
                          className={`flex w-full items-start gap-3 rounded-[var(--radius-sm)] border p-3 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none disabled:opacity-60 ${
                            isSelected
                              ? 'border-[var(--brand-primary)] bg-blue-50/70 font-medium text-[var(--text-primary)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]'
                          }`}
                        >
                          <span
                            className={`inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded px-1.5 text-xs font-semibold ${
                              isSelected
                                ? 'bg-[var(--brand-primary)] text-white'
                                : 'bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {normalizedOptKey === 'TRUE'
                              ? 'C'
                              : normalizedOptKey === 'FALSE'
                                ? 'E'
                                : normalizedOptKey}
                          </span>
                          <span className="pt-0.5">
                            {opt.text ??
                              (normalizedOptKey === 'TRUE'
                                ? 'Certo'
                                : normalizedOptKey === 'FALSE'
                                  ? 'Errado'
                                  : normalizedOptKey)}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Acoes explicitas: Deixar em branco e Limpar resposta */}
                  <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-4">
                    <Button
                      type="button"
                      size="sm"
                      variant={currentQuestion.answerState === 'BLANK' ? 'primary' : 'outline'}
                      disabled={savingQuestionId === currentQuestion.id}
                      onClick={() => persistQuestionAnswer(currentQuestion, 'BLANK', null)}
                    >
                      <CircleDashed className="h-3.5 w-3.5" aria-hidden="true" />
                      Deixar em branco
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={
                        savingQuestionId === currentQuestion.id ||
                        currentQuestion.answerState === 'MISSING'
                      }
                      onClick={() => persistQuestionAnswer(currentQuestion, 'MISSING', null)}
                    >
                      Limpar resposta (Não informada)
                    </Button>
                  </div>

                  {/* Navegacao Anterior / Proxima */}
                  <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-4">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={safeIndex <= 0}
                      onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      Anterior
                    </Button>

                    <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                      Questão {safeIndex + 1} de {totalQuestions}
                    </span>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={safeIndex >= totalQuestions - 1}
                      onClick={() => setCurrentIndex((i) => Math.min(totalQuestions - 1, i + 1))}
                    >
                      Próxima
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ) : null}
          </div>
        )
      ) : null}

      {/* ABA 2: RESULTADO GERAL */}
      {activeTab === 'results' ? (
        <div className="space-y-6">
          {detail.summary.pendingCount > 0 ? (
            <Alert variant="warning" className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="text-xs">
                <p className="font-semibold">
                  Avaliação com {detail.summary.pendingCount} questão(ões) pendente(s)
                </p>
                <p className="mt-0.5">
                  Questões sem resposta informada ou sem gabarito oficial permanecem como{' '}
                  <strong>Pendentes</strong> e não contaminam os percentuais de aproveitamento,
                  precisão ou erros.
                </p>
              </div>
            </Alert>
          ) : null}

          {/* KPIs Principais */}
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardContent className="pt-5">
                <dt className="text-xs font-medium text-[var(--text-secondary)]">
                  Pontuação Líquida
                </dt>
                <dd className="mt-1 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                  {formatScorePtBr(detail.summary.netScore)}{' '}
                  <span className="text-sm font-normal text-[var(--text-secondary)]">
                    / {formatScorePtBr(detail.summary.maxPossibleScore)} pts
                  </span>
                </dd>
                <p className="mt-1 text-xs text-[var(--text-secondary)] tabular-nums">
                  Pontuação bruta: {formatScorePtBr(detail.summary.grossScore)} pts
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-5">
                <dt className="text-xs font-medium text-[var(--text-secondary)]">
                  Aproveitamento Geral
                </dt>
                <dd
                  className="mt-1 text-2xl font-bold text-[var(--text-primary)] tabular-nums"
                  title={
                    detail.summary.overallAccuracyPct === null
                      ? 'Nenhuma questão válida avaliada (N/A)'
                      : 'Acertos sobre questões válidas'
                  }
                >
                  {formatPctOrDash(detail.summary.overallAccuracyPct)}
                </dd>
                <p className="mt-1 text-xs text-[var(--text-secondary)] tabular-nums">
                  {detail.summary.correctCount} acerto(s) em {detail.summary.validQuestions}{' '}
                  válida(s)
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-5">
                <dt className="text-xs font-medium text-[var(--text-secondary)]">
                  Precisão nas Respondidas
                </dt>
                <dd
                  className="mt-1 text-2xl font-bold text-[var(--text-primary)] tabular-nums"
                  title={
                    detail.summary.answeredPrecisionPct === null
                      ? 'Nenhuma questão respondida (N/A)'
                      : 'Acertos sobre questões respondidas'
                  }
                >
                  {formatPctOrDash(detail.summary.answeredPrecisionPct)}
                </dd>
                <p className="mt-1 text-xs text-[var(--text-secondary)] tabular-nums">
                  {detail.summary.answeredQuestions} respondida(s) · Taxa resp.:{' '}
                  {formatPctOrDash(detail.summary.responseRatePct)}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-5">
                <dt className="text-xs font-medium text-[var(--text-secondary)]">
                  Distribuição das Questões
                </dt>
                <dd className="mt-2 flex flex-wrap gap-1.5 text-xs tabular-nums">
                  <Badge variant="correct">{detail.summary.correctCount} Corretas</Badge>
                  <Badge variant="incorrect">{detail.summary.incorrectCount} Incorretas</Badge>
                  <Badge variant="blank">{detail.summary.blankCount} Em branco</Badge>
                  <Badge variant="void">{detail.summary.voidCount} Anuladas</Badge>
                  {detail.summary.pendingCount > 0 ? (
                    <Badge variant="pending">{detail.summary.pendingCount} Pendentes</Badge>
                  ) : null}
                </dd>
              </CardContent>
            </Card>
          </dl>

          {/* Comparacao Questao a Questao */}
          <Card>
            <CardHeader className="border-b border-[var(--border-subtle)] pb-3">
              <CardTitle>Conferência por Questão ({detail.questions.length})</CardTitle>
            </CardHeader>
            <CardContent className="divide-y divide-[var(--border-subtle)] pt-2">
              {detail.questions.map((q, idx) => (
                <div
                  key={q.id}
                  className="flex flex-col gap-2 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCurrentIndex(idx);
                          setActiveTab('solve');
                        }}
                        className="font-semibold text-[var(--brand-primary)] tabular-nums hover:underline"
                      >
                        Questão #{q.questionNumber}
                      </button>
                      {renderOutcomeBadge(q.evaluation.outcome)}
                      <span className="text-[var(--text-secondary)]">
                        {q.classification ? q.classification.fullPath : 'Sem classificação'}
                      </span>
                    </div>
                    {q.evaluation.pendingReason ? (
                      <p className="text-[11px] text-[var(--status-pending-fg)]">
                        {q.evaluation.pendingReason}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-3 tabular-nums">
                    <span>
                      Sua resposta:{' '}
                      <strong>
                        {q.answerState === 'ANSWERED'
                          ? q.selectedAnswer
                          : q.answerState === 'BLANK'
                            ? 'Em branco'
                            : 'Não informada'}
                      </strong>
                    </span>
                    <span>
                      Gabarito:{' '}
                      <strong>{q.isVoid ? 'Anulada' : (q.officialAnswer ?? 'Ausente')}</strong>
                    </span>
                    <Badge variant="neutral">
                      {q.evaluation.awardedPoints > 0 ? '+' : ''}
                      {formatScorePtBr(q.evaluation.awardedPoints)} pts
                    </Badge>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Rodape de Reprodutibilidade */}
          <p className="font-mono-code text-[11px] text-[var(--text-muted)]">
            Motor de Avaliação v{detail.engineVersion} · Hash do Gabarito:{' '}
            {detail.officialAnswersHash.slice(0, 16)}…
            {detail.lastSnapshot
              ? ` · Último snapshot: ${new Date(detail.lastSnapshot.evaluatedAt).toLocaleString('pt-BR')} (versão da prova #${detail.lastSnapshot.examVersion})`
              : ' · Avaliação em tempo real (clique em "Concluir Avaliação" para gravar snapshot)'}
          </p>
        </div>
      ) : null}

      {/* ABA 3: DESEMPENHO POR MATERIA E ASSUNTO */}
      {activeTab === 'taxonomy' ? <TaxonomyPerformanceTree rollup={detail.taxonomyRollup} /> : null}

      {/* ABA 4: REGRAS DE PONTUACAO */}
      {activeTab === 'scoring' ? (
        <Card>
          <CardHeader className="border-b border-[var(--border-subtle)] pb-3">
            <CardTitle>Configuração das Regras de Pontuação</CardTitle>
            <p className="text-xs text-[var(--text-secondary)]">
              Alterar os parâmetros abaixo recalcula os resultados de forma controlada e preserva os
              snapshots históricos anteriores em banco.
            </p>
          </CardHeader>
          <CardContent className="pt-5">
            <form onSubmit={handleUpdateScoring} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="scoring-correct"
                    className="block text-xs font-medium text-[var(--text-primary)]"
                  >
                    Pontos por acerto (&ge; 0)
                  </label>
                  <Input
                    id="scoring-correct"
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={pointsCorrectStr}
                    onChange={(e) => setPointsCorrectStr(e.target.value)}
                    disabled={isSavingScoring}
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="scoring-wrong"
                    className="block text-xs font-medium text-[var(--text-primary)]"
                  >
                    Pontos por erro (&le; 0, ex.: -1 ou -0.5)
                  </label>
                  <Input
                    id="scoring-wrong"
                    type="number"
                    step="0.01"
                    max="0"
                    required
                    value={pointsWrongStr}
                    onChange={(e) => setPointsWrongStr(e.target.value)}
                    disabled={isSavingScoring}
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="scoring-blank"
                    className="block text-xs font-medium text-[var(--text-primary)]"
                  >
                    Pontos por questão em branco
                  </label>
                  <Input
                    id="scoring-blank"
                    type="number"
                    step="0.01"
                    required
                    value={pointsBlankStr}
                    onChange={(e) => setPointsBlankStr(e.target.value)}
                    disabled={isSavingScoring}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="scoring-void-policy"
                    className="block text-xs font-medium text-[var(--text-primary)]"
                  >
                    Política para questões anuladas
                  </label>
                  <select
                    id="scoring-void-policy"
                    value={voidPolicy}
                    onChange={(e) => setVoidPolicy(e.target.value as VoidPolicy)}
                    disabled={isSavingScoring}
                    className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
                  >
                    <option value="EXCLUDE_FROM_TOTAL">
                      Excluir do total / denominador (0 pontos)
                    </option>
                    <option value="AWARD_ALL">Atribuir pontuação integral do acerto a todos</option>
                    <option value="CUSTOM_POINTS">
                      Aplicar pontuação personalizada da questão
                    </option>
                  </select>
                </div>

                <div className="flex items-end pb-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      checked={allowNegativeScore}
                      onChange={(e) => setAllowNegativeScore(e.target.checked)}
                      disabled={isSavingScoring}
                      className="h-4 w-4 accent-[var(--brand-primary)]"
                    />
                    Permitir pontuação líquida negativa (desmarque para piso 0,00)
                  </label>
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <Button type="submit" disabled={isSavingScoring}>
                  {isSavingScoring ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Salvando e recalculando...
                    </>
                  ) : (
                    'Salvar Regras e Recalcular'
                  )}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
