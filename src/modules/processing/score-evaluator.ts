import {
  ASSESSMENT_ENGINE_VERSION,
  evaluateExamQuestions,
  type QuestionEvaluationInput,
  type ScoringRuleConfig,
  type VoidPolicy,
} from '@/modules/assessment/engine';
import type { CompactV2ImportPayload } from '@/modules/imports/compact-v2-adapter';
import type { CorrectionDoubtItem } from './doubt-detector';

export interface DraftEngineScorePreview {
  isPartial: boolean;
  pendingReviewCount: number;
  netScore: number;
  maxPossibleScore: number;
  correctCount: number;
  incorrectCount: number;
  blankCount: number;
  voidCount: number;
  pendingCount: number;
  overallAccuracyPct: number | null;
  answeredPrecisionPct: number | null;
  engineVersion: typeof ASSESSMENT_ENGINE_VERSION;
}

function mapVoidPolicy(raw: string | null | undefined): VoidPolicy {
  const upper = (raw ?? '').trim().toUpperCase();
  if (upper === 'EXCLUDE_FROM_TOTAL') return 'EXCLUDE_FROM_TOTAL';
  if (upper === 'CUSTOM_POINTS') return 'CUSTOM_POINTS';
  return 'AWARD_ALL';
}

/**
 * Avalia o rascunho no servidor usando o Motor de Avaliacao canonico (`engine.ts`).
 * Garante distincao explicita entre Resultado Parcial (quando ha pendencias de leitura ou
 * duvidas que afetam a nota) e Nota Final.
 */
export function evaluateDraftWithAssessmentEngine(
  draft: CompactV2ImportPayload,
  doubts: CorrectionDoubtItem[] = [],
): DraftEngineScorePreview {
  const scoring = draft.exam.scoring ?? {
    correct: 1,
    wrong: draft.exam.evaluation_mode?.toUpperCase() === 'SINGLE_CHOICE' ? 0 : -1,
    blank: 0,
    void_policy: 'AWARD_TO_ALL',
    allow_negative: draft.exam.evaluation_mode?.toUpperCase() !== 'SINGLE_CHOICE',
  };

  const rule: ScoringRuleConfig = {
    pointsPerCorrect: scoring.correct ?? 1,
    pointsPerWrong: scoring.wrong ?? 0,
    pointsPerBlank: scoring.blank ?? 0,
    voidPolicy: mapVoidPolicy(scoring.void_policy),
    allowNegativeScore: Boolean(scoring.allow_negative),
    weightRules: scoring.weight_rules,
  };

  const pendingDoubtQuestions = new Set(
    doubts
      .filter((d) => !d.resolved && d.requiresHumanReview && d.affectsScore && d.questionNumber !== null)
      .map((d) => d.questionNumber!),
  );
  const missingExamQuestions = new Set(
    doubts.filter((d) => !d.resolved && d.kind === 'MISSING_QUESTION_NUMBER').map((d) => d.questionNumber),
  );

  const inputs: QuestionEvaluationInput[] = draft.questions.map((q) => {
    const isTf = (q.t || 'TRUE_FALSE').trim().toUpperCase() === 'TRUE_FALSE';
    const gStatus = q.g.status.trim().toUpperCase();
    const uStatus = q.u.status.trim().toUpperCase();
    const hasUnresolvedDoubt = pendingDoubtQuestions.has(q.n);

    // Respostas duvidosas ficam pendentes (MISSING) e nunca sao convertidas em BLANK (Decisao 21)
    const answerState: QuestionEvaluationInput['answerState'] = hasUnresolvedDoubt
      ? 'MISSING'
      : uStatus === 'ANSWERED'
        ? 'ANSWERED'
        : uStatus === 'BLANK'
          ? 'BLANK'
          : 'MISSING';

    const validOptionKeys = isTf
      ? undefined
      : (q.a ?? [])
          .map(([k]) => (k ?? '').trim().toUpperCase())
          .filter(Boolean);

    return {
      id: `q-${q.n}`,
      questionNumber: q.n,
      questionType: isTf ? 'TRUE_FALSE' : 'MULTIPLE_CHOICE',
      ...(validOptionKeys && validOptionKeys.length > 0 ? { validOptionKeys } : {}),
      answerState,
      selectedAnswer:
        answerState === 'ANSWERED' && q.u.value !== null && q.u.value !== undefined
          ? String(q.u.value)
          : null,
      officialAnswer:
        !missingExamQuestions.has(q.n) && gStatus !== 'VOID' && gStatus !== 'UNKNOWN' && q.g.value !== null && q.g.value !== undefined
          ? String(q.g.value)
          : null,
      isVoid: gStatus === 'VOID' && !missingExamQuestions.has(q.n),
      weight: q.w ?? null,
    };
  });

  const evaluated = evaluateExamQuestions(inputs, rule);
  const unresolvedAffectingDoubts = doubts.filter(
    (d) => !d.resolved && d.requiresHumanReview && d.affectsScore,
  ).length;
  const pendingReviewCount = Math.max(
    unresolvedAffectingDoubts,
    evaluated.summary.pendingCount,
  );

  return {
    isPartial: pendingReviewCount > 0,
    pendingReviewCount,
    netScore: evaluated.summary.netScore,
    maxPossibleScore: evaluated.summary.maxPossibleScore,
    correctCount: evaluated.summary.correctCount,
    incorrectCount: evaluated.summary.incorrectCount,
    blankCount: evaluated.summary.blankCount,
    voidCount: evaluated.summary.voidCount,
    pendingCount: evaluated.summary.pendingCount,
    overallAccuracyPct: evaluated.summary.overallAccuracyPct,
    answeredPrecisionPct: evaluated.summary.answeredPrecisionPct,
    engineVersion: evaluated.engineVersion,
  };
}
