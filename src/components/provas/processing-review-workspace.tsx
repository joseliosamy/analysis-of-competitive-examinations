'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  Download,
  FileWarning,
  Grid,
  Keyboard,
  Plus,
  Save,
  Sparkles,
  Tags,
  Trash2,
  Type,
  XCircle,
} from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  emitNavigationDone,
  emitNavigationStart,
} from '@/components/ui/top-navigation-loader';
import type { CompactV2ImportPayload } from '@/modules/imports/compact-v2-adapter';
import { parseAnswersText, parseOfficialKeyText } from '@/modules/processing/answer-text-parser';
import {
  applyBookletKeyToDraft,
  type BlockingDraftError,
  collectBlockingDraftErrors,
  computeDraftSummary,
  computePerQuestionBreakdown,
  findSuspiciousStatementIssues,
  mergeBackgroundJobDraft,
  recomputeDraftValidation,
  resolveDraftQuestionWeight,
  sortOptionKeys,
  sortQuestionOptions,
  type WeightRuleRange,
} from '@/modules/processing/draft-utils';
import {
  hasReviewedExamQuestion,
  PENDING_EXAM_STATEMENT,
} from '@/modules/processing/exam-gap-review';
import type {
  CanonicalCatalogItemDto,
  ProcessingJobDto,
  TaxonomySuggestionDto,
} from './processing-types';
import { QuickAnswerGrid } from './quick-answer-grid';

type ReviewTab = 'answers' | 'official' | 'text' | 'classifications';
type AnswerSubMode = 'pending' | 'grid' | 'text';

interface ProcessingReviewWorkspaceProps {
  initialJob: ProcessingJobDto;
  initialSuggestions: TaxonomySuggestionDto[];
  canonicalCatalog: CanonicalCatalogItemDto[];
  initialAnswerSubMode?: AnswerSubMode;
  isBackgroundClassifying?: boolean;
  backgroundProgressText?: string | null;
  backgroundJobUpdate?: ProcessingJobDto | null;
  onJobUpdated: (job: ProcessingJobDto) => void;
}

const OFFICIAL_LETTERS_4 = ['A', 'B', 'C', 'D'] as const;
const OFFICIAL_LETTERS_5 = ['A', 'B', 'C', 'D', 'E'] as const;

interface OfficialKeyRowProps {
  n: number;
  questionType: string;
  alternativesCount: number;
  alternativeKeys?: string[];
  officialStatus: string;
  officialValue: unknown;
  keyVersionType: 'FINAL' | 'PROVISIONAL';
  userAnswerLabel: string;
  rowStatus: string;
  points: number;
  weight: number;
  isFocused: boolean;
  onUpdateOfficialKey: (
    n: number,
    status: 'FINAL' | 'PROVISIONAL' | 'VALID' | 'VOID' | 'UNKNOWN',
    value: 'TRUE' | 'FALSE' | 'A' | 'B' | 'C' | 'D' | 'E' | null,
  ) => void;
}

const OfficialKeyRow = React.memo(function OfficialKeyRow({
  n,
  questionType,
  alternativesCount,
  alternativeKeys,
  officialStatus,
  officialValue,
  keyVersionType,
  userAnswerLabel,
  rowStatus,
  points,
  weight,
  isFocused,
  onUpdateOfficialKey,
}: OfficialKeyRowProps) {
  const statusVariant =
    rowStatus === 'Acerto'
      ? 'correct'
      : rowStatus === 'Erro'
        ? 'incorrect'
        : rowStatus === 'Anulada'
          ? 'void'
          : rowStatus === 'Em branco'
            ? 'neutral'
            : 'pending';
  const isSingleChoice = questionType.toUpperCase() === 'SINGLE_CHOICE';
  const letters =
    alternativeKeys && alternativeKeys.length > 0
      ? alternativeKeys
      : alternativesCount === 4
        ? OFFICIAL_LETTERS_4
        : OFFICIAL_LETTERS_5;
  const normalizedVal = String(officialValue ?? '').trim().toUpperCase();

  return (
    <div
      id={`review-q-official-${n}`}
      className={`flex flex-col gap-2.5 rounded-[var(--radius-md)] border p-3 sm:flex-row sm:items-center sm:justify-between ${
        isFocused
          ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 ring-1 ring-[var(--brand-primary)]/40'
          : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-sm font-semibold tabular-nums">#{String(n).padStart(3, '0')}</span>
        <span className="text-[var(--text-secondary)]">
          Sua resp.: <strong className="text-[var(--text-primary)]">{userAnswerLabel}</strong>
        </span>
        <Badge variant={statusVariant}>{rowStatus}</Badge>
        <span className="font-semibold text-[var(--text-primary)] tabular-nums">
          {points >= 0 ? '+' : ''}
          {points.toLocaleString('pt-BR', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}{' '}
          pts
        </span>
        {weight !== 1 ? (
          <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
            (peso {weight})
          </span>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {isSingleChoice ? (
          letters.map((letter) => {
            const selected = officialStatus !== 'VOID' && normalizedVal === letter;
            return (
                <Button
                  key={letter}
                  type="button"
                  size="sm"
                  variant={selected ? 'primary' : 'secondary'}
                  onClick={() =>
                    onUpdateOfficialKey(
                      n,
                      keyVersionType,
                      letter as 'A' | 'B' | 'C' | 'D' | 'E',
                    )
                  }
                >
                  {letter}
                </Button>
            );
          })
        ) : (
          <>
            <Button
              type="button"
              size="sm"
              variant={officialStatus !== 'VOID' && officialValue === 'TRUE' ? 'primary' : 'secondary'}
              onClick={() => onUpdateOfficialKey(n, keyVersionType, 'TRUE')}
            >
              C
            </Button>
            <Button
              type="button"
              size="sm"
              variant={officialStatus !== 'VOID' && officialValue === 'FALSE' ? 'primary' : 'secondary'}
              onClick={() => onUpdateOfficialKey(n, keyVersionType, 'FALSE')}
            >
              E
            </Button>
          </>
        )}
        <Button
          type="button"
          size="sm"
          variant={officialStatus === 'VOID' ? 'primary' : 'secondary'}
          onClick={() => onUpdateOfficialKey(n, 'VOID', null)}
        >
          Anulada
        </Button>
      </div>
    </div>
  );
});

export function ProcessingReviewWorkspace({
  initialJob,
  initialSuggestions,
  canonicalCatalog,
  initialAnswerSubMode = 'pending',
  isBackgroundClassifying = false,
  backgroundProgressText = null,
  backgroundJobUpdate = null,
  onJobUpdated,
}: ProcessingReviewWorkspaceProps) {
  const router = useRouter();
  const [draft, setDraft] = React.useState<CompactV2ImportPayload>(() =>
    recomputeDraftValidation(initialJob.draftPayloadJson!),
  );
  const [suggestions, setSuggestions] =
    React.useState<TaxonomySuggestionDto[]>(initialSuggestions);
  const [keyVersionType, setKeyVersionType] = React.useState<'FINAL' | 'PROVISIONAL'>(
    initialJob.storageKeysJson?.answerKeyVersionType ?? 'FINAL',
  );
  const detectedBooklets = initialJob.progressJson?.detectedBooklets ?? null;
  const bookletNames = React.useMemo(
    () => (detectedBooklets ? Object.keys(detectedBooklets) : []),
    [detectedBooklets],
  );
  const [selectedBooklet, setSelectedBooklet] = React.useState<string>(
    initialJob.progressJson?.selectedBooklet ?? bookletNames[0] ?? '',
  );
  const [activeTab, setActiveTab] = React.useState<ReviewTab>('answers');
  const [answerSubMode, setAnswerSubMode] = React.useState<AnswerSubMode>(initialAnswerSubMode);
  const [rawTextInput, setRawTextInput] = React.useState(
    initialJob.storageKeysJson?.rawAnswersText ?? '',
  );
  const [isDirty, setIsDirty] = React.useState(false);
  const [isSaving, setIsSaving] = React.useState(false);
  const [isCommitting, setIsCommitting] = React.useState(false);
  const [isResolvingDoubtId, setIsResolvingDoubtId] = React.useState<string | null>(null);
  const [doubtItems, setDoubtItems] = React.useState(
    () => initialJob.progressJson?.doubtItems ?? [],
  );
  const [serverScorePreview, setServerScorePreview] = React.useState(
    () => initialJob.progressJson?.scorePreview ?? null,
  );
  const [scoringProvenance, setScoringProvenance] = React.useState(
    () => initialJob.progressJson?.scoringRuleProvenance ?? null,
  );
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [serverBlockingErrors, setServerBlockingErrors] = React.useState<BlockingDraftError[]>([]);
  const [officialViewMode, setOfficialViewMode] = React.useState<'pending' | 'all' | 'text'>('all');
  const [officialKeyTextInput, setOfficialKeyTextInput] = React.useState('');
  const [isReextractingKey, setIsReextractingKey] = React.useState(false);
  const [textViewMode, setTextViewMode] = React.useState<'pending' | 'all'>('pending');
  const [focusedQuestionNumber, setFocusedQuestionNumber] = React.useState<number | null>(null);
  const [useWeightRules, setUseWeightRules] = React.useState<boolean>(
    () => (initialJob.draftPayloadJson?.exam.scoring?.weight_rules?.length ?? 0) > 0,
  );
  const [canUndoAnswer, setCanUndoAnswer] = React.useState(false);
  const [autoSaveState, setAutoSaveState] = React.useState<'idle' | 'saving' | 'saved' | 'error'>(
    'idle',
  );

  const dirtyUserAnswersRef = React.useRef<Set<number>>(new Set());
  const dirtyOfficialKeysRef = React.useRef<Set<number>>(new Set());
  const dirtyExamRef = React.useRef(false);
  const answerHistoryRef = React.useRef<
    Array<{ n: number; prevStatus: string; prevValue: unknown }>
  >([]);
  const autoSaveTimerRef = React.useRef<number | null>(null);
  const autoSaveAbortRef = React.useRef<AbortController | null>(null);
  const lastMergedUpdateAtRef = React.useRef<string | null>(null);
  const draftRef = React.useRef(draft);
  React.useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  // Mescla atualizacoes vindas da classificacao em segundo plano sem perder nenhuma marcacao local
  React.useEffect(() => {
    if (!backgroundJobUpdate?.draftPayloadJson) return;
    const stamp = `${backgroundJobUpdate.updatedAt}:${backgroundJobUpdate.status}:${backgroundJobUpdate.progressJson?.batchesDone ?? 0}`;
    if (lastMergedUpdateAtRef.current === stamp) return;
    lastMergedUpdateAtRef.current = stamp;
    setDraft((prev) =>
      mergeBackgroundJobDraft(
        prev,
        backgroundJobUpdate.draftPayloadJson!,
        dirtyUserAnswersRef.current,
        dirtyOfficialKeysRef.current,
        dirtyExamRef.current,
      ),
    );
    if (backgroundJobUpdate.progressJson?.doubtItems) {
      setDoubtItems(backgroundJobUpdate.progressJson.doubtItems);
    }
    if (backgroundJobUpdate.progressJson?.scorePreview) {
      setServerScorePreview(backgroundJobUpdate.progressJson.scorePreview);
    }
  }, [backgroundJobUpdate]);

  const unresolvedHumanDoubts = React.useMemo(
    () => doubtItems.filter((d) => !d.resolved && d.requiresHumanReview),
    [doubtItems],
  );

  async function handleResolveSingleDoubt(
    doubtId: string,
    questionNumber: number | null,
    target: 'USER_ANSWER' | 'OFFICIAL_KEY' | 'SCORING_RULE',
    status: string,
    value: string | null,
  ) {
    setIsResolvingDoubtId(doubtId);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/processing-jobs/${initialJob.id}/resolve-doubts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resolutions: [{ doubtId, questionNumber, target, status, value }],
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: {
          job: ProcessingJobDto;
          scorePreview?: ProcessingJobDto['progressJson']['scorePreview'];
        };
        error?: { message: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setErrorMessage(json.error?.message ?? 'Não foi possível registrar a conferência.');
        return;
      }
      if (json.data.job.draftPayloadJson) {
        setDraft(recomputeDraftValidation(json.data.job.draftPayloadJson));
      }
      if (json.data.job.progressJson?.doubtItems) {
        setDoubtItems(json.data.job.progressJson.doubtItems);
      }
      if (json.data.scorePreview) {
        setServerScorePreview(json.data.scorePreview);
      }
      if (json.data.job.progressJson?.scoringRuleProvenance) {
        setScoringProvenance(json.data.job.progressJson.scoringRuleProvenance);
      }
      onJobUpdated(json.data.job);
      setStatusMessage('Conferência registrada e nota recalculada.');
    } catch {
      setErrorMessage('Erro ao salvar a conferência manual.');
    } finally {
      setIsResolvingDoubtId(null);
    }
  }

  const flushAnswersAutoSave = React.useCallback(
    async (overrideDraft?: CompactV2ImportPayload) => {
      if (isBackgroundClassifying) return;
      const dirtyNums = Array.from(dirtyUserAnswersRef.current);
      if (dirtyNums.length === 0) return;

      const sourceDraft = overrideDraft ?? draftRef.current;
      const payloadAnswers = dirtyNums
        .map((n) => sourceDraft.questions.find((q) => q.n === n))
        .filter((q): q is CompactV2ImportPayload['questions'][number] => Boolean(q))
        .map((q) => {
          const st = q.u.status.toUpperCase();
          return {
            n: q.n,
            status: (st === 'ANSWERED' ? 'ANSWERED' : st === 'BLANK' ? 'BLANK' : 'NOT_PROVIDED') as
              | 'ANSWERED'
              | 'BLANK'
              | 'NOT_PROVIDED',
            value: st === 'ANSWERED' && q.u.value != null ? String(q.u.value) : null,
          };
        });

      if (payloadAnswers.length === 0) return;

      autoSaveAbortRef.current?.abort();
      const controller = new AbortController();
      autoSaveAbortRef.current = controller;
      setAutoSaveState('saving');

      try {
        const res = await fetch(`/api/processing-jobs/${initialJob.id}/answers`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'MANUAL', answers: payloadAnswers }),
          signal: controller.signal,
        });
        if (!res.ok) {
          setAutoSaveState('error');
          return;
        }
        setAutoSaveState('saved');
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setAutoSaveState('error');
      }
    },
    [initialJob.id, isBackgroundClassifying],
  );

  const scheduleAnswersAutoSave = React.useCallback(() => {
    if (isBackgroundClassifying) return;
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
    }
    autoSaveTimerRef.current = window.setTimeout(() => {
      void flushAnswersAutoSave();
    }, 600);
  }, [flushAnswersAutoSave, isBackgroundClassifying]);

  // Assim que a classificacao em paralelo termina, envia automaticamente o que o usuario ja marcou
  React.useEffect(() => {
    if (!isBackgroundClassifying && dirtyUserAnswersRef.current.size > 0) {
      void flushAnswersAutoSave();
    }
  }, [isBackgroundClassifying, flushAnswersAutoSave]);

  React.useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current !== null) {
        window.clearTimeout(autoSaveTimerRef.current);
      }
      autoSaveAbortRef.current?.abort();
    };
  }, []);

  const summary = React.useMemo(() => computeDraftSummary(draft), [draft]);
  const perQuestionBreakdown = React.useMemo(() => computePerQuestionBreakdown(draft), [draft]);
  const breakdownByQ = React.useMemo(
    () => new Map(perQuestionBreakdown.map((row) => [row.n, row])),
    [perQuestionBreakdown],
  );
  const localBlockingErrors = React.useMemo(() => {
    const errors = collectBlockingDraftErrors(draft);
    const questionsByNumber = new Map(draft.questions.map((q) => [q.n, q]));
    for (const doubt of unresolvedHumanDoubts) {
      if (doubt.kind !== 'MISSING_QUESTION_NUMBER' || doubt.questionNumber === null) continue;
      const question = questionsByNumber.get(doubt.questionNumber);
      if (question && hasReviewedExamQuestion(question.s, question.a, doubt.validOptions ?? [])) continue;
      errors.push({
        questionNumber: doubt.questionNumber,
        field: 's',
        code: doubt.kind,
        message: 'Preencha o texto desta questão com base no caderno.',
        targetTab: 'text',
      });
    }
    return errors;
  }, [draft, unresolvedHumanDoubts]);
  const blockingErrors = React.useMemo(() => {
    const activeServerErrors =
      isDirty && localBlockingErrors.length === 0 ? [] : serverBlockingErrors;
    const merged: BlockingDraftError[] = [...localBlockingErrors];
    const seen = new Set(merged.map((e) => `${e.code}:${e.questionNumber ?? 'x'}:${e.field}`));
    for (const se of activeServerErrors) {
      const k = `${se.code}:${se.questionNumber ?? 'x'}:${se.field}`;
      if (!seen.has(k)) {
        merged.push(se);
        seen.add(k);
      }
    }
    return merged;
  }, [localBlockingErrors, serverBlockingErrors, isDirty]);

  function handleJumpToError(err: BlockingDraftError) {
    setActiveTab(err.targetTab);
    if (err.targetTab === 'text') {
      setTextViewMode('all');
    } else if (err.targetTab === 'official') {
      setOfficialViewMode('all');
    } else if (err.targetTab === 'answers') {
      setAnswerSubMode('grid');
    }
    if (err.questionNumber !== null) {
      setFocusedQuestionNumber(err.questionNumber);
      setTimeout(() => {
        const el = document.getElementById(`review-q-${err.targetTab}-${err.questionNumber}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 60);
    }
  }
  const draftQuestionType = React.useMemo(
    () =>
      draft.exam.evaluation_mode?.toUpperCase() === 'SINGLE_CHOICE' ||
      draft.questions.some((q) => q.t.toUpperCase() === 'SINGLE_CHOICE')
        ? ('SINGLE_CHOICE' as const)
        : ('TRUE_FALSE' as const),
    [draft.exam.evaluation_mode, draft.questions],
  );
  const textPreview = React.useMemo(
    () =>
      parseAnswersText(rawTextInput, draft.questions.length, {
        questionType: draftQuestionType,
      }),
    [rawTextInput, draft.questions.length, draftQuestionType],
  );
  const officialKeyTextPreview = React.useMemo(
    () =>
      parseOfficialKeyText(officialKeyTextInput, draft.questions.length, {
        questionType: draftQuestionType,
        versionType: keyVersionType,
      }),
    [officialKeyTextInput, draft.questions.length, draftQuestionType, keyVersionType],
  );

  const cropByQuestion = React.useMemo(() => {
    const map = new Map<number, ProcessingJobDto['omrCropsJson'][number]>();
    for (const c of initialJob.omrCropsJson ?? []) {
      map.set(c.questionNumber, c);
    }
    return map;
  }, [initialJob.omrCropsJson]);

  const taxMap = React.useMemo(
    () => new Map(draft.taxonomies.map((t) => [t.id, t])),
    [draft.taxonomies],
  );

  const pendingAnswerItems = React.useMemo(
    () =>
      draft.questions.filter((q) => {
        const s = q.u.status.toUpperCase();
        return s === 'UNREADABLE' || s === 'UNKNOWN' || cropByQuestion.has(q.n);
      }),
    [draft.questions, cropByQuestion],
  );

  const pendingOfficialItems = React.useMemo(
    () =>
      draft.questions.filter((q) => {
        const s = q.g.status.toUpperCase();
        return s === 'UNKNOWN' || s === 'VOID';
      }),
    [draft.questions],
  );

  const statementIssueItems = React.useMemo(
    () =>
      draft.questions
        .map((q) => ({ q, issues: findSuspiciousStatementIssues(q.s) }))
        .filter((item) => item.issues.length > 0),
    [draft.questions],
  );

  const pendingClassificationItems = React.useMemo(() => {
    const suggByQ = new Map(suggestions.map((s) => [s.questionNumber, s]));
    return draft.questions
      .filter((q) => {
        if (!q.c || q.c.length === 0) return true;
        if (q.c.some((cid) => taxMap.get(cid)?.confidence === 'LOW')) return true;
        return suggByQ.has(q.n) && suggByQ.get(q.n)?.status === 'PENDING';
      })
      .map((q) => ({ q, suggestion: suggByQ.get(q.n) ?? null }));
  }, [draft.questions, taxMap, suggestions]);

  function updateExamField<K extends keyof CompactV2ImportPayload['exam']>(
    key: K,
    value: CompactV2ImportPayload['exam'][K],
  ) {
    dirtyExamRef.current = true;
    setDraft((prev) => recomputeDraftValidation({ ...prev, exam: { ...prev.exam, [key]: value } }));
    setIsDirty(true);
  }

  function updateScoringField<
    K extends keyof NonNullable<CompactV2ImportPayload['exam']['scoring']>,
  >(key: K, value: NonNullable<CompactV2ImportPayload['exam']['scoring']>[K]) {
    setDraft((prev) =>
      recomputeDraftValidation({
        ...prev,
        exam: {
          ...prev.exam,
          scoring: {
            correct: prev.exam.scoring?.correct ?? 1,
            wrong: prev.exam.scoring?.wrong ?? -1,
            blank: prev.exam.scoring?.blank ?? 0,
            void_policy: prev.exam.scoring?.void_policy ?? 'AWARD_TO_ALL',
            allow_negative: prev.exam.scoring?.allow_negative ?? true,
            ...(prev.exam.scoring?.weight_rules
              ? { weight_rules: prev.exam.scoring.weight_rules }
              : {}),
            [key]: value,
          },
        },
      }),
    );
    setIsDirty(true);
  }

  function applyWeightRules(nextRules: WeightRuleRange[] | undefined) {
    setDraft((prev) => {
      const nextScoring = {
        correct: prev.exam.scoring?.correct ?? 1,
        wrong: prev.exam.scoring?.wrong ?? 0,
        blank: prev.exam.scoring?.blank ?? 0,
        void_policy: prev.exam.scoring?.void_policy ?? 'AWARD_TO_ALL',
        allow_negative: prev.exam.scoring?.allow_negative ?? false,
        ...(nextRules && nextRules.length > 0 ? { weight_rules: nextRules } : {}),
      };
      const nextQuestions = prev.questions.map((q) => {
        const w = resolveDraftQuestionWeight(q.n, undefined, nextRules);
        return { ...q, w };
      });
      return recomputeDraftValidation({
        ...prev,
        exam: { ...prev.exam, scoring: nextScoring },
        questions: nextQuestions,
      });
    });
    setIsDirty(true);
  }

  function toggleWeightRules(enabled: boolean) {
    setUseWeightRules(enabled);
    if (enabled) {
      const current = draft.exam.scoring?.weight_rules;
      if (!current || current.length === 0) {
        const total = draft.questions.length || 50;
        applyWeightRules([{ from: 1, to: total, weight: 1 }]);
      }
    } else {
      applyWeightRules(undefined);
    }
  }

  function updateQuestionOptionText(n: number, optIdx: number, newText: string) {
    setDraft((prev) =>
      recomputeDraftValidation({
        ...prev,
        questions: prev.questions.map((q) => {
          if (q.n !== n) return q;
          const nextAlts: Array<[string, string | null]> = [...(q.a ?? [])];
          const cur = nextAlts[optIdx];
          if (!cur) return q;
          nextAlts[optIdx] = [cur[0], newText];
          return { ...q, a: nextAlts };
        }),
      }),
    );
    setIsDirty(true);
  }

  function addQuestionOption(n: number) {
    setDraft((prev) =>
      recomputeDraftValidation({
        ...prev,
        questions: prev.questions.map((q) => {
          if (q.n !== n) return q;
          const cur = [...(q.a ?? [])];
          const used = new Set(cur.map(([k]) => k.trim().toUpperCase()));
          const nextKey = (['A', 'B', 'C', 'D', 'E'] as const).find((k) => !used.has(k));
          if (!nextKey) return q;
          cur.push([nextKey, '']);
          return { ...q, a: sortQuestionOptions(cur) };
        }),
      }),
    );
    setIsDirty(true);
  }

  function removeQuestionOption(n: number, optIdx: number) {
    setDraft((prev) =>
      recomputeDraftValidation({
        ...prev,
        questions: prev.questions.map((q) => {
          if (q.n !== n) return q;
          const cur = (q.a ?? []).filter((_, i) => i !== optIdx);
          return { ...q, a: cur };
        }),
      }),
    );
    setIsDirty(true);
  }

  const updateQuestionAnswer = React.useCallback(
    (
      n: number,
      status: 'ANSWERED' | 'BLANK' | 'NOT_PROVIDED',
      value: 'TRUE' | 'FALSE' | 'A' | 'B' | 'C' | 'D' | 'E' | null,
    ) => {
      dirtyUserAnswersRef.current.add(n);
      setDraft((prev) => {
        const currentQ = prev.questions.find((q) => q.n === n);
        if (currentQ) {
          answerHistoryRef.current = [
            ...answerHistoryRef.current.slice(-49),
            { n, prevStatus: currentQ.u.status, prevValue: currentQ.u.value },
          ];
          setCanUndoAnswer(true);
        }
        return recomputeDraftValidation({
          ...prev,
          questions: prev.questions.map((q) =>
            q.n === n ? { ...q, u: { status, value: status === 'ANSWERED' ? value : null } } : q,
          ),
        });
      });
      setIsDirty(true);
      scheduleAnswersAutoSave();
    },
    [scheduleAnswersAutoSave],
  );

  const handleUndoAnswer = React.useCallback(() => {
    const last = answerHistoryRef.current.pop();
    setCanUndoAnswer(answerHistoryRef.current.length > 0);
    if (!last) return;
    dirtyUserAnswersRef.current.add(last.n);
    setDraft((prev) =>
      recomputeDraftValidation({
        ...prev,
        questions: prev.questions.map((q) =>
          q.n === last.n
            ? {
                ...q,
                u: {
                  status: last.prevStatus,
                  value: last.prevStatus.toUpperCase() === 'ANSWERED' ? last.prevValue : null,
                },
              }
            : q,
        ),
      }),
    );
    setIsDirty(true);
    scheduleAnswersAutoSave();
  }, [scheduleAnswersAutoSave]);

  const handleMarkRemainingBlank = React.useCallback(() => {
    setDraft((prev) =>
      recomputeDraftValidation({
        ...prev,
        questions: prev.questions.map((q) => {
          const s = q.u.status.toUpperCase();
          if (s === 'ANSWERED' || s === 'BLANK') return q;
          dirtyUserAnswersRef.current.add(q.n);
          return { ...q, u: { status: 'BLANK', value: null } };
        }),
      }),
    );
    setIsDirty(true);
    scheduleAnswersAutoSave();
  }, [scheduleAnswersAutoSave]);

  const updateOfficialKey = React.useCallback(
    (
      n: number,
      status: 'FINAL' | 'PROVISIONAL' | 'VALID' | 'VOID' | 'UNKNOWN',
      value: 'TRUE' | 'FALSE' | 'A' | 'B' | 'C' | 'D' | 'E' | null,
    ) => {
      dirtyOfficialKeysRef.current.add(n);
      setDraft((prev) =>
        recomputeDraftValidation({
          ...prev,
          questions: prev.questions.map((q) =>
            q.n === n ? { ...q, g: { status, value: status === 'VOID' ? null : value } } : q,
          ),
        }),
      );
      setIsDirty(true);
    },
    [],
  );

  const updateQuestionStatement = React.useCallback((n: number, statement: string) => {
    setDraft((prev) =>
      recomputeDraftValidation({
        ...prev,
        questions: prev.questions.map((q) => (q.n === n ? { ...q, s: statement } : q)),
      }),
    );
    setIsDirty(true);
  }, []);

  const assignCanonicalNode = React.useCallback(
    (n: number, canonicalNodeId: string) => {
      if (!canonicalNodeId) {
        setDraft((prev) =>
          recomputeDraftValidation({
            ...prev,
            questions: prev.questions.map((q) => (q.n === n ? { ...q, c: [] } : q)),
          }),
        );
        setIsDirty(true);
        return;
      }
      const item = canonicalCatalog.find((c) => c.id === canonicalNodeId);
      if (!item) return;

      const taxId = `CANON_${item.id}`;
      setDraft((prev) => {
        const hasTax = prev.taxonomies.some((t) => t.id === taxId);
        const nextTaxonomies = hasTax
          ? prev.taxonomies
          : [
              ...prev.taxonomies,
              {
                id: taxId,
                subject: item.subjectName,
                path: Array.isArray(item.topicPath) ? item.topicPath : [],
                confidence: 'HIGH' as const,
              },
            ];
        return recomputeDraftValidation({
          ...prev,
          taxonomies: nextTaxonomies,
          questions: prev.questions.map((q) => (q.n === n ? { ...q, c: [taxId] } : q)),
        });
      });
      setSuggestions((prev) =>
        prev.map((s) => (s.questionNumber === n ? { ...s, status: 'APPROVED' } : s)),
      );
      setIsDirty(true);
    },
    [canonicalCatalog],
  );

  const quickGridQuestions = React.useMemo(
    () =>
      draft.questions.map((q) => ({
        n: q.n,
        questionType: q.t,
        alternativesCount: q.a?.length,
        alternativeKeys: q.a ? sortOptionKeys(q.a.map(([k]) => k)) : undefined,
        status: q.u.status,
        value: q.u.value,
      })),
    [draft.questions],
  );

  async function applyTextAnswers() {
    setErrorMessage(null);
    setStatusMessage(null);
    setIsSaving(true);
    try {
      const res = await fetch(`/api/processing-jobs/${initialJob.id}/answers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'TEXT', rawText: rawTextInput }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { job: ProcessingJobDto; parseResult: { errors: string[]; appliedCount: number } };
        error?: { message: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setErrorMessage(json.error?.message ?? 'Não foi possível aplicar as respostas em texto.');
        return;
      }
      if (json.data.job.draftPayloadJson) {
        setDraft(recomputeDraftValidation(json.data.job.draftPayloadJson));
      }
      onJobUpdated(json.data.job);
      setIsDirty(false);
      setStatusMessage(
        `${json.data.parseResult.appliedCount} resposta(s) aplicada(s) a partir do texto.`,
      );
    } catch {
      setErrorMessage('Erro de comunicação ao aplicar respostas em texto.');
    } finally {
      setIsSaving(false);
    }
  }

  async function handleReextractOfficialKey() {
    setErrorMessage(null);
    setStatusMessage(null);
    setIsReextractingKey(true);
    emitNavigationStart({ persistent: true });
    try {
      const hasUnknown = draft.questions.some(
        (q) => q.g.status.trim().toUpperCase() === 'UNKNOWN',
      );
      const res = await fetch(`/api/processing-jobs/${initialJob.id}/reextract-key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: hasUnknown ? 'MISSING_ONLY' : 'ALL',
          bookletHint: selectedBooklet || draft.booklets[0]?.code || null,
          positionHint: draft.exam.positions?.[0] ?? null,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: {
          job: ProcessingJobDto;
          recoveredCount: number;
          remainingPendingCount: number;
          warnings: string[];
        };
        error?: { message: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setErrorMessage(json.error?.message ?? 'Não foi possível reler o gabarito com IA.');
        return;
      }
      if (json.data.job.draftPayloadJson) {
        setDraft(recomputeDraftValidation(json.data.job.draftPayloadJson));
      }
      onJobUpdated(json.data.job);
      setIsDirty(false);
      if (json.data.recoveredCount > 0) {
        setStatusMessage(
          `${json.data.recoveredCount} item(ns) do gabarito recuperado(s) com IA.${
            json.data.remainingPendingCount > 0
              ? ` Ainda restam ${json.data.remainingPendingCount} pendente(s).`
              : ' Gabarito completo!'
          }`,
        );
      } else {
        setErrorMessage(
          json.data.warnings?.[0] ??
            'Nenhum novo item foi recuperado pela IA. Use "Entrada por texto" ou preencha manualmente.',
        );
      }
    } catch {
      setErrorMessage('Erro de comunicação ao reler o gabarito com IA.');
    } finally {
      setIsReextractingKey(false);
      emitNavigationDone();
    }
  }

  function applyOfficialKeyFromText() {
    setErrorMessage(null);
    setStatusMessage(null);
    if (officialKeyTextPreview.items.length === 0) {
      setErrorMessage(
        officialKeyTextPreview.errors[0] ?? 'Cole um gabarito válido antes de aplicar.',
      );
      return;
    }
    const map = new Map(officialKeyTextPreview.items.map((item) => [item.n, item]));
    setDraft((prev) =>
      recomputeDraftValidation({
        ...prev,
        questions: prev.questions.map((q) => {
          const hit = map.get(q.n);
          if (!hit) return q;
          return {
            ...q,
            g: {
              ...q.g,
              status: hit.status,
              value: hit.status === 'VOID' ? null : hit.value,
            },
          };
        }),
      }),
    );
    setIsDirty(true);
    setOfficialViewMode('all');
    setStatusMessage(
      `${officialKeyTextPreview.items.length} item(ns) do gabarito aplicados a partir do texto. Clique em "Salvar alterações" para persistir.`,
    );
  }

  async function saveDraftToServer(): Promise<boolean> {
    setErrorMessage(null);
    setStatusMessage(null);
    setIsSaving(true);
    emitNavigationStart({ persistent: true });
    try {
      const res = await fetch(`/api/processing-jobs/${initialJob.id}/draft`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exam: {
            title: draft.exam.title ?? null,
            institution: draft.exam.institution ?? null,
            contest: draft.exam.contest ?? null,
            board: draft.exam.board ?? null,
            year: draft.exam.year ?? null,
            exam_date: draft.exam.exam_date ?? null,
            positions: draft.exam.positions ?? [],
            scoring: {
              ...draft.exam.scoring,
              weight_rules: useWeightRules ? (draft.exam.scoring?.weight_rules ?? []) : [],
            },
          },
          bookletCode: draft.booklets[0]?.code ?? null,
          answerKeyVersionType: keyVersionType,
          newTaxonomies: draft.taxonomies,
          questions: draft.questions.map((q) => ({
            n: q.n,
            s: q.s,
            ...(q.a !== undefined ? { a: q.a } : {}),
            w: q.w ?? null,
            u: q.u,
            g: q.g,
            c: q.c,
          })),
          resolveSuggestions: suggestions
            .filter((s) => s.status !== 'PENDING')
            .map((s) => ({ id: s.id, status: s.status as 'APPROVED' | 'MERGED' | 'REJECTED' })),
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { job: ProcessingJobDto };
        error?: { message: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setErrorMessage(json.error?.message ?? 'Não foi possível salvar as alterações.');
        return false;
      }
      if (json.data.job.draftPayloadJson) {
        setDraft(recomputeDraftValidation(json.data.job.draftPayloadJson));
      }
      if (json.data.job.progressJson.doubtItems) {
        setDoubtItems(json.data.job.progressJson.doubtItems);
      }
      if (json.data.job.progressJson.scorePreview) {
        setServerScorePreview(json.data.job.progressJson.scorePreview);
      }
      onJobUpdated(json.data.job);
      dirtyUserAnswersRef.current.clear();
      dirtyOfficialKeysRef.current.clear();
      dirtyExamRef.current = false;
      setAutoSaveState('saved');
      setIsDirty(false);
      setStatusMessage('Alterações salvas com sucesso.');
      return true;
    } catch {
      setErrorMessage('Erro de comunicação ao salvar alterações.');
      return false;
    } finally {
      setIsSaving(false);
      emitNavigationDone();
    }
  }

  async function handleCommit() {
    setErrorMessage(null);
    if (localBlockingErrors.length > 0) {
      setErrorMessage(
        `Não é possível confirmar: existem ${localBlockingErrors.length} erro(s) impeditivo(s). Corrija os itens destacados abaixo.`,
      );
      return;
    }
    if (isDirty) {
      const saved = await saveDraftToServer();
      if (!saved) return;
    }
    setIsCommitting(true);
    emitNavigationStart({ persistent: true });
    let navigating = false;
    try {
      const res = await fetch(`/api/processing-jobs/${initialJob.id}/commit`, {
        method: 'POST',
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { examId: string };
        error?: {
          message: string;
          blocking_errors?: Array<{
            questionNumber: number | null;
            field: string;
            code: string;
            message: string;
          }>;
        };
      };
      if (!res.ok || !json.ok || !json.data?.examId) {
        if (json.error?.blocking_errors?.length) {
          setServerBlockingErrors(
            json.error.blocking_errors.map((be) => ({
              ...be,
              targetTab: be.field.includes('.g')
                ? 'official'
                : be.field.includes('.u')
                  ? 'answers'
                  : 'text',
            })),
          );
        }
        setErrorMessage(json.error?.message ?? 'Não foi possível confirmar a importação.');
        return;
      }
      setServerBlockingErrors([]);
      navigating = true;
      router.push(`/provas/${json.data.examId}`);
      router.refresh();
    } catch {
      setErrorMessage('Erro inesperado ao confirmar a prova.');
    } finally {
      setIsCommitting(false);
      if (!navigating) {
        emitNavigationDone();
      }
    }
  }

  const formattedNetScore = summary.netScore.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  return (
    <div className="space-y-5 pb-24">
      {isBackgroundClassifying ? (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--brand-primary)]/35 bg-[var(--brand-primary)]/10 px-4 py-2.5 text-xs text-[var(--text-primary)]"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <span
              className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[var(--brand-primary)] border-t-transparent"
              aria-hidden="true"
            />
            {backgroundProgressText ||
              'Organizando matérias com IA em segundo plano...'}
          </span>
          <span className="text-[var(--text-secondary)]">
            Pode preencher seu cartão-resposta agora — nada será perdido.
          </span>
        </div>
      ) : null}

      {initialJob.reusedExamSource ? (
        <div className="inline-flex items-center gap-2 rounded-[var(--radius-pill)] border border-[var(--status-correct-border)] bg-[var(--status-correct-bg)] px-3 py-1.5 text-xs font-medium text-[var(--status-correct-fg)]">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          Prova já catalogada — extração reaproveitada
        </div>
      ) : null}

      {initialJob.progressJson?.classifierProvider || initialJob.progressJson?.classifierError ? (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border px-3.5 py-2 text-xs ${
            initialJob.progressJson?.classifierError
              ? 'border-[var(--status-incorrect-border)] bg-[var(--status-incorrect-bg)] text-[var(--status-incorrect-fg)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={initialJob.progressJson?.classifierError ? 'incorrect' : 'info'}>
              Classificador: {initialJob.progressJson?.classifierProvider ?? 'não iniciado'}
              {initialJob.progressJson?.classifierModel
                ? ` (${initialJob.progressJson.classifierModel})`
                : ''}
            </Badge>
            {typeof initialJob.progressJson?.classifiedCount === 'number' ? (
              <span>
                <strong className="text-[var(--text-primary)] tabular-nums">
                  {initialJob.progressJson.classifiedCount}
                </strong>{' '}
                / {draft.questions.length} classificadas
              </span>
            ) : null}
          </div>
          {initialJob.progressJson?.classifierError ? (
            <span className="font-medium">{initialJob.progressJson.classifierError}</span>
          ) : null}
        </div>
      ) : null}

      {blockingErrors.length > 0 ? (
        <Alert variant="error" role="alert" className="space-y-2.5">
          <div className="flex items-start gap-2 font-semibold">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Não é possível confirmar: existem {blockingErrors.length} erro(s) impeditivo(s).
            </span>
          </div>
          <ul className="space-y-1.5 pl-6 text-xs">
            {blockingErrors.map((err, idx) => (
              <li
                key={`${err.code}-${err.questionNumber ?? 'x'}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded bg-black/5 px-2.5 py-1.5 dark:bg-black/25"
              >
                <span className="break-words">{err.message}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => handleJumpToError(err)}
                >
                  Corrigir agora
                </Button>
              </li>
            ))}
          </ul>
        </Alert>
      ) : errorMessage ? (
        <Alert variant="error" role="alert" className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </Alert>
      ) : null}

      {statusMessage ? (
        <Alert variant="success" className="flex items-start gap-2">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{statusMessage}</span>
        </Alert>
      ) : null}

      {unresolvedHumanDoubts.length > 0 ? (
        <Card className="border-[var(--status-pending-border)] bg-[var(--status-pending-bg)]">
          <CardContent className="space-y-3 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--status-pending-fg)]">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Conferência necessária ({unresolvedHumanDoubts.length}{' '}
                  {unresolvedHumanDoubts.length === 1 ? 'pendência' : 'pendências'})
                </span>
              </div>
              <Badge variant="pending">Resultado Parcial — feche após conferir</Badge>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Os itens abaixo apresentaram leitura duvidosa e permanecem pendentes (distintos de em
              branco). Confirme ou corrija para liberar o fechamento da nota final.
            </p>
            <ul className="space-y-2">
              {unresolvedHumanDoubts.map((d) => {
                const isMissingQuestion = d.kind === 'MISSING_QUESTION_NUMBER';
                const isRule = d.kind === 'UNCERTAIN_SCORING_RULE';
                const isKey =
                  d.kind === 'MISSING_OFFICIAL_KEY' || d.kind === 'OUT_OF_RANGE_OFFICIAL_KEY';
                const target: 'USER_ANSWER' | 'OFFICIAL_KEY' | 'SCORING_RULE' = isRule
                  ? 'SCORING_RULE'
                  : isKey
                    ? 'OFFICIAL_KEY'
                    : 'USER_ANSWER';
                const options =
                  draftQuestionType === 'TRUE_FALSE'
                    ? [
                        { label: 'C', status: isKey ? 'FINAL' : 'ANSWERED', value: 'TRUE' },
                        { label: 'E', status: isKey ? 'FINAL' : 'ANSWERED', value: 'FALSE' },
                      ]
                    : (['A', 'B', 'C', 'D', 'E'] as const).map((ltr) => ({
                        label: ltr,
                        status: isKey ? 'FINAL' : 'ANSWERED',
                        value: ltr,
                      }));
                return (
                  <li
                    key={d.id}
                    className="flex flex-col gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-medium text-[var(--text-primary)]">
                        {d.questionNumber ? `Questão #${d.questionNumber}: ` : ''}
                        {d.reason}
                      </p>
                      {d.excerpt ? (
                        <p className={`${isMissingQuestion ? 'break-words' : 'truncate'} font-mono text-[11px] text-[var(--text-secondary)]`}>
                          “{d.excerpt}”
                        </p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isMissingQuestion ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            handleJumpToError({
                              questionNumber: d.questionNumber,
                              code: d.kind,
                              field: 's',
                              message: d.reason,
                              targetTab: 'text',
                            })
                          }
                        >
                          Preencher questão
                        </Button>
                      ) : isRule ? (
                        <Button
                          type="button"
                          size="sm"
                          disabled={isResolvingDoubtId === d.id}
                          onClick={() =>
                            void handleResolveSingleDoubt(d.id, null, 'SCORING_RULE', 'CONFIRMED', null)
                          }
                        >
                          Confirmar regra atual
                        </Button>
                      ) : (
                        <>
                          {options.map((opt) => (
                            <Button
                              key={opt.label}
                              type="button"
                              size="sm"
                              variant="secondary"
                              disabled={isResolvingDoubtId === d.id}
                              onClick={() =>
                                void handleResolveSingleDoubt(
                                  d.id,
                                  d.questionNumber,
                                  target,
                                  opt.status,
                                  opt.value,
                                )
                              }
                            >
                              {opt.label}
                            </Button>
                          ))}
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={isResolvingDoubtId === d.id}
                            onClick={() =>
                              void handleResolveSingleDoubt(
                                d.id,
                                d.questionNumber,
                                target,
                                isKey ? 'VOID' : 'BLANK',
                                null,
                              )
                            }
                          >
                            {isKey ? 'Anulada' : 'Branco'}
                          </Button>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {/* Cabecalho editavel + Regras de pontuacao + Previa da nota */}
      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                  Revisão da Prova antes de importar
                </h2>
                <Badge
                  variant={
                    unresolvedHumanDoubts.length > 0 || serverScorePreview?.isPartial
                      ? 'pending'
                      : 'correct'
                  }
                >
                  {unresolvedHumanDoubts.length > 0 || serverScorePreview?.isPartial
                    ? 'Resultado Parcial'
                    : 'Nota Pronta'}
                </Badge>
                {scoringProvenance ? (
                  <Badge variant="neutral">
                    {scoringProvenance.source === 'EXAM_INSTRUCTIONS'
                      ? 'Regra escrita na prova'
                      : scoringProvenance.source === 'BOARD_DB'
                        ? `Regra da banca (${scoringProvenance.scope.split(':')[0]})`
                        : scoringProvenance.source === 'AI_INFERRED'
                          ? 'Regra inferida por IA'
                          : 'Regra padrão'}
                  </Badge>
                ) : null}
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                Ajuste metadados, regras de pontuação ou pendências. Sua nota prévia é atualizada
                automaticamente.
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-[var(--brand-primary)]/30 bg-[var(--brand-primary)]/10 px-4 py-2 text-right">
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                Prévia da nota líquida
              </p>
              <p className="text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                {formattedNetScore}
                <span className="ml-1 text-xs font-normal text-[var(--text-secondary)]">
                  / {summary.maxPossibleScore.toLocaleString('pt-BR')} pts
                </span>
              </p>
            </div>
          </div>

          {/* Metadados editaveis */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1 sm:col-span-2">
              <label htmlFor="rev-title" className="text-xs font-medium text-[var(--text-secondary)]">
                Título / Concurso
              </label>
              <Input
                id="rev-title"
                value={draft.exam.title ?? ''}
                onChange={(e) => updateExamField('title', e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="rev-inst" className="text-xs font-medium text-[var(--text-secondary)]">
                Órgão
              </label>
              <Input
                id="rev-inst"
                value={draft.exam.institution ?? ''}
                onChange={(e) => updateExamField('institution', e.target.value || null)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="rev-board" className="text-xs font-medium text-[var(--text-secondary)]">
                Banca
              </label>
              <Input
                id="rev-board"
                value={draft.exam.board ?? ''}
                onChange={(e) => updateExamField('board', e.target.value || null)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="rev-year" className="text-xs font-medium text-[var(--text-secondary)]">
                Ano da edição
              </label>
              <Input
                id="rev-year"
                type="number"
                value={draft.exam.year ?? ''}
                onChange={(e) =>
                  updateExamField(
                    'year',
                    e.target.value ? Number.parseInt(e.target.value, 10) : null,
                  )
                }
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="rev-date" className="text-xs font-medium text-[var(--text-secondary)]">
                Data de aplicação
              </label>
              <Input
                id="rev-date"
                type="date"
                value={draft.exam.exam_date ?? ''}
                onChange={(e) => updateExamField('exam_date', e.target.value || null)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="rev-pos" className="text-xs font-medium text-[var(--text-secondary)]">
                Cargo
              </label>
              <Input
                id="rev-pos"
                value={draft.exam.positions?.[0] ?? ''}
                onChange={(e) =>
                  updateExamField('positions', e.target.value ? [e.target.value] : [])
                }
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="rev-booklet" className="text-xs font-medium text-[var(--text-secondary)]">
                Caderno
              </label>
              <Input
                id="rev-booklet"
                value={draft.booklets[0]?.code ?? ''}
                onChange={(e) => {
                  const code = e.target.value;
                  setDraft((prev) =>
                    recomputeDraftValidation({
                      ...prev,
                      booklets: prev.booklets.length
                        ? [{ ...prev.booklets[0]!, code }, ...prev.booklets.slice(1)]
                        : [{ id: 'B1', code, version: null, expected_questions: prev.questions.length }],
                    }),
                  );
                  setIsDirty(true);
                }}
              />
            </div>
          </div>

          {/* Regras de pontuacao */}
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3.5">
            <p className="mb-2.5 text-xs font-semibold text-[var(--text-primary)]">
              Regras de pontuação
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="space-y-1">
                <label htmlFor="sc-correct" className="text-[11px] text-[var(--text-secondary)]">
                  Acerto
                </label>
                <Input
                  id="sc-correct"
                  type="number"
                  step="0.5"
                  value={draft.exam.scoring?.correct ?? 1}
                  onChange={(e) =>
                    updateScoringField('correct', Number.parseFloat(e.target.value) || 0)
                  }
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="sc-wrong" className="text-[11px] text-[var(--text-secondary)]">
                  Erro
                </label>
                <Input
                  id="sc-wrong"
                  type="number"
                  step="0.5"
                  value={draft.exam.scoring?.wrong ?? -1}
                  onChange={(e) =>
                    updateScoringField('wrong', Number.parseFloat(e.target.value) || 0)
                  }
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="sc-blank" className="text-[11px] text-[var(--text-secondary)]">
                  Em branco
                </label>
                <Input
                  id="sc-blank"
                  type="number"
                  step="0.5"
                  value={draft.exam.scoring?.blank ?? 0}
                  onChange={(e) =>
                    updateScoringField('blank', Number.parseFloat(e.target.value) || 0)
                  }
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="sc-void" className="text-[11px] text-[var(--text-secondary)]">
                  Anuladas
                </label>
                <select
                  id="sc-void"
                  value={draft.exam.scoring?.void_policy ?? 'AWARD_TO_ALL'}
                  onChange={(e) => updateScoringField('void_policy', e.target.value)}
                  className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)]"
                >
                  <option value="AWARD_TO_ALL">Ponto para todos</option>
                  <option value="EXCLUDE_FROM_TOTAL">Excluir do total</option>
                </select>
              </div>
              <div className="flex items-end pb-1.5">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    checked={draft.exam.scoring?.allow_negative ?? true}
                    onChange={(e) => updateScoringField('allow_negative', e.target.checked)}
                  />
                  Nota negativa
                </label>
              </div>
            </div>

            {/* Toggle e editor de pesos por faixa */}
            <div className="mt-3 border-t border-[var(--border-subtle)] pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    checked={useWeightRules}
                    onChange={(e) => toggleWeightRules(e.target.checked)}
                  />
                  Usar pesos por faixa de questões
                </label>
                {useWeightRules ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      const current = draft.exam.scoring?.weight_rules ?? [];
                      const lastEnd = current.reduce((acc, r) => Math.max(acc, r.to), 0);
                      const maxQ = draft.questions.length || 50;
                      const nextFrom = Math.min(maxQ, lastEnd + 1);
                      const nextTo = Math.min(maxQ, nextFrom + 4);
                      applyWeightRules([...current, { from: nextFrom, to: nextTo, weight: 1 }]);
                    }}
                  >
                    <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                    Adicionar faixa
                  </Button>
                ) : null}
              </div>

              {useWeightRules ? (
                <div className="mt-2.5 space-y-2">
                  {(draft.exam.scoring?.weight_rules ?? []).map((rule, idx) => (
                    <div
                      key={`wr-${idx}`}
                      className="grid grid-cols-12 items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2"
                    >
                      <div className="col-span-3 space-y-0.5">
                        <span className="block text-[10px] text-[var(--text-secondary)]">De</span>
                        <Input
                          type="number"
                          min={1}
                          value={rule.from}
                          aria-label={`Faixa ${idx + 1} de`}
                          onChange={(e) => {
                            const next = [...(draft.exam.scoring?.weight_rules ?? [])];
                            next[idx] = {
                              ...rule,
                              from: Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                            };
                            applyWeightRules(next);
                          }}
                        />
                      </div>
                      <div className="col-span-3 space-y-0.5">
                        <span className="block text-[10px] text-[var(--text-secondary)]">Até</span>
                        <Input
                          type="number"
                          min={1}
                          value={rule.to}
                          aria-label={`Faixa ${idx + 1} até`}
                          onChange={(e) => {
                            const next = [...(draft.exam.scoring?.weight_rules ?? [])];
                            next[idx] = {
                              ...rule,
                              to: Math.max(rule.from, Number.parseInt(e.target.value, 10) || rule.from),
                            };
                            applyWeightRules(next);
                          }}
                        />
                      </div>
                      <div className="col-span-4 space-y-0.5">
                        <span className="block text-[10px] text-[var(--text-secondary)]">
                          Pontos por acerto
                        </span>
                        <Input
                          type="number"
                          step="0.5"
                          min={0.1}
                          value={rule.weight}
                          aria-label={`Faixa ${idx + 1} peso`}
                          onChange={(e) => {
                            const next = [...(draft.exam.scoring?.weight_rules ?? [])];
                            next[idx] = {
                              ...rule,
                              weight: Math.max(0.1, Number.parseFloat(e.target.value) || 1),
                            };
                            applyWeightRules(next);
                          }}
                        />
                      </div>
                      <div className="col-span-2 flex justify-end pt-3">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          aria-label={`Remover faixa ${idx + 1}`}
                          onClick={() => {
                            const next = (draft.exam.scoring?.weight_rules ?? []).filter(
                              (_, i) => i !== idx,
                            );
                            applyWeightRules(next.length > 0 ? next : undefined);
                            if (next.length === 0) setUseWeightRules(false);
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          {/* Resumo numerico */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] p-2.5 text-center">
              <p className="text-[11px] text-[var(--text-secondary)]">Extraídas</p>
              <p className="text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                {summary.extractedQuestions}
              </p>
            </div>
            <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] p-2.5 text-center">
              <p className="text-[11px] text-[var(--text-secondary)]">Respondidas</p>
              <p className="text-lg font-semibold text-[var(--status-correct-fg)] tabular-nums">
                {summary.answeredCount}
              </p>
            </div>
            <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] p-2.5 text-center">
              <p className="text-[11px] text-[var(--text-secondary)]">Em branco</p>
              <p className="text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                {summary.blankCount}
              </p>
            </div>
            <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] p-2.5 text-center">
              <p className="text-[11px] text-[var(--text-secondary)]">Anuladas</p>
              <p className="text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                {summary.voidCount}
              </p>
            </div>
            <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] p-2.5 text-center">
              <p className="text-[11px] text-[var(--text-secondary)]">Pendências</p>
              <p className="text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                {summary.pendingTotalCount}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Abas filtradas por pendencia */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Categorias de revisão">
        {[
          {
            id: 'answers' as const,
            label: 'Respostas',
            count: pendingAnswerItems.length,
            icon: Grid,
          },
          {
            id: 'official' as const,
            label: 'Gabarito Oficial',
            count: pendingOfficialItems.length,
            icon: CheckCircle2,
          },
          {
            id: 'text' as const,
            label: 'Texto e Formatação',
            count: statementIssueItems.length,
            icon: FileWarning,
          },
          {
            id: 'classifications' as const,
            label: 'Classificações',
            count: pendingClassificationItems.length,
            icon: Tags,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] border px-3.5 py-2 text-xs font-medium transition-all ${
                active
                  ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white shadow-sm'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {tab.label}
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                  active ? 'bg-white/20 text-white' : 'bg-[var(--bg-surface-subtle)] text-[var(--text-primary)]'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* ABA 1: RESPOSTAS */}
      {activeTab === 'answers' ? (
        <Card>
          <CardContent className="space-y-4 pt-6">
            <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] pb-3">
              {[
                { id: 'pending' as const, label: `Pendências (${pendingAnswerItems.length})`, icon: AlertTriangle },
                { id: 'grid' as const, label: `Grade completa (1–${draft.questions.length})`, icon: Keyboard },
                { id: 'text' as const, label: 'Entrada por texto', icon: Type },
              ].map((m) => {
                const Icon = m.icon;
                const active = answerSubMode === m.id;
                return (
                  <Button
                    key={m.id}
                    type="button"
                    size="sm"
                    variant={active ? 'primary' : 'secondary'}
                    onClick={() => setAnswerSubMode(m.id)}
                  >
                    <Icon className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    {m.label}
                  </Button>
                );
              })}
            </div>

            {answerSubMode === 'pending' ? (
              pendingAnswerItems.length === 0 ? (
                <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)] p-6 text-center text-sm text-[var(--text-secondary)]">
                  Nenhuma pendência de leitura OMR. Você pode revisar na grade completa ou confirmar
                  a importação.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {pendingAnswerItems.map((q) => {
                    const crop = cropByQuestion.get(q.n);
                    return (
                      <div
                        key={q.n}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3"
                      >
                        <div className="flex items-center gap-3">
                          <span className="text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                            #{String(q.n).padStart(3, '0')}
                          </span>
                          {crop?.imageDataUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={crop.imageDataUrl}
                              alt={`Recorte da folha de respostas da questão ${q.n}`}
                              className="h-10 w-auto rounded border border-[var(--border-subtle)] object-contain"
                            />
                          ) : null}
                          <div className="text-xs text-[var(--text-secondary)]">
                            {crop ? (
                              <Badge variant="pending">
                                {crop.reason === 'DOUBLE_MARK'
                                  ? 'Dupla marcação'
                                  : crop.reason === 'DIVERGENT'
                                    ? 'Divergência bolha/grifo'
                                    : 'Ilegível'}
                              </Badge>
                            ) : (
                              <Badge variant="pending">Sem leitura</Badge>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant={q.u.status === 'ANSWERED' && q.u.value === 'TRUE' ? 'primary' : 'secondary'}
                            onClick={() => updateQuestionAnswer(q.n, 'ANSWERED', 'TRUE')}
                          >
                            <CheckCircle2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />C
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant={q.u.status === 'ANSWERED' && q.u.value === 'FALSE' ? 'primary' : 'secondary'}
                            onClick={() => updateQuestionAnswer(q.n, 'ANSWERED', 'FALSE')}
                          >
                            <XCircle className="mr-1 h-3.5 w-3.5" aria-hidden="true" />E
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant={q.u.status === 'BLANK' ? 'primary' : 'secondary'}
                            onClick={() => updateQuestionAnswer(q.n, 'BLANK', null)}
                          >
                            <CircleDashed className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                            Branco
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ) : null}

            {answerSubMode === 'grid' ? (
              <QuickAnswerGrid
                questions={quickGridQuestions}
                onChangeAnswer={updateQuestionAnswer}
                onMarkRemainingBlank={handleMarkRemainingBlank}
                canUndo={canUndoAnswer}
                onUndo={handleUndoAnswer}
                autoFocusOnMount={initialAnswerSubMode === 'grid'}
                autoSaveLabel={
                  isBackgroundClassifying
                    ? 'Aguardando IA para salvar'
                    : autoSaveState === 'saving'
                      ? 'Salvando...'
                      : autoSaveState === 'saved'
                        ? 'Salvo automaticamente'
                        : autoSaveState === 'error'
                          ? 'Clique em Salvar'
                          : null
                }
              />
            ) : null}

            {answerSubMode === 'text' ? (
              <div className="space-y-3">
                <textarea
                  rows={6}
                  value={rawTextInput}
                  onChange={(e) => setRawTextInput(e.target.value)}
                  placeholder={
                    draftQuestionType === 'SINGLE_CHOICE'
                      ? 'Cole sequência corrida (ex.: ABECD-A...) ou numerado (ex.: 1A 2D 3- 4E)...'
                      : 'Cole sequência corrida (ex.: CEECC-EC...) ou numerado (ex.: 1C 2E 3- ou 1: C)...'
                  }
                  className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 font-mono text-xs text-[var(--text-primary)]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                  <span>
                    Reconhecidas:{' '}
                    <strong className="text-[var(--text-primary)] tabular-nums">
                      {textPreview.items.filter((i) => i.status === 'ANSWERED').length}
                    </strong>{' '}
                    · Em branco:{' '}
                    <strong className="text-[var(--text-primary)] tabular-nums">
                      {textPreview.items.filter((i) => i.status === 'BLANK').length}
                    </strong>
                    {textPreview.errors.length > 0 ? (
                      <span className="ml-2 text-[var(--status-incorrect-fg)]">
                        {textPreview.errors[0]}
                      </span>
                    ) : null}
                  </span>
                  <Button type="button" size="sm" disabled={isSaving} onClick={applyTextAnswers}>
                    Aplicar respostas do texto
                  </Button>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {/* ABA 2: GABARITO OFICIAL */}
      {activeTab === 'official' ? (
        <Card>
          <CardContent className="space-y-4 pt-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-[var(--text-primary)]">
                  Tipo do gabarito:
                </span>
                <Badge variant={keyVersionType === 'FINAL' ? 'correct' : 'pending'}>
                  {keyVersionType === 'FINAL' ? 'FINAL (Definitivo)' : 'PROVISIONAL (Preliminar)'}
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {bookletNames.length > 1 ? (
                  <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                    <span className="font-medium text-[var(--text-primary)]">
                      Caderno do gabarito:
                    </span>
                    <select
                      value={selectedBooklet}
                      onChange={(e) => {
                        const nextCode = e.target.value;
                        const items = detectedBooklets?.[nextCode] ?? [];
                        setSelectedBooklet(nextCode);
                        if (items.length > 0) {
                          setDraft((prev) =>
                            applyBookletKeyToDraft(prev, items, nextCode, keyVersionType),
                          );
                          setIsDirty(true);
                          setStatusMessage(
                            `Gabarito atualizado para "${nextCode}" (${items.length} itens). Prévia da nota recalculada.`,
                          );
                        }
                      }}
                      aria-label="Caderno do gabarito"
                      className="h-8 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)]"
                    >
                      {bookletNames.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <select
                  value={keyVersionType}
                  onChange={(e) => {
                    setKeyVersionType(e.target.value as 'FINAL' | 'PROVISIONAL');
                    setIsDirty(true);
                  }}
                  aria-label="Tipo do gabarito oficial"
                  className="h-8 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)]"
                >
                  <option value="FINAL">FINAL (Definitivo)</option>
                  <option value="PROVISIONAL">PROVISIONAL (Preliminar)</option>
                </select>
              </div>
            </div>

            {/* Alternancia Pendencias / Todos / Entrada por texto + Reler com IA */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={officialViewMode === 'pending' ? 'primary' : 'secondary'}
                  onClick={() => setOfficialViewMode('pending')}
                >
                  Pendências ({pendingOfficialItems.length})
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={officialViewMode === 'all' ? 'primary' : 'secondary'}
                  onClick={() => setOfficialViewMode('all')}
                >
                  Todos ({draft.questions.length})
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={officialViewMode === 'text' ? 'primary' : 'secondary'}
                  onClick={() => setOfficialViewMode('text')}
                >
                  <Type className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  Entrada por texto
                </Button>
              </div>

              {initialJob.storageKeysJson?.answerKeyPdfKey ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  loading={isReextractingKey}
                  loadingText="Lendo gabarito com IA..."
                  disabled={isSaving || isCommitting}
                  onClick={() => void handleReextractOfficialKey()}
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Reler gabarito com IA
                </Button>
              ) : null}
            </div>

            {officialViewMode === 'text' ? (
              <div className="space-y-3">
                <textarea
                  rows={6}
                  value={officialKeyTextInput}
                  onChange={(e) => setOfficialKeyTextInput(e.target.value)}
                  placeholder={
                    draftQuestionType === 'SINGLE_CHOICE'
                      ? 'Cole o gabarito oficial: sequência corrida (ex.: ABECD*...) ou numerado (ex.: 1-B 2-D 37-Anul)...'
                      : 'Cole o gabarito oficial: sequência corrida (ex.: CEEXCC...) ou numerado (ex.: 1C 2E 49X 50-Anulada)...'
                  }
                  className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 font-mono text-xs text-[var(--text-primary)]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                  <span>
                    Válidos:{' '}
                    <strong className="text-[var(--text-primary)] tabular-nums">
                      {officialKeyTextPreview.items.filter((i) => i.status !== 'VOID').length}
                    </strong>{' '}
                    · Anuladas:{' '}
                    <strong className="text-[var(--text-primary)] tabular-nums">
                      {officialKeyTextPreview.items.filter((i) => i.status === 'VOID').length}
                    </strong>
                    {officialKeyTextPreview.errors.length > 0 ? (
                      <span className="ml-2 text-[var(--status-incorrect-fg)]">
                        {officialKeyTextPreview.errors[0]}
                      </span>
                    ) : null}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    disabled={isSaving || officialKeyTextPreview.items.length === 0}
                    onClick={applyOfficialKeyFromText}
                  >
                    Aplicar gabarito do texto
                  </Button>
                </div>
              </div>
            ) : (officialViewMode === 'pending' ? pendingOfficialItems : draft.questions)
                .length === 0 ? (
              <p className="text-sm text-[var(--text-secondary)]">
                Nenhuma questão anulada ou sem gabarito oficial.
              </p>
            ) : (
              <div className="space-y-2">
                {(officialViewMode === 'pending' ? pendingOfficialItems : draft.questions).map(
                  (q) => {
                    const rowInfo = breakdownByQ.get(q.n);
                    return (
                      <OfficialKeyRow
                        key={q.n}
                        n={q.n}
                        questionType={q.t || ''}
                        alternativesCount={q.a?.length ?? 5}
                        alternativeKeys={q.a ? sortOptionKeys(q.a.map(([k]) => k)) : undefined}
                        officialStatus={q.g.status}
                        officialValue={q.g.value}
                        keyVersionType={keyVersionType}
                        userAnswerLabel={rowInfo?.respostaUsuario ?? '—'}
                        rowStatus={rowInfo?.status ?? 'Pendente'}
                        points={rowInfo?.pontos ?? 0}
                        weight={rowInfo?.peso ?? 1}
                        isFocused={focusedQuestionNumber === q.n}
                        onUpdateOfficialKey={updateOfficialKey}
                      />
                    );
                  },
                )}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* ABA 3: TEXTO E FORMATACAO + EDITOR INLINE DE ALTERNATIVAS */}
      {activeTab === 'text' ? (
        <Card>
          <CardContent className="space-y-3 pt-6">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={textViewMode === 'pending' ? 'primary' : 'secondary'}
                onClick={() => setTextViewMode('pending')}
              >
                Pendências ({statementIssueItems.length})
              </Button>
              <Button
                type="button"
                size="sm"
                variant={textViewMode === 'all' ? 'primary' : 'secondary'}
                onClick={() => setTextViewMode('all')}
              >
                Todas ({draft.questions.length})
              </Button>
            </div>

            {(() => {
              const blockingQs = new Set(
                blockingErrors
                  .filter((e) => e.targetTab === 'text' && e.questionNumber !== null)
                  .map((e) => e.questionNumber!),
              );
              const itemsToShow =
                textViewMode === 'all'
                  ? draft.questions.map((q) => ({
                      q,
                      issues: findSuspiciousStatementIssues(q.s),
                    }))
                  : draft.questions
                      .map((q) => ({ q, issues: findSuspiciousStatementIssues(q.s) }))
                      .filter(
                        (item) =>
                          item.issues.length > 0 ||
                          blockingQs.has(item.q.n) ||
                          focusedQuestionNumber === item.q.n,
                      );

              if (itemsToShow.length === 0) {
                return (
                  <p className="text-sm text-[var(--text-secondary)]">
                    Nenhum problema de formatação detectado nos enunciados extraídos. Use &quot;Todas&quot; para editar qualquer questão ou suas alternativas.
                  </p>
                );
              }

              return itemsToShow.map(({ q, issues }) => {
                const isMc =
                  (q.t || '').toUpperCase() === 'SINGLE_CHOICE' ||
                  (q.t || '').toUpperCase() === 'MULTIPLE_CHOICE';
                const qBlocking = blockingErrors.filter((e) => e.questionNumber === q.n);
                const isFocused = focusedQuestionNumber === q.n;
                const alts = q.a ?? [];

                return (
                  <div
                    id={`review-q-text-${q.n}`}
                    key={q.n}
                    className={`space-y-2.5 rounded-[var(--radius-md)] border p-3.5 ${
                      isFocused || qBlocking.length > 0
                        ? 'border-[var(--status-incorrect-border)] bg-[var(--status-incorrect-bg)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold tabular-nums">
                        Questão #{String(q.n).padStart(3, '0')}
                      </span>
                      {qBlocking.length > 0 ? (
                        <span className="text-xs font-medium text-[var(--status-incorrect-fg)]">
                          {qBlocking.map((b) => b.message).join(' ')}
                        </span>
                      ) : issues.length > 0 ? (
                        <span className="text-xs text-[var(--status-incorrect-fg)]">
                          {issues.join(' ')}
                        </span>
                      ) : null}
                    </div>
                    <textarea
                      rows={3}
                      aria-label={`Enunciado da questão ${q.n}`}
                      value={q.s === PENDING_EXAM_STATEMENT ? '' : q.s}
                      onChange={(e) => updateQuestionStatement(q.n, e.target.value)}
                      className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2.5 text-xs text-[var(--text-primary)]"
                    />

                    {isMc ? (
                      <div className="space-y-2 pt-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[var(--text-primary)]">
                            Alternativas ({alts.length})
                          </span>
                          {alts.length < 5 ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              onClick={() => addQuestionOption(q.n)}
                            >
                              <Plus className="mr-1 h-3 w-3" aria-hidden="true" />
                              Adicionar alternativa
                            </Button>
                          ) : null}
                        </div>
                        {alts.map(([optKey, optText], optIdx) => (
                          <div key={`${q.n}-alt-${optKey}-${optIdx}`} className="flex items-center gap-2">
                            <span className="w-6 shrink-0 text-center text-xs font-bold text-[var(--text-primary)]">
                              {optKey}
                            </span>
                            <Input
                              aria-label={`Questão ${q.n} alternativa ${optKey}`}
                              value={optText ?? ''}
                              placeholder={`Texto da alternativa ${optKey}`}
                              onChange={(e) =>
                                updateQuestionOptionText(q.n, optIdx, e.target.value)
                              }
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              aria-label={`Remover alternativa ${optKey} da questão ${q.n}`}
                              onClick={() => removeQuestionOption(q.n, optIdx)}
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              });
            })()}
          </CardContent>
        </Card>
      ) : null}

      {/* ABA 4: CLASSIFICACOES */}
      {activeTab === 'classifications' ? (
        <Card>
          <CardContent className="space-y-3 pt-6">
            {pendingClassificationItems.length === 0 ? (
              <p className="text-sm text-[var(--text-secondary)]">
                Todas as questões estão classificadas com confiança adequada.
              </p>
            ) : (
              pendingClassificationItems.slice(0, 60).map(({ q, suggestion }) => {
                const currentCid = q.c[0] ?? '';
                const currentCanonId = currentCid.startsWith('CANON_')
                  ? currentCid.replace(/^CANON_/, '')
                  : '';
                return (
                  <div
                    key={q.n}
                    className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold tabular-nums">
                          #{String(q.n).padStart(3, '0')}
                        </span>
                        {suggestion ? (
                          <Badge variant="pending">
                            Sugestão: {suggestion.suggestedSubject} &gt;{' '}
                            {(Array.isArray(suggestion.suggestedPathJson)
                              ? suggestion.suggestedPathJson
                              : []
                            ).join(' > ')}
                          </Badge>
                        ) : currentCid && taxMap.get(currentCid)?.confidence === 'LOW' ? (
                          <Badge variant="pending">Baixa confiança</Badge>
                        ) : (
                          <Badge variant="neutral">Sem classificação</Badge>
                        )}
                      </div>
                      <p className="mt-1 truncate text-xs text-[var(--text-secondary)]">{q.s}</p>
                    </div>
                    <select
                      aria-label={`Classificação da questão ${q.n}`}
                      value={currentCanonId}
                      onChange={(e) => assignCanonicalNode(q.n, e.target.value)}
                      className="h-9 max-w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] sm:w-72"
                    >
                      <option value="">Deixar sem classificação</option>
                      {canonicalCatalog.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.fullPath ||
                            `${c.subjectName} > ${(Array.isArray(c.topicPath) ? c.topicPath : []).join(' > ')}`}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })
            )}
            {pendingClassificationItems.length > 60 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                Mostrando 60 de {pendingClassificationItems.length} pendências. Você também pode
                confirmar a prova agora e classificar o restante depois.
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {/* Rodape fixo/limpo de acoes */}
      <div className="sticky bottom-3 z-30 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 p-3.5 shadow-lg backdrop-blur-md">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={isSaving}
            loadingText="Salvando..."
            disabled={!isDirty || isCommitting || isBackgroundClassifying}
            onClick={saveDraftToServer}
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            {isDirty ? 'Salvar alterações' : 'Salvo'}
          </Button>
          <a
            href={`/api/processing-jobs/${initialJob.id}/export`}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Exportar JSON
          </a>
        </div>

        <Button
          type="button"
          loading={isCommitting || isBackgroundClassifying}
          loadingText={
            isBackgroundClassifying ? 'Finalizando classificação...' : 'Abrindo resultado...'
          }
          disabled={isSaving}
          onClick={handleCommit}
        >
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          Ver meu resultado
        </Button>
      </div>
    </div>
  );
}
