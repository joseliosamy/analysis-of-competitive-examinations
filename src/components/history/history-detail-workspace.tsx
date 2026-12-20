'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  CircleDashed,
  ClipboardCheck,
  Edit3,
  FolderTree,
  GitCompare,
  HelpCircle,
  ListChecks,
  RotateCcw,
  ShieldCheck,
  Target,
  Trash2,
  XCircle,
} from 'lucide-react';
import { formatPctOrDash, formatScorePtBr, OUTCOME_META } from '@/components/exams/formatters';
import { TaxonomyPerformanceTree } from '@/components/exams/taxonomy-performance-tree';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { QuestionOutcome } from '@/modules/assessment/engine';
import type { HistoryExamDetailDto } from '@/modules/history/service';
import {
  EVALUATION_MODE_LABELS,
  EXAM_ORIGIN_LABELS,
  formatIsoDatePtBr,
  formatIsoDateTimePtBr,
  HISTORY_VISUAL_STATE_META,
  TRIGGER_REASON_LABELS,
} from './history-formatters';
import {
  DeleteHistoryExamModal,
  type EditableExamMetaTarget,
  EditHistoryMetadataModal,
  ResetPersonalEvaluationModal,
} from './history-manage-modals';

interface HistoryDetailWorkspaceProps {
  initialRecord: HistoryExamDetailDto;
}

type DetailTab = 'taxonomy' | 'questions' | 'integrity';

function OutcomeIcon({ outcome }: { outcome: QuestionOutcome }) {
  switch (outcome) {
    case 'CORRECT':
      return <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'INCORRECT':
      return <XCircle className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'BLANK':
      return <CircleDashed className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'VOID':
      return <Ban className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'PENDING':
      return <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />;
  }
}

export function HistoryDetailWorkspace({ initialRecord }: HistoryDetailWorkspaceProps) {
  const router = useRouter();
  const [record, setRecord] = React.useState<HistoryExamDetailDto>(initialRecord);
  const [activeTab, setActiveTab] = React.useState<DetailTab>('taxonomy');
  const [outcomeFilter, setOutcomeFilter] = React.useState<'ALL' | QuestionOutcome>('ALL');
  const [selectedSnapshotId, setSelectedSnapshotId] = React.useState<string | null>(
    () => initialRecord.snapshots[0]?.id ?? null,
  );
  const [feedback, setFeedback] = React.useState<string | null>(null);

  const [showEditModal, setShowEditModal] = React.useState(false);
  const [showResetModal, setShowResetModal] = React.useState(false);
  const [showDeleteModal, setShowDeleteModal] = React.useState(false);

  const { detail } = record;
  const { exam, summary } = detail;
  const visualMeta = HISTORY_VISUAL_STATE_META[record.visualState];

  async function reloadDetail() {
    try {
      const res = await fetch(`/api/history/${exam.id}`, { cache: 'no-store' });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { record: HistoryExamDetailDto };
      };
      if (res.ok && json.ok && json.data) {
        setRecord(json.data.record);
        setSelectedSnapshotId(json.data.record.snapshots[0]?.id ?? null);
      }
    } catch {
      // Silencioso; estado anterior permanece consistente
    }
  }

  const editableTarget: EditableExamMetaTarget = {
    examId: exam.id,
    name: exam.name,
    contestName: exam.contestName,
    board: exam.board,
    institution: exam.institution,
    examYear: exam.examYear,
    takenAt: exam.takenAt,
    originType: exam.originType,
    description: exam.description,
    version: exam.version,
    totalQuestions: detail.questions.length,
  };

  const filteredQuestions = React.useMemo(() => {
    if (outcomeFilter === 'ALL') return detail.questions;
    return detail.questions.filter((q) => q.evaluation.outcome === outcomeFilter);
  }, [detail.questions, outcomeFilter]);

  const inspectedSnapshot = React.useMemo(
    () => record.snapshots.find((s) => s.id === selectedSnapshotId) ?? record.snapshots[0] ?? null,
    [record.snapshots, selectedSnapshotId],
  );

  return (
    <div className="space-y-6">
      {/* Breadcrumb e retorno */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/history"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Voltar para Histórico
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/simulator?examId=${exam.id}`}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]"
          >
            <Target className="h-3.5 w-3.5" aria-hidden="true" />
            Comparar minha nota com concursos anteriores
          </Link>
          <Link
            href={`/history/compare?ids=${exam.id}`}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]"
          >
            <GitCompare className="h-3.5 w-3.5" aria-hidden="true" />
            Comparar com outra avaliação
          </Link>
          <Link
            href={`/exams/${exam.id}`}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-3.5 text-xs font-medium text-white hover:bg-[var(--brand-primary-hover)]"
          >
            <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Resolver / Editar Respostas
          </Link>
        </div>
      </div>

      {feedback ? (
        <Alert variant="success" className="text-xs">
          {feedback}
        </Alert>
      ) : null}

      {/* Identificacao completa da avaliacao (§6.1 — exibe apenas dados efetivamente cadastrados) */}
      <Card>
        <CardHeader className="border-b border-[var(--border-subtle)] pb-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold text-[var(--text-primary)]">{exam.name}</h1>
                <Badge variant={visualMeta.variant}>{visualMeta.label}</Badge>
                {exam.archivedAt ? <Badge variant="neutral">Arquivada</Badge> : null}
              </div>

              <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                {exam.contestName ? (
                  <div>
                    <dt className="inline font-medium">Concurso: </dt>
                    <dd className="inline">{exam.contestName}</dd>
                  </div>
                ) : null}
                {exam.board ? (
                  <div>
                    <dt className="inline font-medium">Banca: </dt>
                    <dd className="inline">{exam.board}</dd>
                  </div>
                ) : null}
                {exam.institution ? (
                  <div>
                    <dt className="inline font-medium">Órgão: </dt>
                    <dd className="inline">{exam.institution}</dd>
                  </div>
                ) : null}
                {exam.examYear !== null ? (
                  <div>
                    <dt className="inline font-medium">Ano: </dt>
                    <dd className="inline tabular-nums">{exam.examYear}</dd>
                  </div>
                ) : null}
                <div>
                  <dt className="inline font-medium">Tipo: </dt>
                  <dd className="inline">
                    {EXAM_ORIGIN_LABELS[exam.originType] ?? exam.originType}
                  </dd>
                </div>
                <div>
                  <dt className="inline font-medium">Formato: </dt>
                  <dd className="inline">
                    {EVALUATION_MODE_LABELS[exam.evaluationMode] ?? exam.evaluationMode}
                  </dd>
                </div>
              </dl>

              <p className="text-xs text-[var(--text-muted)] tabular-nums">
                Data da realização: {formatIsoDatePtBr(exam.takenAt)}
                {record.completedAt
                  ? ` · Conclusão registrada: ${formatIsoDateTimePtBr(record.completedAt)}`
                  : ''}
                {' · '}Regra aplicada: {record.ruleLabel}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setShowEditModal(true)}
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                Metadados
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setShowResetModal(true)}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Limpar tentativa
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => setShowDeleteModal(true)}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Excluir
              </Button>
            </div>
          </div>
        </CardHeader>

        {/* Resumo dos resultados do motor de avaliacao (§6.2) */}
        <CardContent className="pt-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
              <span className="text-xs text-[var(--text-secondary)]">Aproveitamento</span>
              <p className="mt-1 text-lg font-bold text-[var(--text-primary)] tabular-nums">
                {formatPctOrDash(summary.overallAccuracyPct)}
              </p>
            </div>

            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
              <span className="text-xs text-[var(--text-secondary)]">Precisão</span>
              <p className="mt-1 text-lg font-bold text-[var(--text-primary)] tabular-nums">
                {formatPctOrDash(summary.answeredPrecisionPct)}
              </p>
            </div>

            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
              <span className="text-xs text-[var(--text-secondary)]">Nota Líquida</span>
              <p className="mt-1 text-sm font-bold text-[var(--text-primary)] tabular-nums">
                {formatScorePtBr(summary.netScore)} / {formatScorePtBr(summary.maxPossibleScore)}{' '}
                pts
              </p>
            </div>

            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
              <span className="text-xs text-[var(--text-secondary)]">Total Questões</span>
              <p className="mt-1 text-lg font-bold text-[var(--text-primary)] tabular-nums">
                {summary.totalQuestions}
              </p>
            </div>

            <div className="rounded-[var(--radius-md)] bg-[var(--status-correct-bg)] p-3">
              <span className="text-xs font-medium text-[var(--status-correct-fg)]">Acertos</span>
              <p className="mt-1 text-lg font-bold text-[var(--status-correct-fg)] tabular-nums">
                {summary.correctCount}
              </p>
            </div>

            <div className="rounded-[var(--radius-md)] bg-[var(--status-incorrect-bg)] p-3">
              <span className="text-xs font-medium text-[var(--status-incorrect-fg)]">Erros</span>
              <p className="mt-1 text-lg font-bold text-[var(--status-incorrect-fg)] tabular-nums">
                {summary.incorrectCount}
              </p>
            </div>

            <div className="rounded-[var(--radius-md)] bg-[var(--status-blank-bg)] p-3">
              <span className="text-xs font-medium text-[var(--status-blank-fg)]">Em branco</span>
              <p className="mt-1 text-lg font-bold text-[var(--status-blank-fg)] tabular-nums">
                {summary.blankCount}
              </p>
            </div>

            <div className="rounded-[var(--radius-md)] bg-[var(--bg-surface-subtle)] p-3">
              <span className="text-xs text-[var(--text-secondary)]">Anuladas / Pend.</span>
              <p className="mt-1 text-base font-bold text-[var(--text-primary)] tabular-nums">
                {summary.voidCount} / {summary.pendingCount}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Abas de analise individual (§6.3, §6.4, §6.5, §6.6) */}
      <div
        role="tablist"
        aria-label="Detalhamento da avaliação"
        className="flex flex-wrap gap-2 border-b border-[var(--border-subtle)] pb-2"
      >
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === 'taxonomy'}
          variant={activeTab === 'taxonomy' ? 'primary' : 'secondary'}
          size="sm"
          onClick={() => setActiveTab('taxonomy')}
        >
          <FolderTree className="h-3.5 w-3.5" aria-hidden="true" />
          Matérias e Assuntos ({detail.taxonomyRollup.subjects.length})
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === 'questions'}
          variant={activeTab === 'questions' ? 'primary' : 'secondary'}
          size="sm"
          onClick={() => setActiveTab('questions')}
        >
          <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
          Questões e Gabarito ({detail.questions.length})
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === 'integrity'}
          variant={activeTab === 'integrity' ? 'primary' : 'secondary'}
          size="sm"
          onClick={() => setActiveTab('integrity')}
        >
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Integridade e Snapshots ({record.snapshots.length})
        </Button>
      </div>

      {activeTab === 'taxonomy' ? (
        <TaxonomyPerformanceTree rollup={detail.taxonomyRollup} />
      ) : activeTab === 'questions' ? (
        <Card>
          <CardHeader className="flex-col items-start gap-3 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Respostas Registradas vs Gabarito Oficial</CardTitle>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                O gabarito oficial da prova e a resposta registrada pelo candidato permanecem
                estritamente separados.
              </p>
            </div>

            <div>
              <label htmlFor="question-outcome-filter" className="sr-only">
                Filtrar questões por resultado
              </label>
              <select
                id="question-outcome-filter"
                value={outcomeFilter}
                onChange={(e) => setOutcomeFilter(e.target.value as 'ALL' | QuestionOutcome)}
                className="h-9 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)]"
              >
                <option value="ALL">Todos os resultados ({detail.questions.length})</option>
                <option value="CORRECT">Corretas ({summary.correctCount})</option>
                <option value="INCORRECT">Incorretas ({summary.incorrectCount})</option>
                <option value="BLANK">Em branco ({summary.blankCount})</option>
                <option value="VOID">Anuladas ({summary.voidCount})</option>
                <option value="PENDING">Pendentes ({summary.pendingCount})</option>
              </select>
            </div>
          </CardHeader>

          <CardContent className="space-y-3 pt-5">
            {filteredQuestions.length === 0 ? (
              <p className="py-8 text-center text-sm text-[var(--text-secondary)]">
                Nenhuma questão encontrada para o resultado filtrado.
              </p>
            ) : (
              filteredQuestions.map((q) => {
                const outcomeMeta = OUTCOME_META[q.evaluation.outcome];
                return (
                  <div
                    key={q.id}
                    className="space-y-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
                          Questão #{q.questionNumber}
                        </span>
                        <Badge variant={outcomeMeta.variant}>
                          <OutcomeIcon outcome={q.evaluation.outcome} />
                          {outcomeMeta.label}
                        </Badge>
                        {q.isVoid ? <Badge variant="void">Oficialmente anulada</Badge> : null}
                      </div>

                      <span className="text-xs font-semibold text-[var(--text-secondary)] tabular-nums">
                        Pontuação: {formatScorePtBr(q.evaluation.awardedPoints)} /{' '}
                        {formatScorePtBr(q.evaluation.maxPoints)} pts
                      </span>
                    </div>

                    <p className="text-xs text-[var(--text-secondary)]">
                      <strong>Classificação:</strong>{' '}
                      {q.classification ? q.classification.fullPath : 'Sem classificação'}
                    </p>

                    {q.statement ? (
                      <p className="text-sm leading-relaxed whitespace-pre-wrap text-[var(--text-primary)]">
                        {q.statement}
                      </p>
                    ) : null}

                    {q.options.length > 0 ? (
                      <ul className="space-y-1 rounded-[var(--radius-sm)] bg-[var(--bg-surface-subtle)] p-2.5 text-xs">
                        {q.options.map((opt) => (
                          <li key={opt.key} className="text-[var(--text-secondary)]">
                            <strong className="text-[var(--text-primary)]">{opt.key})</strong>{' '}
                            {opt.text ?? opt.key}
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    <div className="grid grid-cols-1 gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-2.5 text-xs sm:grid-cols-2">
                      <div>
                        <span className="font-semibold text-[var(--text-primary)]">
                          Sua resposta registrada:{' '}
                        </span>
                        <span className="tabular-nums">
                          {q.answerState === 'ANSWERED'
                            ? (q.selectedAnswer ?? '—')
                            : q.answerState === 'BLANK'
                              ? 'Deixada em branco'
                              : 'Não informada'}
                        </span>
                      </div>
                      <div>
                        <span className="font-semibold text-[var(--text-primary)]">
                          Gabarito oficial:{' '}
                        </span>
                        <span className="tabular-nums">
                          {q.isVoid ? 'Anulada' : (q.officialAnswer ?? 'Não definido')}
                        </span>
                      </div>
                    </div>

                    {q.comment ? (
                      <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--brand-primary-soft)] p-2.5 text-xs text-[var(--text-primary)]">
                        <strong>Comentário / Justificativa registrada:</strong> {q.comment}
                      </div>
                    ) : null}
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          <Card>
            <CardHeader className="border-b border-[var(--border-subtle)] pb-4">
              <CardTitle>Snapshots Imutáveis de Avaliação</CardTitle>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Cada conclusão ou retificação controlada registra um snapshot imutável com hash
                SHA-256 do gabarito e cópia das regras vigentes, impedindo alterações silenciosas em
                resultados históricos anteriores.
              </p>
            </CardHeader>

            <CardContent className="space-y-4 pt-5">
              {record.snapshots.length === 0 ? (
                <p className="py-6 text-center text-sm text-[var(--text-secondary)]">
                  Esta prova ainda não possui snapshot de avaliação concluído. Conclua a avaliação
                  na tela de resolução para gerar o primeiro registro imutável.
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    {record.snapshots.map((snap, index) => (
                      <Button
                        key={snap.id}
                        type="button"
                        size="sm"
                        variant={inspectedSnapshot?.id === snap.id ? 'primary' : 'secondary'}
                        onClick={() => setSelectedSnapshotId(snap.id)}
                      >
                        Snapshot #{record.snapshots.length - index} (v{snap.examVersion})
                      </Button>
                    ))}
                  </div>

                  {inspectedSnapshot ? (
                    <div className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-4 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--text-primary)]">
                          {TRIGGER_REASON_LABELS[inspectedSnapshot.triggerReason] ??
                            inspectedSnapshot.triggerReason}{' '}
                          (Versão da prova v{inspectedSnapshot.examVersion} · Motor v
                          {inspectedSnapshot.engineVersion})
                        </span>
                        <span className="text-[var(--text-secondary)] tabular-nums">
                          {formatIsoDateTimePtBr(inspectedSnapshot.evaluatedAt)}
                        </span>
                      </div>

                      <p className="text-[11px] break-all text-[var(--text-muted)]">
                        Hash SHA-256 do gabarito nesta avaliação:{' '}
                        <code>{inspectedSnapshot.officialAnswersHash}</code>
                      </p>

                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <div className="rounded bg-[var(--bg-surface)] p-2.5">
                          <span className="text-[var(--text-secondary)]">Aproveitamento</span>
                          <p className="mt-0.5 font-bold text-[var(--text-primary)] tabular-nums">
                            {formatPctOrDash(inspectedSnapshot.summary.overallAccuracyPct)}
                          </p>
                        </div>
                        <div className="rounded bg-[var(--bg-surface)] p-2.5">
                          <span className="text-[var(--text-secondary)]">Nota Líquida</span>
                          <p className="mt-0.5 font-bold text-[var(--text-primary)] tabular-nums">
                            {formatScorePtBr(inspectedSnapshot.summary.netScore)} /{' '}
                            {formatScorePtBr(inspectedSnapshot.summary.maxPossibleScore)} pts
                          </p>
                        </div>
                        <div className="rounded bg-[var(--bg-surface)] p-2.5">
                          <span className="text-[var(--text-secondary)]">Acertos / Erros</span>
                          <p className="mt-0.5 font-bold text-[var(--text-primary)] tabular-nums">
                            {inspectedSnapshot.summary.correctCount} /{' '}
                            {inspectedSnapshot.summary.incorrectCount}
                          </p>
                        </div>
                        <div className="rounded bg-[var(--bg-surface)] p-2.5">
                          <span className="text-[var(--text-secondary)]">Regra no snapshot</span>
                          <p className="mt-0.5 font-bold text-[var(--text-primary)] tabular-nums">
                            +{formatScorePtBr(inspectedSnapshot.scoring.pointsPerCorrect)} /{' '}
                            {formatScorePtBr(inspectedSnapshot.scoring.pointsPerWrong)} /{' '}
                            {formatScorePtBr(inspectedSnapshot.scoring.pointsPerBlank)}
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b border-[var(--border-subtle)] pb-3">
              <CardTitle className="text-sm">Trilha de Auditoria do Registro</CardTitle>
            </CardHeader>
            <CardContent className="pt-4">
              {record.auditTimeline.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  Nenhum evento registrado na trilha de auditoria.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)] text-xs">
                  {record.auditTimeline.slice(0, 20).map((ev) => (
                    <li
                      key={ev.id}
                      className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <span className="font-semibold text-[var(--text-primary)]">
                          {ev.action}
                        </span>{' '}
                        <span className="text-[var(--text-secondary)]">({ev.entityType})</span>
                        {ev.reason ? (
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            Motivo: {ev.reason}
                          </p>
                        ) : null}
                      </div>
                      <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                        {formatIsoDateTimePtBr(ev.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <EditHistoryMetadataModal
        target={showEditModal ? editableTarget : null}
        onClose={() => setShowEditModal(false)}
        onSaved={() => {
          setFeedback('Metadados atualizados com sucesso.');
          void reloadDetail();
        }}
      />
      <ResetPersonalEvaluationModal
        target={showResetModal ? editableTarget : null}
        onClose={() => setShowResetModal(false)}
        onCompleted={() => {
          setFeedback('Tentativa pessoal reiniciada; prova e gabarito preservados.');
          void reloadDetail();
        }}
      />
      <DeleteHistoryExamModal
        target={showDeleteModal ? editableTarget : null}
        onClose={() => setShowDeleteModal(false)}
        onDeleted={() => {
          router.push('/history');
        }}
      />
    </div>
  );
}
