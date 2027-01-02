'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  Loader2,
  Maximize2,
  MoreVertical,
  Pencil,
  ShieldCheck,
  SlidersHorizontal,
  Target,
  Trash2,
  XCircle,
} from 'lucide-react';
import { formatIsoDatePtBr } from '@/components/history/history-formatters';
import {
  ResultStatusIcon,
  SegmentedStatusBar,
  StatusCountersRow,
} from '@/components/results/result-status';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { CardBlockSkeleton, Skeleton } from '@/components/ui/skeleton';

const DistributionDonutChart = dynamic(
  () =>
    import('@/components/dashboard/distribution-donut-chart').then((m) => m.DistributionDonutChart),
  { loading: () => <Skeleton className="h-56 w-full" /> },
);

const QuestionViewer = dynamic(() => import('./question-viewer').then((m) => m.QuestionViewer), {
  loading: () => <CardBlockSkeleton />,
});
import {
  formatAnswerLabel,
  formatPctHuman,
  formatScoreHuman,
  formatScoringRuleHuman,
  formatVoidPolicyHuman,
  normalizeSubjectDisplayName,
} from '@/lib/human-formatters';
import type { QuestionOutcome, VoidPolicy } from '@/modules/assessment/engine';
import type { SubjectPerformanceNode, TopicPerformanceNode } from '@/modules/assessment/rollup';
import type {
  ExamAssessmentDetailDto,
  ExamQuestionAssessmentItemDto,
} from '@/modules/assessment/service';

interface ResultadoProvaWorkspaceProps {
  initialDetail: ExamAssessmentDetailDto;
  initialTab?: 'geral' | 'materias' | 'questoes';
  initialQuestionNumber?: number | null;
}

type ResultTab = 'geral' | 'materias' | 'questoes';
type QuestionFilter = 'ALL' | QuestionOutcome;
type SubjectSort = 'lowest' | 'highest' | 'most';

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

function OutcomeIcon({ outcome }: { outcome: QuestionOutcome }) {
  return <ResultStatusIcon status={outcome} className="h-3.5 w-3.5" />;
}

function getSubjectNameFromPath(fullPath: string | null | undefined): string {
  if (!fullPath) return 'Sem matéria definida';
  const firstSegment = fullPath.split(' > ')[0] ?? fullPath;
  return normalizeSubjectDisplayName(firstSegment);
}

function TopicBranchRow({
  node,
  depth,
  showWeightedScore = true,
  defaultExpanded = false,
}: {
  node: TopicPerformanceNode;
  depth: number;
  showWeightedScore?: boolean;
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = React.useState(defaultExpanded);
  const nonEmptyChildren = node.children.filter((c) => c.summary.totalQuestions > 0);
  const hasChildren = nonEmptyChildren.length > 0;
  const counts = {
    correctCount: node.summary.correctCount,
    incorrectCount: node.summary.incorrectCount,
    blankCount: node.summary.blankCount,
    voidCount: node.summary.voidCount,
    pendingCount: node.summary.pendingCount,
  };

  return (
    <div className="border-t border-[var(--border-subtle)] first:border-t-0">
      <div
        className="flex flex-col gap-2 py-2.5 pr-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
        style={{ paddingLeft: `${Math.min(depth * 16 + 12, 64)}px` }}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          {hasChildren ? (
            <button
              type="button"
              onClick={() => setExpanded((p) => !p)}
              aria-expanded={expanded}
              aria-label={expanded ? `Recolher ${node.name}` : `Expandir ${node.name}`}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)]"
            >
              {expanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
          ) : (
            <span className="inline-block w-6 shrink-0" />
          )}
          <span className="truncate text-sm text-[var(--text-primary)]">{node.name}</span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 pl-7 sm:shrink-0 sm:flex-nowrap sm:justify-end sm:pl-0">
          <StatusCountersRow counts={counts} compact />
          <div className="flex items-center gap-3">
            {showWeightedScore && node.summary.maxPossibleScore > 0 ? (
              <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                {formatScoreHuman(node.summary.netScore)}/
                {formatScoreHuman(node.summary.maxPossibleScore)} pts
              </span>
            ) : null}
            <SegmentedStatusBar counts={counts} className="hidden h-2 w-28 sm:flex lg:w-32" />
            <span className="w-12 text-right text-xs font-semibold text-[var(--text-primary)] tabular-nums">
              {formatPctHuman(node.summary.overallAccuracyPct)}
            </span>
          </div>
        </div>
      </div>

      {hasChildren && expanded ? (
        <div>
          {nonEmptyChildren.map((child) => (
            <TopicBranchRow
              key={child.id}
              node={child}
              depth={depth + 1}
              showWeightedScore={showWeightedScore}
              defaultExpanded={defaultExpanded}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function SubjectAccordionCard({
  subject,
  showWeightedScore = true,
  defaultExpanded = false,
}: {
  subject: SubjectPerformanceNode;
  showWeightedScore?: boolean;
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = React.useState(defaultExpanded);
  const nonEmptyNodes = subject.topics.filter((n) => n.summary.totalQuestions > 0);
  const hasChildren = nonEmptyNodes.length > 0;
  const counts = {
    correctCount: subject.summary.correctCount,
    incorrectCount: subject.summary.incorrectCount,
    blankCount: subject.summary.blankCount,
    voidCount: subject.summary.voidCount,
    pendingCount: subject.summary.pendingCount,
  };

  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <button
        type="button"
        onClick={() => hasChildren && setExpanded((p) => !p)}
        aria-expanded={hasChildren ? expanded : undefined}
        className="flex w-full flex-col gap-2 p-4 text-left sm:flex-row sm:items-center sm:justify-between sm:gap-4"
      >
        <div className="flex min-w-0 items-center gap-2">
          {hasChildren ? (
            expanded ? (
              <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
            )
          ) : (
            <span className="inline-block w-4 shrink-0" />
          )}
          <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
            {normalizeSubjectDisplayName(subject.name)}
          </span>
          {hasChildren ? (
            <span className="shrink-0 rounded-[var(--radius-pill)] bg-[var(--bg-surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] tabular-nums">
              {nonEmptyNodes.length} {nonEmptyNodes.length === 1 ? 'assunto' : 'assuntos'}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 pl-6 sm:shrink-0 sm:flex-nowrap sm:justify-end sm:pl-0">
          <StatusCountersRow counts={counts} />
          <div className="flex items-center gap-3">
            {showWeightedScore && subject.summary.maxPossibleScore > 0 ? (
              <span className="text-xs font-medium text-[var(--text-secondary)] tabular-nums">
                {formatScoreHuman(subject.summary.netScore)}/
                {formatScoreHuman(subject.summary.maxPossibleScore)} pts
              </span>
            ) : null}
            <SegmentedStatusBar counts={counts} className="hidden h-2 w-28 sm:flex lg:w-32" />
            <span className="w-12 text-right text-sm font-semibold text-[var(--text-primary)] tabular-nums">
              {formatPctHuman(subject.summary.overallAccuracyPct)}
            </span>
          </div>
        </div>
      </button>

      {hasChildren && expanded ? (
        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/40">
          {nonEmptyNodes.map((node) => (
            <TopicBranchRow
              key={node.id}
              node={node}
              depth={1}
              showWeightedScore={showWeightedScore}
              defaultExpanded={defaultExpanded}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function ResultadoProvaWorkspace({
  initialDetail,
  initialTab = 'geral',
  initialQuestionNumber = null,
}: ResultadoProvaWorkspaceProps) {
  const router = useRouter();
  const [detail, setDetail] = React.useState<ExamAssessmentDetailDto>(initialDetail);
  const [activeTab, setActiveTab] = React.useState<ResultTab>(initialTab);
  const [heroMetric, setHeroMetric] = React.useState<'score' | 'pct'>(
    initialDetail.scoringValidation?.confirmed === false ? 'pct' : 'score',
  );
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [isResumingEnrichment, setIsResumingEnrichment] = React.useState(false);
  const pollAttemptsRef = React.useRef(0);

  const [subjectSort, setSubjectSort] = React.useState<SubjectSort>('lowest');
  const [questionFilter, setQuestionFilter] = React.useState<QuestionFilter>('ALL');
  const [subjectFilter, setSubjectFilter] = React.useState<string>('ALL');
  const [savingQuestionId, setSavingQuestionId] = React.useState<string | null>(null);
  const [viewerQuestionNumber, setViewerQuestionNumber] = React.useState<number | null>(
    initialQuestionNumber,
  );
  const [actionError, setActionError] = React.useState<string | null>(null);

  const [editModalOpen, setEditModalOpen] = React.useState(false);
  const [editName, setEditName] = React.useState(initialDetail.exam.name);
  const [editContest, setEditContest] = React.useState(initialDetail.exam.contestName ?? '');
  const [editBoard, setEditBoard] = React.useState(initialDetail.exam.board ?? '');
  const [editDate, setEditDate] = React.useState(initialDetail.exam.takenAt);
  const [isSavingMeta, setIsSavingMeta] = React.useState(false);

  const [scoringModalOpen, setScoringModalOpen] = React.useState(false);
  const [ptsCorrect, setPtsCorrect] = React.useState(
    String(initialDetail.exam.scoring.pointsPerCorrect),
  );
  const [ptsWrong, setPtsWrong] = React.useState(String(initialDetail.exam.scoring.pointsPerWrong));
  const [ptsBlank, setPtsBlank] = React.useState(String(initialDetail.exam.scoring.pointsPerBlank));
  const [voidPolicy, setVoidPolicy] = React.useState<VoidPolicy>(
    initialDetail.exam.scoring.voidPolicy,
  );
  const [isSavingScoring, setIsSavingScoring] = React.useState(false);

  const [deleteModalOpen, setDeleteModalOpen] = React.useState(false);
  const [isDeleting, setIsDeleting] = React.useState(false);

  React.useEffect(() => {
    function handleOutside() {
      setMenuOpen(false);
    }
    if (menuOpen) {
      document.addEventListener('click', handleOutside);
      return () => document.removeEventListener('click', handleOutside);
    }
    return undefined;
  }, [menuOpen]);

  const { exam, summary, questions, taxonomyRollup } = detail;

  const nonEmptySubjects = React.useMemo(
    () => taxonomyRollup.subjects.filter((s) => s.summary.totalQuestions > 0),
    [taxonomyRollup.subjects],
  );

  const sortedSubjects = React.useMemo(() => {
    return [...nonEmptySubjects].sort((a, b) => {
      if (subjectSort === 'highest') {
        return (b.summary.overallAccuracyPct ?? -1) - (a.summary.overallAccuracyPct ?? -1);
      }
      if (subjectSort === 'most') {
        return b.summary.totalQuestions - a.summary.totalQuestions;
      }
      return (a.summary.overallAccuracyPct ?? 999) - (b.summary.overallAccuracyPct ?? 999);
    });
  }, [nonEmptySubjects, subjectSort]);

  const subjectsWithPct = React.useMemo(
    () => nonEmptySubjects.filter((s) => s.summary.overallAccuracyPct !== null),
    [nonEmptySubjects],
  );
  const bestSubjects = React.useMemo(
    () =>
      [...subjectsWithPct]
        .sort((a, b) => (b.summary.overallAccuracyPct ?? 0) - (a.summary.overallAccuracyPct ?? 0))
        .slice(0, 3),
    [subjectsWithPct],
  );
  const attentionSubjects = React.useMemo(
    () =>
      [...subjectsWithPct]
        .sort((a, b) => (a.summary.overallAccuracyPct ?? 0) - (b.summary.overallAccuracyPct ?? 0))
        .slice(0, 3),
    [subjectsWithPct],
  );

  const questionSubjects = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const q of questions) {
      const label = getSubjectNameFromPath(q.classification?.fullPath);
      map.set(label, label);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [questions]);

  const filteredQuestions = React.useMemo(() => {
    return questions.filter((q) => {
      if (questionFilter !== 'ALL' && q.evaluation.outcome !== questionFilter) return false;
      if (
        subjectFilter !== 'ALL' &&
        getSubjectNameFromPath(q.classification?.fullPath) !== subjectFilter
      ) {
        return false;
      }
      return true;
    });
  }, [questions, questionFilter, subjectFilter]);

  const handleAnswerChange = React.useCallback(
    async (
      question: ExamQuestionAssessmentItemDto,
      answerState: 'ANSWERED' | 'BLANK' | 'MISSING',
      selectedAnswer: string | null,
    ) => {
      setActionError(null);
      setSavingQuestionId(question.id);

      // Snapshot para rollback seguro em caso de erro + atualizacao otimista imediata (< 16ms)
      let previousDetail: ExamAssessmentDetailDto | null = null;
      setDetail((prev) => {
        previousDetail = prev;
        return {
          ...prev,
          questions: prev.questions.map((item) =>
            item.id === question.id ? { ...item, answerState, selectedAnswer } : item,
          ),
        };
      });

      try {
        const res = await fetch(`/api/exams/${exam.id}/questions/${question.id}/answer`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            answerState,
            selectedAnswer,
            expectedVersion: question.version,
          }),
        });
        const payload = (await res.json()) as {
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
        if (!res.ok || !payload.ok || !payload.data?.question) {
          if (previousDetail) setDetail(previousDetail);
          setActionError(payload.error?.message ?? 'Não foi possível salvar a resposta.');
          return;
        }
        const updated = payload.data;
        setDetail((prev) => ({
          ...prev,
          exam: { ...prev.exam, status: updated.examStatus },
          summary: updated.summary,
          taxonomyRollup: updated.taxonomyRollup,
          lastSnapshot: updated.lastSnapshot,
          questions: prev.questions.map((item) =>
            item.id === updated.question.id ? updated.question : item,
          ),
        }));
      } catch {
        if (previousDetail) setDetail(previousDetail);
        setActionError('Erro de comunicação ao atualizar a resposta.');
      } finally {
        setSavingQuestionId(null);
      }
    },
    [exam.id],
  );

  async function handleSaveMeta(e: React.FormEvent) {
    e.preventDefault();
    if (!editName.trim()) return;
    setIsSavingMeta(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/history/${exam.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editName.trim(),
          contestName: editContest.trim() || null,
          board: editBoard.trim() || null,
          takenAt: editDate,
        }),
      });
      if (!res.ok) {
        setActionError('Não foi possível atualizar as informações da prova.');
        return;
      }
      setDetail((prev) => ({
        ...prev,
        exam: {
          ...prev.exam,
          name: editName.trim(),
          contestName: editContest.trim() || null,
          board: editBoard.trim() || null,
          takenAt: editDate,
        },
      }));
      setEditModalOpen(false);
    } catch {
      setActionError('Erro ao salvar alterações.');
    } finally {
      setIsSavingMeta(false);
    }
  }

  async function handleSaveScoring(e: React.FormEvent) {
    e.preventDefault();
    setIsSavingScoring(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/exams/${exam.id}/scoring`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pointsPerCorrect: Number(ptsCorrect),
          pointsPerWrong: Number(ptsWrong),
          pointsPerBlank: Number(ptsBlank),
          voidPolicy,
          allowNegativeScore: exam.scoring.allowNegativeScore,
        }),
      });
      const payload = (await res.json()) as {
        ok: boolean;
        data?: { detail: ExamAssessmentDetailDto };
        error?: { message: string };
      };
      if (!res.ok || !payload.ok || !payload.data) {
        setActionError(payload.error?.message ?? 'Não foi possível atualizar as regras.');
        return;
      }
      setDetail(payload.data.detail);
      setScoringModalOpen(false);
    } catch {
      setActionError('Erro ao salvar regras de pontuação.');
    } finally {
      setIsSavingScoring(false);
    }
  }

  async function handleConfirmDelete() {
    setIsDeleting(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/history/${exam.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      });
      if (!res.ok) {
        setActionError('Não foi possível excluir a prova.');
        return;
      }
      router.push('/provas');
      router.refresh();
    } catch {
      setActionError('Erro ao excluir a prova.');
    } finally {
      setIsDeleting(false);
    }
  }

  const syncQuestionParam = React.useCallback((questionNumber: number | null) => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (questionNumber === null) {
      url.searchParams.delete('questao');
    } else {
      url.searchParams.set('questao', String(questionNumber));
    }
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  }, []);

  function openViewer(questionNumber: number) {
    setViewerQuestionNumber(questionNumber);
    syncQuestionParam(questionNumber);
  }

  function closeViewer() {
    setViewerQuestionNumber(null);
    syncQuestionParam(null);
  }

  const viewerIndex = React.useMemo(() => {
    if (viewerQuestionNumber === null) return -1;
    return filteredQuestions.findIndex((q) => q.questionNumber === viewerQuestionNumber);
  }, [filteredQuestions, viewerQuestionNumber]);

  const scoringConfirmed = detail.scoringValidation?.confirmed !== false;
  const ruleStatus = detail.scoringValidation?.status ?? 'CONFIRMED';
  const classifProgress = detail.classificationProgress ?? null;
  const needsBackgroundResume =
    ruleStatus === 'PENDING_DISCOVERY' ||
    Boolean(
      classifProgress && classifProgress.pending > 0 && classifProgress.status !== 'COMPLETE',
    );

  const handleResumeClassification = React.useCallback(async () => {
    setIsResumingEnrichment(true);
    try {
      const res = await fetch(`/api/exams/${exam.id}/classify`, { method: 'POST' });
      const payload = (await res.json()) as {
        ok: boolean;
        data?: { inProgress?: boolean; detail?: ExamAssessmentDetailDto };
      };
      if (res.ok && payload.ok && payload.data?.detail) {
        setDetail(payload.data.detail);
        if (payload.data.detail.scoringValidation?.confirmed !== false) {
          setHeroMetric('score');
        }
      }
    } catch {
      // Silencioso em auto-retomada; usuário pode tentar novamente pelo botão
    } finally {
      setIsResumingEnrichment(false);
    }
  }, [exam.id]);

  React.useEffect(() => {
    if (!needsBackgroundResume || isResumingEnrichment) return;
    if (pollAttemptsRef.current >= 25) return;
    const delayMs = pollAttemptsRef.current === 0 ? 400 : 3500;
    const timer = window.setTimeout(() => {
      pollAttemptsRef.current += 1;
      void handleResumeClassification();
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [needsBackgroundResume, isResumingEnrichment, handleResumeClassification]);

  const hasDistinctWeights = React.useMemo(
    () => new Set(detail.questions.map((q) => q.weight)).size > 1,
    [detail.questions],
  );

  const subtitleParts = [
    exam.institution,
    exam.contestName,
    exam.board,
    exam.originalExamDate ? `Aplicação original: ${exam.originalExamDate}` : null,
    exam.bookletVersion ? `Caderno: ${exam.bookletVersion}` : null,
    `Simulado em ${formatIsoDatePtBr(exam.takenAt)}`,
    !scoringConfirmed
      ? 'Regra oficial pendente'
      : hasDistinctWeights
        ? `Pesos individuais (máx. ${formatScoreHuman(summary.maxPossibleScore)} pts)`
        : formatScoringRuleHuman(exam.scoring),
  ].filter(Boolean);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <nav aria-label="Navegação estrutural" className="text-xs text-[var(--text-secondary)]">
            <Link href="/provas" className="hover:text-[var(--text-primary)] hover:underline">
              Minhas Provas
            </Link>{' '}
            / <span className="text-[var(--text-primary)]">{exam.name}</span>
          </nav>
          <h1 className="mt-1 truncate text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            {exam.name}
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)] sm:text-sm">
            {subtitleParts.join(' · ')}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Link
            href={`/notas-de-corte?examId=${exam.id}`}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)]"
          >
            <Target className="h-3.5 w-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
            Comparar com notas de corte
          </Link>

          <div className="relative">
            <button
              type="button"
              aria-label="Mais opções da prova"
              aria-expanded={menuOpen}
              onClick={(ev) => {
                ev.stopPropagation();
                setMenuOpen((p) => !p);
              }}
              className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
            >
              <MoreVertical className="h-4 w-4" aria-hidden="true" />
            </button>

            {menuOpen ? (
              <div
                role="menu"
                onClick={(ev) => ev.stopPropagation()}
                className="absolute right-0 z-20 mt-1 w-52 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 shadow-lg"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setEditModalOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-sm text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]"
                >
                  <Pencil className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                  Editar informações
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setScoringModalOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-sm text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                  Regras de pontuação
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setDeleteModalOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-sm text-[var(--status-incorrect-fg)] hover:bg-[var(--bg-surface-subtle)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Excluir prova
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {actionError ? (
        <Alert variant="error" role="alert" className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </Alert>
      ) : null}

      {/* Pill Tabs (EduMate + Prism) */}
      <div
        role="tablist"
        aria-label="Seções do resultado da prova"
        className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-[var(--radius-pill)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1"
      >
        {[
          { id: 'geral' as const, label: 'Resultado Geral' },
          { id: 'materias' as const, label: 'Por Matéria e Assunto' },
          { id: 'questoes' as const, label: `Gabarito e Questões (${summary.totalQuestions})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-[var(--radius-pill)] px-4 py-1.5 text-sm font-medium whitespace-nowrap transition-all ${
              activeTab === tab.id
                ? 'bg-[var(--brand-primary)] text-white shadow-[0_2px_10px_-2px_var(--accent-prism-glow)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'geral' ? (
        <div className="space-y-6">
          {/* HERO CARD DE PONTUACAO (Qconcursos + Prism) */}
          <section className="prism-hero relative overflow-hidden bg-white/80 p-5 backdrop-blur-md sm:p-6 dark:bg-[var(--p-obsidian-850)]/90">
            {/* Brilhos decorativos sutis (azul/violeta) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-20 -left-16 h-60 w-60 rounded-full bg-blue-500/14 blur-3xl motion-safe:animate-[prism-orb-drift-a_14s_ease-in-out_infinite] dark:bg-blue-500/20"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-14 -bottom-24 h-64 w-64 rounded-full bg-violet-500/12 blur-3xl motion-safe:animate-[prism-orb-drift-b_18s_ease-in-out_infinite] dark:bg-violet-500/20"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-1/3 h-40 w-40 -translate-y-1/2 rounded-full bg-sky-400/10 blur-3xl motion-safe:animate-[prism-orb-drift-c_16s_ease-in-out_infinite] dark:bg-sky-400/12"
            />

            <div className="relative z-10 grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
              {/* Coluna Esquerda: Destaque Numerico */}
              <div className="space-y-3 lg:col-span-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
                    Pontuação
                  </span>
                  <div className="inline-flex rounded-[var(--radius-pill)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setHeroMetric('score')}
                      className={`rounded-[var(--radius-pill)] px-2.5 py-1 font-medium transition-colors ${
                        heroMetric === 'score'
                          ? 'bg-[var(--brand-primary)] text-white'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      Nota Líquida
                    </button>
                    <button
                      type="button"
                      onClick={() => setHeroMetric('pct')}
                      className={`rounded-[var(--radius-pill)] px-2.5 py-1 font-medium transition-colors ${
                        heroMetric === 'pct'
                          ? 'bg-[var(--brand-primary)] text-white'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      Aproveitamento %
                    </button>
                  </div>
                </div>

                <div className="flex items-baseline gap-2 tabular-nums">
                  <span className="text-4xl font-bold tracking-tight text-[var(--text-primary)] sm:text-5xl">
                    {heroMetric === 'score'
                      ? scoringConfirmed
                        ? formatScoreHuman(summary.netScore)
                        : '—'
                      : formatPctHuman(summary.overallAccuracyPct)}
                  </span>
                  <span className="text-sm font-medium text-[var(--text-secondary)]">
                    {heroMetric === 'score'
                      ? scoringConfirmed
                        ? `/ ${formatScoreHuman(summary.maxPossibleScore)} pts`
                        : 'regra oficial pendente'
                      : `em ${summary.validQuestions} válidas`}
                  </span>
                </div>

                <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                  {heroMetric === 'score'
                    ? scoringConfirmed
                      ? `Aproveitamento simples: ${formatPctHuman(summary.overallAccuracyPct)} · Precisão nas respondidas: ${formatPctHuman(summary.answeredPrecisionPct)}`
                      : isResumingEnrichment || ruleStatus === 'PENDING_DISCOVERY'
                        ? 'Buscando regra oficial do edital em segundo plano…'
                        : (detail.scoringValidation?.reason ??
                          'Regra oficial do edital não confirmada. Ajuste em Regras de pontuação quando desejar.')
                    : scoringConfirmed
                      ? `Pontuação ponderada: ${formatScoreHuman(summary.netScore)} / ${formatScoreHuman(summary.maxPossibleScore)} pts · ${formatVoidPolicyHuman(exam.scoring.voidPolicy)}`
                      : isResumingEnrichment || ruleStatus === 'PENDING_DISCOVERY'
                        ? 'Pontuação oficial pendente (buscando regra do edital em segundo plano…)'
                        : 'Pontuação oficial pendente até confirmação da regra do edital.'}
                </p>
              </div>

              {/* Coluna Direita: 4 Mini-cards flutuantes */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:col-span-7">
                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
                  <div className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--status-correct-bg)] text-[var(--status-correct-fg)]">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <p className="mt-2.5 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                    {summary.correctCount}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">Acertos</p>
                </div>

                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
                  <div className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--status-incorrect-bg)] text-[var(--status-incorrect-fg)]">
                    <XCircle className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <p className="mt-2.5 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                    {summary.incorrectCount}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">Erros</p>
                </div>

                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
                  <div className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--status-blank-bg)] text-[var(--status-blank-fg)]">
                    <CircleDashed className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <p className="mt-2.5 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                    {summary.blankCount}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">Em branco</p>
                </div>

                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
                  <div className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--status-void-bg)] text-[var(--status-void-fg)]">
                    <Ban className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <p className="mt-2.5 text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                    {summary.voidCount > 0 ? summary.voidCount : summary.validQuestions}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {summary.voidCount > 0 ? 'Anuladas' : 'Válidas'}
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* ANALISE RAPIDA: PONTO FORTE vs PONTO DE MELHORIA (Qconcursos) */}
          {bestSubjects[0] && attentionSubjects[0] ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setActiveTab('materias')}
                className="group relative flex items-start justify-between gap-4 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--status-correct-border)] bg-white/80 p-5 text-left backdrop-blur-md transition-all hover:border-emerald-500/35 hover:bg-white/90 dark:bg-[var(--p-obsidian-850)]/90 dark:hover:bg-[var(--p-obsidian-850)]"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-12 -left-10 h-36 w-36 rounded-full bg-emerald-500/14 blur-2xl motion-safe:animate-[prism-orb-drift-a_13s_ease-in-out_infinite] dark:bg-emerald-500/20"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-8 -bottom-14 h-40 w-40 rounded-full bg-teal-400/12 blur-2xl motion-safe:animate-[prism-orb-drift-c_16s_ease-in-out_infinite] dark:bg-teal-400/16"
                />
                <div className="relative z-10 min-w-0 space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--status-correct-fg)]">
                    <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Ponto forte
                  </div>
                  <p className="truncate text-base font-semibold text-[var(--text-primary)]">
                    {normalizeSubjectDisplayName(bestSubjects[0].name)}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                    {bestSubjects[0].summary.correctCount}/{bestSubjects[0].summary.validQuestions}{' '}
                    {bestSubjects[0].summary.validQuestions === 1 ? 'acerto' : 'acertos'}
                  </p>
                </div>
                <div className="relative z-10 flex shrink-0 items-center gap-1 text-2xl font-bold text-[var(--status-correct-fg)] tabular-nums">
                  {formatPctHuman(bestSubjects[0].summary.overallAccuracyPct)}
                  <ArrowUpRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('materias')}
                className="group relative flex items-start justify-between gap-4 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--status-incorrect-border)] bg-white/80 p-5 text-left backdrop-blur-md transition-all hover:border-rose-500/35 hover:bg-white/90 dark:bg-[var(--p-obsidian-850)]/90 dark:hover:bg-[var(--p-obsidian-850)]"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-12 -right-10 h-36 w-36 rounded-full bg-rose-500/14 blur-2xl motion-safe:animate-[prism-orb-drift-b_15s_ease-in-out_infinite] dark:bg-rose-500/20"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -bottom-14 -left-8 h-40 w-40 rounded-full bg-red-400/10 blur-2xl motion-safe:animate-[prism-orb-drift-c_17s_ease-in-out_infinite] dark:bg-red-500/14"
                />
                <div className="relative z-10 min-w-0 space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--status-incorrect-fg)]">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Ponto de melhoria
                  </div>
                  <p className="truncate text-base font-semibold text-[var(--text-primary)]">
                    {normalizeSubjectDisplayName(attentionSubjects[0].name)}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                    {attentionSubjects[0].summary.correctCount}/
                    {attentionSubjects[0].summary.validQuestions}{' '}
                    {attentionSubjects[0].summary.validQuestions === 1 ? 'acerto' : 'acertos'}
                  </p>
                </div>
                <div className="relative z-10 flex shrink-0 items-center gap-1 text-2xl font-bold text-[var(--status-incorrect-fg)] tabular-nums">
                  {formatPctHuman(attentionSubjects[0].summary.overallAccuracyPct)}
                  <ArrowUpRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </div>
              </button>
            </div>
          ) : null}

          <DistributionDonutChart
            totalQuestions={summary.totalQuestions}
            correctCount={summary.correctCount}
            incorrectCount={summary.incorrectCount}
            blankCount={summary.blankCount}
            voidCount={summary.voidCount}
            pendingCount={summary.pendingCount}
            overallAccuracyPct={summary.overallAccuracyPct}
          />

          {/* RESUMO DE MATERIAS E ASSUNTOS DIRETO NA VISAO GERAL */}
          {sortedSubjects.length > 0 ? (
            <Card>
              <CardContent className="space-y-3 pt-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">
                      Desempenho por Matéria e Assunto
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {classifProgress && classifProgress.pending > 0
                        ? isResumingEnrichment
                          ? `Classificando assuntos e subassuntos em segundo plano (${classifProgress.withTopic}/${classifProgress.total})…`
                          : `Classificação de assuntos pendente em ${classifProgress.pending} de ${classifProgress.total} questões.`
                        : 'Acertos, erros, anuladas e pontos ponderados por disciplina e assunto.'}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setActiveTab('materias')}
                  >
                    Ver árvore completa
                  </Button>
                </div>

                <div className="space-y-2">
                  {sortedSubjects.map((subject) => (
                    <SubjectAccordionCard
                      key={subject.id}
                      subject={subject}
                      showWeightedScore={scoringConfirmed}
                      defaultExpanded
                    />
                  ))}
                </div>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {activeTab === 'materias' ? (
        <div className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-[var(--text-secondary)]">
              Clique em uma matéria para expandir assuntos e subassuntos.
            </p>
            <select
              aria-label="Ordenar matérias"
              value={subjectSort}
              onChange={(e) => setSubjectSort(e.target.value as SubjectSort)}
              className="h-9 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)]"
            >
              <option value="lowest">Menor aproveitamento</option>
              <option value="highest">Maior aproveitamento</option>
              <option value="most">Mais questões</option>
            </select>
          </div>

          {classifProgress && classifProgress.pending > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
              <span>
                {isResumingEnrichment
                  ? `Classificando assuntos e subassuntos em segundo plano (${classifProgress.withTopic}/${classifProgress.total})…`
                  : `Classificação de assuntos/subassuntos pendente em ${classifProgress.pending} de ${classifProgress.total} questões.`}
              </span>
              {!isResumingEnrichment ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleResumeClassification()}
                >
                  Retomar classificação
                </Button>
              ) : null}
            </div>
          ) : null}

          {sortedSubjects.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-[var(--text-secondary)]">
                Nenhuma questão classificada por matéria nesta prova.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-2.5">
              {sortedSubjects.map((subject) => (
                <SubjectAccordionCard
                  key={subject.id}
                  subject={subject}
                  showWeightedScore={scoringConfirmed}
                  defaultExpanded
                />
              ))}
            </div>
          )}
        </div>
      ) : null}

      {activeTab === 'questoes' ? (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'ALL', label: `Todas (${summary.totalQuestions})` },
                  { id: 'INCORRECT', label: `Erros (${summary.incorrectCount})` },
                  { id: 'CORRECT', label: `Acertos (${summary.correctCount})` },
                  { id: 'BLANK', label: `Em branco (${summary.blankCount})` },
                  { id: 'VOID', label: `Anuladas (${summary.voidCount})` },
                  ...(summary.pendingCount > 0
                    ? [{ id: 'PENDING' as const, label: `Pendentes (${summary.pendingCount})` }]
                    : []),
                ] as Array<{ id: QuestionFilter; label: string }>
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setQuestionFilter(pill.id)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                    questionFilter === pill.id
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            <select
              aria-label="Filtrar questões por matéria"
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="h-9 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)]"
            >
              <option value="ALL">Todas as matérias</option>
              {questionSubjects.map((subj) => (
                <option key={subj} value={subj}>
                  {subj}
                </option>
              ))}
            </select>
          </div>

          <p className="text-xs text-[var(--text-secondary)]">
            Qualquer alteração nas suas respostas é salva e recalculada automaticamente.
          </p>

          <div className="space-y-2">
            {filteredQuestions.map((q) => {
              const badge = OUTCOME_BADGE[q.evaluation.outcome];
              const isSaving = savingQuestionId === q.id;
              const isBoolean = q.questionType === 'TRUE_FALSE';
              const options: Array<{ value: string; label: string }> = isBoolean
                ? [
                    { value: 'TRUE', label: 'Certo' },
                    { value: 'FALSE', label: 'Errado' },
                  ]
                : q.options.length > 0
                  ? q.options.map((a) => ({ value: a.key, label: a.key }))
                  : ['A', 'B', 'C', 'D', 'E'].map((l) => ({ value: l, label: l }));

              return (
                <div
                  key={q.id}
                  onClick={() => openViewer(q.questionNumber)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(ev) => {
                    if (ev.key === 'Enter' || ev.key === ' ') {
                      ev.preventDefault();
                      openViewer(q.questionNumber);
                    }
                  }}
                  className="cursor-pointer rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-subtle)]/40 sm:p-4"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                          Questão {q.questionNumber}
                        </span>
                        <Badge variant={badge.variant}>
                          <OutcomeIcon outcome={q.evaluation.outcome} />
                          <span className="ml-1">{badge.label}</span>
                        </Badge>
                        <span className="text-xs text-[var(--text-secondary)]">
                          {q.classification?.fullPath
                            ? normalizeSubjectDisplayName(q.classification.fullPath)
                            : 'Sem matéria definida'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)] tabular-nums">
                        <span>
                          Sua resposta:{' '}
                          <strong className="text-[var(--text-primary)]">
                            {q.answerState === 'BLANK'
                              ? 'Em branco'
                              : q.answerState === 'MISSING'
                                ? 'Não informada'
                                : formatAnswerLabel(q.selectedAnswer, q.questionType)}
                          </strong>
                        </span>
                        <span>
                          Gabarito:{' '}
                          <strong className="text-[var(--text-primary)]">
                            {q.isVoid
                              ? 'Anulada'
                              : formatAnswerLabel(q.officialAnswer, q.questionType)}
                          </strong>
                        </span>
                        <span>
                          Pontos:{' '}
                          <strong className="text-[var(--text-primary)]">
                            {formatScoreHuman(q.evaluation.awardedPoints)}
                          </strong>
                        </span>
                      </div>
                    </div>

                    <div
                      className="flex flex-wrap items-center gap-1.5"
                      onClick={(ev) => ev.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => openViewer(q.questionNumber)}
                        title="Abrir questão completa"
                        className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      >
                        <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="hidden sm:inline">Abrir</span>
                      </button>
                      {options.map((opt) => {
                        const selected =
                          q.answerState === 'ANSWERED' &&
                          (q.selectedAnswer?.toUpperCase() === opt.value.toUpperCase() ||
                            formatAnswerLabel(q.selectedAnswer, q.questionType) === opt.label);
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            disabled={isSaving}
                            onClick={() => handleAnswerChange(q, 'ANSWERED', opt.value)}
                            className={`h-8 rounded-[var(--radius-sm)] border px-2.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                              selected
                                ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleAnswerChange(q, 'BLANK', null)}
                        className={`h-8 rounded-[var(--radius-sm)] border px-2.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                          q.answerState === 'BLANK'
                            ? 'border-[var(--text-secondary)] bg-[var(--text-secondary)] text-white'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        Branco
                      </button>
                      {isSaving ? (
                        <Loader2
                          className="h-4 w-4 animate-spin text-[var(--brand-primary)]"
                          aria-label="Salvando"
                        />
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {viewerIndex >= 0 && filteredQuestions[viewerIndex] ? (
        <QuestionViewer
          exam={exam}
          summary={summary}
          questions={filteredQuestions}
          currentIndex={viewerIndex}
          savingQuestionId={savingQuestionId}
          onSelectIndex={(nextIdx) => {
            const nextQ = filteredQuestions[nextIdx];
            if (nextQ) {
              setViewerQuestionNumber(nextQ.questionNumber);
              syncQuestionParam(nextQ.questionNumber);
            }
          }}
          onClose={closeViewer}
          onSaveAnswer={handleAnswerChange}
        />
      ) : null}

      <Dialog
        open={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        title="Editar informações da prova"
      >
        <form onSubmit={handleSaveMeta} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="res-edit-name" className="block text-sm font-medium">
              Nome da prova
            </label>
            <Input
              id="res-edit-name"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              required
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="res-edit-contest" className="block text-sm font-medium">
                Concurso / Cargo
              </label>
              <Input
                id="res-edit-contest"
                value={editContest}
                onChange={(e) => setEditContest(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="res-edit-board" className="block text-sm font-medium">
                Banca
              </label>
              <Input
                id="res-edit-board"
                value={editBoard}
                onChange={(e) => setEditBoard(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="res-edit-date" className="block text-sm font-medium">
              Data
            </label>
            <Input
              id="res-edit-date"
              type="date"
              value={editDate}
              onChange={(e) => setEditDate(e.target.value)}
              required
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={isSavingMeta}>
              {isSavingMeta ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Salvar
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={scoringModalOpen}
        onClose={() => setScoringModalOpen(false)}
        title="Regras de pontuação da prova"
      >
        <form onSubmit={handleSaveScoring} className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <label htmlFor="pts-correct" className="block text-xs font-medium">
                Acerto
              </label>
              <Input
                id="pts-correct"
                type="number"
                step="0.01"
                value={ptsCorrect}
                onChange={(e) => setPtsCorrect(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="pts-wrong" className="block text-xs font-medium">
                Erro
              </label>
              <Input
                id="pts-wrong"
                type="number"
                step="0.01"
                value={ptsWrong}
                onChange={(e) => setPtsWrong(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="pts-blank" className="block text-xs font-medium">
                Em branco
              </label>
              <Input
                id="pts-blank"
                type="number"
                step="0.01"
                value={ptsBlank}
                onChange={(e) => setPtsBlank(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="void-policy" className="block text-xs font-medium">
              Questões anuladas
            </label>
            <select
              id="void-policy"
              value={voidPolicy}
              onChange={(e) => setVoidPolicy(e.target.value as VoidPolicy)}
              className="h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm"
            >
              <option value="EXCLUDE_FROM_TOTAL">Excluir do cálculo (0 pts)</option>
              <option value="AWARD_ALL">Contar ponto para todos</option>
              <option value="CUSTOM_POINTS">Pontuação personalizada por questão</option>
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setScoringModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={isSavingScoring}>
              {isSavingScoring ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Salvar e recalcular
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        title="Excluir prova"
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-secondary)]">
            Deseja realmente excluir <strong>{exam.name}</strong>? Esta ação não pode ser desfeita.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setDeleteModalOpen(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={handleConfirmDelete}
              disabled={isDeleting}
            >
              {isDeleting ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Excluir prova
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
