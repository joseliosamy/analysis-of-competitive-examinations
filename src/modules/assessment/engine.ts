import {
  computePercentageOrNull,
  formatScaled12,
  maxBigInt,
  parseToScaled4,
  SCALE_4,
  scale4ToScale12,
  scaled12ToNumber,
} from './decimal';

/**
 * Motor de Avaliacao puro e deterministico (sem dependencias de React, Next.js ou banco de dados).
 * Implementa rigorosamente BR-001 a BR-010 e ADR-007.
 */
export const ASSESSMENT_ENGINE_VERSION = '1.0.0' as const;

export type QuestionType = 'MULTIPLE_CHOICE' | 'TRUE_FALSE';
export type UserAnswerState = 'ANSWERED' | 'BLANK' | 'MISSING';
export type VoidPolicy = 'EXCLUDE_FROM_TOTAL' | 'AWARD_ALL' | 'CUSTOM_POINTS';
export type QuestionOutcome = 'CORRECT' | 'INCORRECT' | 'BLANK' | 'VOID' | 'PENDING';

export interface WeightRuleRange {
  from: number;
  to: number;
  weight: number;
  label?: string;
}

export interface ScoringRuleConfig {
  pointsPerCorrect: string | number;
  pointsPerWrong: string | number;
  pointsPerBlank: string | number;
  voidPolicy: VoidPolicy;
  allowNegativeScore: boolean;
  weightRules?: WeightRuleRange[];
}

export function resolveQuestionWeight(
  questionNumber: number,
  explicitWeight?: string | number | null,
  weightRules?: WeightRuleRange[] | null,
): string | number {
  if (weightRules && weightRules.length > 0) {
    const ruleMatch = weightRules.find(
      (r) => questionNumber >= r.from && questionNumber <= r.to && r.weight > 0,
    );
    if (ruleMatch && (explicitWeight === null || explicitWeight === undefined)) {
      return ruleMatch.weight;
    }
  }
  return explicitWeight ?? '1.0000';
}

export function applyWeightRulesToQuestions<T extends { questionNumber: number; weight?: string | number | null }>(
  questions: T[],
  weightRules?: WeightRuleRange[] | null,
): T[] {
  if (!weightRules || weightRules.length === 0) return questions;
  return questions.map((q) => {
    const ruleMatch = weightRules.find(
      (r) => q.questionNumber >= r.from && q.questionNumber <= r.to && r.weight > 0,
    );
    return ruleMatch ? { ...q, weight: ruleMatch.weight } : q;
  });
}

export interface QuestionEvaluationInput {
  id: string;
  questionNumber: number;
  questionType: QuestionType;
  validOptionKeys?: string[];
  answerState: UserAnswerState;
  selectedAnswer: string | null;
  officialAnswer: string | null;
  isVoid: boolean;
  voidCustomPoints?: string | number | null;
  weight?: string | number | null;
  subjectId?: string | null;
  topicNodeId?: string | null;
}

export interface EvaluatedQuestionResult {
  questionId: string;
  questionNumber: number;
  outcome: QuestionOutcome;
  entersValidDenominator: boolean;
  entersAnsweredDenominator: boolean;
  normalizedSelectedAnswer: string | null;
  normalizedOfficialAnswer: string | null;
  effectiveWeight: number;
  awardedPoints: number;
  awardedPointsExact: string;
  maxPoints: number;
  maxPointsExact: string;
  pendingReason: string | null;
  /** Escala interna exata 10^12 preservada para soma sem arredondamento intermediario */
  _awardedScaled12: bigint;
  _grossContributionScaled12: bigint;
  _maxScaled12: bigint;
}

export interface AssessmentSummary {
  totalQuestions: number;
  validQuestions: number;
  answeredQuestions: number;
  correctCount: number;
  incorrectCount: number;
  blankCount: number;
  voidCount: number;
  pendingCount: number;
  grossScore: number;
  grossScoreExact: string;
  rawNetScore: number;
  netScore: number;
  netScoreExact: string;
  maxPossibleScore: number;
  maxPossibleScoreExact: string;
  overallAccuracyPct: number | null;
  answeredPrecisionPct: number | null;
  responseRatePct: number | null;
}

export interface ExamEvaluationOutput {
  engineVersion: typeof ASSESSMENT_ENGINE_VERSION;
  summary: AssessmentSummary;
  questions: Omit<
    EvaluatedQuestionResult,
    '_awardedScaled12' | '_grossContributionScaled12' | '_maxScaled12'
  >[];
}

const VALID_VOID_POLICIES = new Set<VoidPolicy>([
  'EXCLUDE_FROM_TOTAL',
  'AWARD_ALL',
  'CUSTOM_POINTS',
]);

export function normalizeQuestionAnswer(
  raw: string | null | undefined,
  questionType: QuestionType,
): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim().toUpperCase();
  if (!trimmed) return null;

  if (questionType === 'TRUE_FALSE') {
    if (trimmed === 'TRUE' || trimmed === 'CERTO' || trimmed === 'C') return 'TRUE';
    if (trimmed === 'FALSE' || trimmed === 'ERRADO' || trimmed === 'E') return 'FALSE';
    return trimmed;
  }

  return trimmed;
}

export function validateScoringConfiguration(rule: ScoringRuleConfig): void {
  if (!VALID_VOID_POLICIES.has(rule.voidPolicy)) {
    throw new Error(`Política de questões anuladas inválida: "${String(rule.voidPolicy)}".`);
  }

  const pc = parseToScaled4(rule.pointsPerCorrect);
  if (pc < 0n) {
    throw new Error('A pontuação por questão correta não pode ser negativa.');
  }

  // Garante que pointsPerWrong e pointsPerBlank tambem sejam decimais validos
  parseToScaled4(rule.pointsPerWrong);
  parseToScaled4(rule.pointsPerBlank);
}

export function evaluateSingleQuestion(
  question: QuestionEvaluationInput,
  rule: ScoringRuleConfig,
  subjectWeight: string | number = '1.0000',
): EvaluatedQuestionResult {
  validateScoringConfiguration(rule);

  const pc4 = parseToScaled4(rule.pointsPerCorrect, SCALE_4);
  const pw4 = parseToScaled4(rule.pointsPerWrong, 0n);
  const pb4 = parseToScaled4(rule.pointsPerBlank, 0n);
  const qWeight4 = parseToScaled4(
    resolveQuestionWeight(question.questionNumber, question.weight, rule.weightRules),
    SCALE_4,
  );
  const sWeight4 = parseToScaled4(subjectWeight, SCALE_4);

  if (qWeight4 <= 0n || sWeight4 <= 0n) {
    throw new Error(
      `Peso inválido na questão #${question.questionNumber}: deve ser maior que zero.`,
    );
  }

  // w_efetivo em escala 10^8 = qWeight4 * sWeight4
  const effectiveWeight8 = qWeight4 * sWeight4;
  const effectiveWeightNumber = Number(effectiveWeight8) / 100_000_000;

  const allowedKeys =
    question.questionType === 'TRUE_FALSE'
      ? new Set(['TRUE', 'FALSE'])
      : question.validOptionKeys && question.validOptionKeys.length > 0
        ? new Set(question.validOptionKeys.map((k) => k.trim().toUpperCase()))
        : null;

  const normalizedOfficial = normalizeQuestionAnswer(
    question.officialAnswer,
    question.questionType,
  );
  const normalizedSelected = normalizeQuestionAnswer(
    question.selectedAnswer,
    question.questionType,
  );

  // 1. Precedencia 1 (BR-004): Questao oficialmente anulada
  if (question.isVoid) {
    let awarded12 = 0n;
    let max12 = 0n;

    if (rule.voidPolicy === 'AWARD_ALL') {
      awarded12 = pc4 * effectiveWeight8;
      max12 = awarded12;
    } else if (rule.voidPolicy === 'CUSTOM_POINTS') {
      const custom4 = parseToScaled4(question.voidCustomPoints ?? '0.0000', 0n);
      awarded12 = scale4ToScale12(custom4);
      max12 = maxBigInt(0n, awarded12);
    }

    return {
      questionId: question.id,
      questionNumber: question.questionNumber,
      outcome: 'VOID',
      entersValidDenominator: false,
      entersAnsweredDenominator: false,
      normalizedSelectedAnswer: normalizedSelected,
      normalizedOfficialAnswer: normalizedOfficial,
      effectiveWeight: effectiveWeightNumber,
      awardedPoints: scaled12ToNumber(awarded12, 2),
      awardedPointsExact: formatScaled12(awarded12, 4),
      maxPoints: scaled12ToNumber(max12, 2),
      maxPointsExact: formatScaled12(max12, 4),
      pendingReason: null,
      _awardedScaled12: awarded12,
      _grossContributionScaled12: maxBigInt(0n, awarded12),
      _maxScaled12: max12,
    };
  }

  // 2. Precedencia 2 (BR-002 / BR-004): Dados insuficientes ou invalidos -> PENDING (nunca BLANK!)
  const officialInvalid =
    !normalizedOfficial || (allowedKeys !== null && !allowedKeys.has(normalizedOfficial));
  if (officialInvalid) {
    return {
      questionId: question.id,
      questionNumber: question.questionNumber,
      outcome: 'PENDING',
      entersValidDenominator: false,
      entersAnsweredDenominator: false,
      normalizedSelectedAnswer: normalizedSelected,
      normalizedOfficialAnswer: normalizedOfficial,
      effectiveWeight: effectiveWeightNumber,
      awardedPoints: 0,
      awardedPointsExact: '0.0000',
      maxPoints: 0,
      maxPointsExact: '0.0000',
      pendingReason: !normalizedOfficial
        ? 'Gabarito oficial ausente.'
        : 'Gabarito oficial incompatível com as alternativas.',
      _awardedScaled12: 0n,
      _grossContributionScaled12: 0n,
      _maxScaled12: 0n,
    };
  }

  if (question.answerState === 'MISSING') {
    return {
      questionId: question.id,
      questionNumber: question.questionNumber,
      outcome: 'PENDING',
      entersValidDenominator: false,
      entersAnsweredDenominator: false,
      normalizedSelectedAnswer: null,
      normalizedOfficialAnswer: normalizedOfficial,
      effectiveWeight: effectiveWeightNumber,
      awardedPoints: 0,
      awardedPointsExact: '0.0000',
      maxPoints: 0,
      maxPointsExact: '0.0000',
      pendingReason: 'Resposta do usuário ainda não informada.',
      _awardedScaled12: 0n,
      _grossContributionScaled12: 0n,
      _maxScaled12: 0n,
    };
  }

  if (
    question.answerState === 'ANSWERED' &&
    (!normalizedSelected || (allowedKeys !== null && !allowedKeys.has(normalizedSelected)))
  ) {
    return {
      questionId: question.id,
      questionNumber: question.questionNumber,
      outcome: 'PENDING',
      entersValidDenominator: false,
      entersAnsweredDenominator: false,
      normalizedSelectedAnswer: normalizedSelected,
      normalizedOfficialAnswer: normalizedOfficial,
      effectiveWeight: effectiveWeightNumber,
      awardedPoints: 0,
      awardedPointsExact: '0.0000',
      maxPoints: 0,
      maxPointsExact: '0.0000',
      pendingReason: 'Resposta selecionada ausente ou fora das alternativas válidas.',
      _awardedScaled12: 0n,
      _grossContributionScaled12: 0n,
      _maxScaled12: 0n,
    };
  }

  const questionMax12 = pc4 * effectiveWeight8;

  // 3. Precedencia 3 (BR-001 / BR-004): Explicitamente em branco -> BLANK (entra em N_v!)
  if (question.answerState === 'BLANK') {
    const awarded12 = pb4 * effectiveWeight8;
    return {
      questionId: question.id,
      questionNumber: question.questionNumber,
      outcome: 'BLANK',
      entersValidDenominator: true,
      entersAnsweredDenominator: false,
      normalizedSelectedAnswer: null,
      normalizedOfficialAnswer: normalizedOfficial,
      effectiveWeight: effectiveWeightNumber,
      awardedPoints: scaled12ToNumber(awarded12, 2),
      awardedPointsExact: formatScaled12(awarded12, 4),
      maxPoints: scaled12ToNumber(questionMax12, 2),
      maxPointsExact: formatScaled12(questionMax12, 4),
      pendingReason: null,
      _awardedScaled12: awarded12,
      _grossContributionScaled12: maxBigInt(0n, awarded12),
      _maxScaled12: questionMax12,
    };
  }

  // 4 & 5. Precedencia 4 e 5 (BR-004): Comparacao entre resposta normalizada e gabarito oficial
  const isCorrect = normalizedSelected === normalizedOfficial;
  const awarded12 = (isCorrect ? pc4 : pw4) * effectiveWeight8;

  return {
    questionId: question.id,
    questionNumber: question.questionNumber,
    outcome: isCorrect ? 'CORRECT' : 'INCORRECT',
    entersValidDenominator: true,
    entersAnsweredDenominator: true,
    normalizedSelectedAnswer: normalizedSelected,
    normalizedOfficialAnswer: normalizedOfficial,
    effectiveWeight: effectiveWeightNumber,
    awardedPoints: scaled12ToNumber(awarded12, 2),
    awardedPointsExact: formatScaled12(awarded12, 4),
    maxPoints: scaled12ToNumber(questionMax12, 2),
    maxPointsExact: formatScaled12(questionMax12, 4),
    pendingReason: null,
    _awardedScaled12: awarded12,
    _grossContributionScaled12: isCorrect ? maxBigInt(0n, awarded12) : 0n,
    _maxScaled12: questionMax12,
  };
}

export function summarizeEvaluatedQuestions(
  evaluated: EvaluatedQuestionResult[],
  allowNegativeScore: boolean,
): AssessmentSummary {
  let correctCount = 0;
  let incorrectCount = 0;
  let blankCount = 0;
  let voidCount = 0;
  let pendingCount = 0;

  let gross12 = 0n;
  let rawNet12 = 0n;
  let max12 = 0n;

  for (const item of evaluated) {
    if (item.outcome === 'CORRECT') correctCount += 1;
    else if (item.outcome === 'INCORRECT') incorrectCount += 1;
    else if (item.outcome === 'BLANK') blankCount += 1;
    else if (item.outcome === 'VOID') voidCount += 1;
    else pendingCount += 1;

    gross12 += item._grossContributionScaled12;
    rawNet12 += item._awardedScaled12;
    max12 += item._maxScaled12;
  }

  const totalQuestions = evaluated.length;
  const validQuestions = correctCount + incorrectCount + blankCount;
  const answeredQuestions = correctCount + incorrectCount;
  const net12 = allowNegativeScore ? rawNet12 : maxBigInt(0n, rawNet12);

  return {
    totalQuestions,
    validQuestions,
    answeredQuestions,
    correctCount,
    incorrectCount,
    blankCount,
    voidCount,
    pendingCount,
    grossScore: scaled12ToNumber(gross12, 2),
    grossScoreExact: formatScaled12(gross12, 4),
    rawNetScore: scaled12ToNumber(rawNet12, 2),
    netScore: scaled12ToNumber(net12, 2),
    netScoreExact: formatScaled12(net12, 4),
    maxPossibleScore: scaled12ToNumber(max12, 2),
    maxPossibleScoreExact: formatScaled12(max12, 4),
    overallAccuracyPct: computePercentageOrNull(correctCount, validQuestions),
    answeredPrecisionPct: computePercentageOrNull(correctCount, answeredQuestions),
    responseRatePct: computePercentageOrNull(answeredQuestions, validQuestions),
  };
}

export function stripInternalScaledFields(
  item: EvaluatedQuestionResult,
): ExamEvaluationOutput['questions'][number] {
  return {
    questionId: item.questionId,
    questionNumber: item.questionNumber,
    outcome: item.outcome,
    entersValidDenominator: item.entersValidDenominator,
    entersAnsweredDenominator: item.entersAnsweredDenominator,
    normalizedSelectedAnswer: item.normalizedSelectedAnswer,
    normalizedOfficialAnswer: item.normalizedOfficialAnswer,
    effectiveWeight: item.effectiveWeight,
    awardedPoints: item.awardedPoints,
    awardedPointsExact: item.awardedPointsExact,
    maxPoints: item.maxPoints,
    maxPointsExact: item.maxPointsExact,
    pendingReason: item.pendingReason,
  };
}

export function evaluateExamQuestions(
  questions: QuestionEvaluationInput[],
  rule: ScoringRuleConfig,
  subjectWeightsBySubjectId: ReadonlyMap<string, string | number> = new Map(),
): {
  engineVersion: typeof ASSESSMENT_ENGINE_VERSION;
  summary: AssessmentSummary;
  evaluatedWithInternals: EvaluatedQuestionResult[];
  questions: ExamEvaluationOutput['questions'];
} {
  validateScoringConfiguration(rule);

  const sorted = [...questions].sort((a, b) => a.questionNumber - b.questionNumber);
  const evaluatedWithInternals = sorted.map((q) => {
    const subjectWeight = q.subjectId
      ? (subjectWeightsBySubjectId.get(q.subjectId) ?? '1.0000')
      : '1.0000';
    return evaluateSingleQuestion(q, rule, subjectWeight);
  });

  const summary = summarizeEvaluatedQuestions(evaluatedWithInternals, rule.allowNegativeScore);

  return {
    engineVersion: ASSESSMENT_ENGINE_VERSION,
    summary,
    evaluatedWithInternals,
    questions: evaluatedWithInternals.map(stripInternalScaledFields),
  };
}
