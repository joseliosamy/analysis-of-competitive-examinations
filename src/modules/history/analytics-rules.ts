import type { AssessmentSummary, VoidPolicy } from '@/modules/assessment/engine';
import type {
  SubjectPerformanceNode,
  TaxonomyPerformanceRollup,
  TopicPerformanceNode,
} from '@/modules/assessment/rollup';
import type { SubjectTreeDto, TopicNodeTreeDto } from '@/modules/taxonomy/normalize';
import type { HistoryPeriod, HistoryVisualState } from './schemas';

export const APPLICATION_TIMEZONE = 'America/Sao_Paulo' as const;

export const EVOLUTION_TREND_RULES = {
  MIN_VALID_EXAMS: 3,
  MIN_VALID_QUESTIONS_PER_EXAM: 1,
  STABLE_BAND_PP: 3.0,
} as const;

export const RECURRING_DIFFICULTY_RULES = {
  MIN_EXAMS_APPEARED: 2,
  MIN_VALID_QUESTIONS: 4,
  RECURRING_ACCURACY_THRESHOLD_PCT: 60.0,
  ATTENTION_ACCURACY_THRESHOLD_PCT: 75.0,
  MIN_EXAMS_BELOW_RECURRING_THRESHOLD: 2,
  SIGNIFICANT_TRAJECTORY_SHIFT_PP: 10.0,
  RECOVERY_TARGET_PCT: 70.0,
} as const;

export interface AccuracyVariation {
  /** Diferenca absoluta em pontos percentuais (ex.: de 60% para 70% = +10.00 p.p.) */
  deltaPp: number | null;
  /** Variacao percentual relativa (ex.: de 60% para 70% = +16.67%), null se base <= 0 */
  relativeChangePct: number | null;
}

/**
 * Calcula estritamente separadas a diferenca em pontos percentuais (p.p.)
 * e a variacao percentual relativa (%), arredondadas em 2 casas decimais.
 */
export function computeAccuracyVariations(
  previousPct: number | null,
  currentPct: number | null,
): AccuracyVariation {
  if (
    previousPct === null ||
    currentPct === null ||
    !Number.isFinite(previousPct) ||
    !Number.isFinite(currentPct)
  ) {
    return { deltaPp: null, relativeChangePct: null };
  }

  const deltaPp = Math.round((currentPct - previousPct) * 100) / 100;
  const relativeChangePct =
    previousPct > 0 ? Math.round(((currentPct - previousPct) / previousPct) * 10000) / 100 : null;

  return {
    deltaPp: Object.is(deltaPp, -0) ? 0 : deltaPp,
    relativeChangePct: Object.is(relativeChangePct, -0) ? 0 : relativeChangePct,
  };
}

/**
 * Determina a data civil atual (YYYY-MM-DD) no fuso horario configurado da aplicacao
 * e retorna o intervalo inclusivo [dateFrom, dateTo] para filtros de periodo.
 */
export function formatDateInAppTimezone(referenceDate: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: APPLICATION_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(referenceDate);
}

function shiftIsoDate(isoDate: string, deltaDays: number, deltaMonths = 0): string {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);

  const utc = new Date(Date.UTC(year, month - 1 + deltaMonths, day + deltaDays));
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function resolveHistoryPeriodWindow(
  period: HistoryPeriod,
  customFrom?: string,
  customTo?: string,
  referenceDate: Date = new Date(),
): { dateFrom: string | null; dateTo: string | null } {
  const todayIso = formatDateInAppTimezone(referenceDate);

  switch (period) {
    case 'ALL':
      return { dateFrom: null, dateTo: null };
    case 'LAST_7_DAYS':
      return { dateFrom: shiftIsoDate(todayIso, -7), dateTo: todayIso };
    case 'LAST_30_DAYS':
      return { dateFrom: shiftIsoDate(todayIso, -30), dateTo: todayIso };
    case 'LAST_90_DAYS':
      return { dateFrom: shiftIsoDate(todayIso, -90), dateTo: todayIso };
    case 'LAST_6_MONTHS':
      return { dateFrom: shiftIsoDate(todayIso, 0, -6), dateTo: todayIso };
    case 'LAST_12_MONTHS':
      return { dateFrom: shiftIsoDate(todayIso, 0, -12), dateTo: todayIso };
    case 'CUSTOM':
      return { dateFrom: customFrom ?? null, dateTo: customTo ?? null };
  }
}

/**
 * Mapeia o estado real da prova e do resumo do motor para os 4 estados visuais claros do historico (§5.4),
 * jamais exibindo avaliacoes incompletas ou em rascunho como concluidas.
 */
export function resolveHistoryVisualState(
  examStatus: string,
  summary: Pick<AssessmentSummary, 'totalQuestions' | 'validQuestions' | 'pendingCount'>,
): HistoryVisualState {
  if (summary.totalQuestions === 0 || summary.validQuestions === 0) {
    if (examStatus === 'DRAFT' && summary.totalQuestions > 0 && summary.pendingCount > 0) {
      return 'IN_PROGRESS';
    }
    if (examStatus === 'INCOMPLETE') {
      return 'INCOMPLETE';
    }
    return 'RESULT_UNAVAILABLE';
  }

  if (examStatus === 'INCOMPLETE') {
    return 'INCOMPLETE';
  }

  if (examStatus === 'DRAFT') {
    return 'IN_PROGRESS';
  }

  if (summary.pendingCount > 0) {
    return 'INCOMPLETE';
  }

  return 'COMPLETED';
}

export interface EvaluatedExamContext {
  examId: string;
  examName: string;
  contestName: string | null;
  board: string | null;
  institution: string | null;
  examYear: number | null;
  takenAt: string;
  createdAtIso: string;
  completedAt: string | null;
  originType: string;
  evaluationMode: string;
  examStatus: string;
  visualState: HistoryVisualState;
  archivedAt: string | null;
  scoringSignature: string;
  weightsSignature: string;
  ruleLabel: string;
  scoring: {
    pointsPerCorrect: number;
    pointsPerWrong: number;
    pointsPerBlank: number;
    voidPolicy: VoidPolicy;
    allowNegativeScore: boolean;
  };
  summary: AssessmentSummary;
  taxonomyRollup: TaxonomyPerformanceRollup;
}

export type EvolutionTrendCategory = 'IMPROVING' | 'DECLINING' | 'STABLE' | 'INSUFFICIENT_DATA';

export interface EvolutionPointDto {
  examId: string;
  examName: string;
  contestName: string | null;
  board: string | null;
  originType: string;
  takenAt: string;
  completedAt: string | null;
  examStatus: string;
  visualState: HistoryVisualState;
  totalQuestions: number;
  validQuestions: number;
  correctCount: number;
  incorrectCount: number;
  blankCount: number;
  voidCount: number;
  pendingCount: number;
  overallAccuracyPct: number | null;
  answeredPrecisionPct: number | null;
  responseRatePct: number | null;
  netScore: number;
  maxPossibleScore: number;
  ruleLabel: string;
  deltaAccuracyPpFromPrevious: number | null;
  relativeAccuracyChangePctFromPrevious: number | null;
}

export interface EvolutionSeriesDto {
  points: EvolutionPointDto[];
  validExamsCount: number;
  isRawScoreComparableAcrossSeries: boolean;
  trendCategory: EvolutionTrendCategory;
  firstToLastDeltaPp: number | null;
  interpretationMessage: string;
  statisticalCaveat: string;
}

export function buildEvolutionSeries(examsInput: EvaluatedExamContext[]): EvolutionSeriesDto {
  const ordered = [...examsInput].sort((a, b) => {
    const byDate = a.takenAt.localeCompare(b.takenAt);
    if (byDate !== 0) return byDate;
    return a.createdAtIso.localeCompare(b.createdAtIso);
  });

  const scoringSignatures = new Set<string>();
  const maxScores = new Set<number>();
  let previousValidAccuracy: number | null = null;
  const validAccuracies: number[] = [];

  const points: EvolutionPointDto[] = ordered.map((item) => {
    scoringSignatures.add(`${item.scoringSignature}|${item.weightsSignature}`);
    maxScores.add(item.summary.maxPossibleScore);

    const currentAcc = item.summary.overallAccuracyPct;
    const variation = computeAccuracyVariations(previousValidAccuracy, currentAcc);

    if (
      currentAcc !== null &&
      item.summary.validQuestions >= EVOLUTION_TREND_RULES.MIN_VALID_QUESTIONS_PER_EXAM
    ) {
      previousValidAccuracy = currentAcc;
      validAccuracies.push(currentAcc);
    }

    return {
      examId: item.examId,
      examName: item.examName,
      contestName: item.contestName,
      board: item.board,
      originType: item.originType,
      takenAt: item.takenAt,
      completedAt: item.completedAt,
      examStatus: item.examStatus,
      visualState: item.visualState,
      totalQuestions: item.summary.totalQuestions,
      validQuestions: item.summary.validQuestions,
      correctCount: item.summary.correctCount,
      incorrectCount: item.summary.incorrectCount,
      blankCount: item.summary.blankCount,
      voidCount: item.summary.voidCount,
      pendingCount: item.summary.pendingCount,
      overallAccuracyPct: currentAcc,
      answeredPrecisionPct: item.summary.answeredPrecisionPct,
      responseRatePct: item.summary.responseRatePct,
      netScore: item.summary.netScore,
      maxPossibleScore: item.summary.maxPossibleScore,
      ruleLabel: item.ruleLabel,
      deltaAccuracyPpFromPrevious: variation.deltaPp,
      relativeAccuracyChangePctFromPrevious: variation.relativeChangePct,
    };
  });

  const isRawScoreComparableAcrossSeries =
    ordered.length > 0 && scoringSignatures.size === 1 && maxScores.size === 1;

  const firstAcc = validAccuracies[0] ?? null;
  const lastAcc =
    validAccuracies.length > 0 ? (validAccuracies[validAccuracies.length - 1] ?? null) : null;
  const firstToLast = computeAccuracyVariations(firstAcc, lastAcc);

  let trendCategory: EvolutionTrendCategory = 'INSUFFICIENT_DATA';
  let interpretationMessage: string;

  if (validAccuracies.length < EVOLUTION_TREND_RULES.MIN_VALID_EXAMS) {
    interpretationMessage =
      validAccuracies.length === 0
        ? 'Dados insuficientes para identificar uma tendência: nenhuma avaliação com questões válidas no recorte atual.'
        : `Dados insuficientes para identificar uma tendência consistente (${validAccuracies.length} de ${EVOLUTION_TREND_RULES.MIN_VALID_EXAMS} avaliações válidas mínimas).`;
  } else {
    const mid = Math.floor(validAccuracies.length / 2);
    const firstHalf = validAccuracies.slice(0, mid);
    const secondHalf = validAccuracies.slice(validAccuracies.length - mid);
    const avgFirst = firstHalf.reduce((acc, v) => acc + v, 0) / firstHalf.length;
    const avgSecond = secondHalf.reduce((acc, v) => acc + v, 0) / secondHalf.length;
    const halfDeltaPp = Math.round((avgSecond - avgFirst) * 100) / 100;

    if (halfDeltaPp >= EVOLUTION_TREND_RULES.STABLE_BAND_PP) {
      trendCategory = 'IMPROVING';
      interpretationMessage = `Aumento observado do aproveitamento (+${halfDeltaPp.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} p.p. entre a média inicial e final da série filtrada).`;
    } else if (halfDeltaPp <= -EVOLUTION_TREND_RULES.STABLE_BAND_PP) {
      trendCategory = 'DECLINING';
      interpretationMessage = `Redução observada do aproveitamento (${halfDeltaPp.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} p.p. entre a média inicial e final da série filtrada).`;
    } else {
      trendCategory = 'STABLE';
      interpretationMessage = `Desempenho relativamente estável (oscilação média de ${halfDeltaPp >= 0 ? '+' : ''}${halfDeltaPp.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} p.p., dentro da faixa de ±3,00 p.p.).`;
    }
  }

  const statisticalCaveat =
    'A evolução percentual compara o aproveitamento sobre questões válidas de cada avaliação. Diferenças de banca, nível de dificuldade, tamanho da prova e penalizações por erro devem ser consideradas antes de inferir domínio definitivo.';

  return {
    points,
    validExamsCount: validAccuracies.length,
    isRawScoreComparableAcrossSeries,
    trendCategory,
    firstToLastDeltaPp: validAccuracies.length >= 2 ? firstToLast.deltaPp : null,
    interpretationMessage,
    statisticalCaveat,
  };
}

export type DiagnosticCategory =
  'RECURRING_DIFFICULTY' | 'ATTENTION' | 'SATISFACTORY' | 'INSUFFICIENT_DATA';

export type DifficultyTrajectory =
  'PERSISTENT_DIFFICULTY' | 'IMPROVED' | 'REGRESSED' | 'STABLE_OR_MIXED' | 'INSUFFICIENT_DATA';

export interface RecurringDifficultyItemDto {
  nodeType: 'SUBJECT' | 'TOPIC';
  nodeId: string;
  subjectId: string;
  subjectName: string;
  name: string;
  fullPath: string;
  depth: number;
  examsAppearedCount: number;
  examsWithErrorsCount: number;
  examsBelowThresholdCount: number;
  totalQuestions: number;
  validQuestions: number;
  correctCount: number;
  incorrectCount: number;
  blankCount: number;
  voidCount: number;
  pendingCount: number;
  overallAccuracyPct: number | null;
  errorAndBlankRatePct: number | null;
  latestExamAccuracyPct: number | null;
  earliestExamAccuracyPct: number | null;
  deltaFirstToLatestPp: number | null;
  category: DiagnosticCategory;
  trajectory: DifficultyTrajectory;
  priorityScore: number;
  diagnosticNote: string;
}

export interface RecurringDifficultiesReportDto {
  rules: typeof RECURRING_DIFFICULTY_RULES;
  items: RecurringDifficultyItemDto[];
  counts: {
    recurringDifficulty: number;
    attention: number;
    satisfactory: number;
    insufficientData: number;
  };
}

interface NodeAccumulator {
  nodeType: 'SUBJECT' | 'TOPIC';
  nodeId: string;
  subjectId: string;
  subjectName: string;
  name: string;
  fullPath: string;
  depth: number;
  totalQuestions: number;
  validQuestions: number;
  correctCount: number;
  incorrectCount: number;
  blankCount: number;
  voidCount: number;
  pendingCount: number;
  examSeries: Array<{
    examId: string;
    takenAt: string;
    validQuestions: number;
    incorrectCount: number;
    blankCount: number;
    accuracyPct: number | null;
  }>;
}

export function analyzeRecurringDifficulties(
  examsInput: EvaluatedExamContext[],
): RecurringDifficultiesReportDto {
  const orderedExams = [...examsInput].sort((a, b) => {
    const byDate = a.takenAt.localeCompare(b.takenAt);
    if (byDate !== 0) return byDate;
    return a.createdAtIso.localeCompare(b.createdAtIso);
  });

  const accByKey = new Map<string, NodeAccumulator>();

  function recordNode(
    exam: EvaluatedExamContext,
    meta: {
      nodeType: 'SUBJECT' | 'TOPIC';
      nodeId: string;
      subjectId: string;
      subjectName: string;
      name: string;
      fullPath: string;
      depth: number;
    },
    summary: AssessmentSummary,
  ) {
    if (summary.totalQuestions === 0) return;
    const key = `${meta.nodeType}:${meta.nodeId}`;
    const existing = accByKey.get(key) ?? {
      ...meta,
      totalQuestions: 0,
      validQuestions: 0,
      correctCount: 0,
      incorrectCount: 0,
      blankCount: 0,
      voidCount: 0,
      pendingCount: 0,
      examSeries: [],
    };

    existing.totalQuestions += summary.totalQuestions;
    existing.validQuestions += summary.validQuestions;
    existing.correctCount += summary.correctCount;
    existing.incorrectCount += summary.incorrectCount;
    existing.blankCount += summary.blankCount;
    existing.voidCount += summary.voidCount;
    existing.pendingCount += summary.pendingCount;

    if (summary.validQuestions > 0) {
      existing.examSeries.push({
        examId: exam.examId,
        takenAt: exam.takenAt,
        validQuestions: summary.validQuestions,
        incorrectCount: summary.incorrectCount,
        blankCount: summary.blankCount,
        accuracyPct: summary.overallAccuracyPct,
      });
    }

    accByKey.set(key, existing);
  }

  function walkTopics(
    exam: EvaluatedExamContext,
    subjectName: string,
    topics: TopicPerformanceNode[],
  ) {
    for (const topic of topics) {
      recordNode(
        exam,
        {
          nodeType: 'TOPIC',
          nodeId: topic.id,
          subjectId: topic.subjectId,
          subjectName,
          name: topic.name,
          fullPath: topic.fullPath,
          depth: topic.depth,
        },
        topic.summary,
      );
      walkTopics(exam, subjectName, topic.children);
    }
  }

  for (const exam of orderedExams) {
    for (const subject of exam.taxonomyRollup.subjects) {
      recordNode(
        exam,
        {
          nodeType: 'SUBJECT',
          nodeId: subject.id,
          subjectId: subject.id,
          subjectName: subject.name,
          name: subject.name,
          fullPath: subject.name,
          depth: 0,
        },
        subject.summary,
      );
      walkTopics(exam, subject.name, subject.topics);
    }
  }

  const items: RecurringDifficultyItemDto[] = [];
  const counts = {
    recurringDifficulty: 0,
    attention: 0,
    satisfactory: 0,
    insufficientData: 0,
  };

  for (const acc of accByKey.values()) {
    const examsAppearedCount = acc.examSeries.length;
    const examsWithErrorsCount = acc.examSeries.filter(
      (e) => e.incorrectCount > 0 || e.blankCount > 0,
    ).length;
    const examsBelowThresholdCount = acc.examSeries.filter(
      (e) =>
        e.accuracyPct !== null &&
        e.accuracyPct < RECURRING_DIFFICULTY_RULES.RECURRING_ACCURACY_THRESHOLD_PCT,
    ).length;

    const overallAccuracyPct =
      acc.validQuestions > 0
        ? Math.round((acc.correctCount / acc.validQuestions) * 10000) / 100
        : null;

    const errorAndBlankCount = acc.incorrectCount + acc.blankCount;
    const errorAndBlankRatePct =
      acc.validQuestions > 0
        ? Math.round((errorAndBlankCount / acc.validQuestions) * 10000) / 100
        : null;

    const earliestExamAccuracyPct = acc.examSeries[0]?.accuracyPct ?? null;
    const latestExamAccuracyPct =
      acc.examSeries.length > 0
        ? (acc.examSeries[acc.examSeries.length - 1]?.accuracyPct ?? null)
        : null;
    const variation = computeAccuracyVariations(earliestExamAccuracyPct, latestExamAccuracyPct);

    const hasSufficientSample =
      examsAppearedCount >= RECURRING_DIFFICULTY_RULES.MIN_EXAMS_APPEARED &&
      acc.validQuestions >= RECURRING_DIFFICULTY_RULES.MIN_VALID_QUESTIONS &&
      overallAccuracyPct !== null;

    let category: DiagnosticCategory;
    let trajectory: DifficultyTrajectory = 'INSUFFICIENT_DATA';
    let diagnosticNote: string;

    if (!hasSufficientSample || overallAccuracyPct === null) {
      category = 'INSUFFICIENT_DATA';
      counts.insufficientData += 1;
      diagnosticNote = `Amostra insuficiente para diagnóstico recorrente (${examsAppearedCount} avaliação(ões) com questões válidas e ${acc.validQuestions} questão(ões) válida(s); mínimo exigido: ${RECURRING_DIFFICULTY_RULES.MIN_EXAMS_APPEARED} avaliações e ${RECURRING_DIFFICULTY_RULES.MIN_VALID_QUESTIONS} questões válidas).`;
    } else {
      // Trajetoria cronologica entre avaliacoes
      const hadEarlierLow = acc.examSeries
        .slice(0, -1)
        .some(
          (e) =>
            e.accuracyPct !== null &&
            e.accuracyPct < RECURRING_DIFFICULTY_RULES.RECURRING_ACCURACY_THRESHOLD_PCT,
        );
      const hadEarlierGood = acc.examSeries
        .slice(0, -1)
        .some(
          (e) =>
            e.accuracyPct !== null &&
            e.accuracyPct >= RECURRING_DIFFICULTY_RULES.RECOVERY_TARGET_PCT,
        );

      if (
        hadEarlierLow &&
        latestExamAccuracyPct !== null &&
        latestExamAccuracyPct < RECURRING_DIFFICULTY_RULES.RECURRING_ACCURACY_THRESHOLD_PCT
      ) {
        trajectory = 'PERSISTENT_DIFFICULTY';
      } else if (
        hadEarlierLow &&
        latestExamAccuracyPct !== null &&
        latestExamAccuracyPct >= RECURRING_DIFFICULTY_RULES.RECOVERY_TARGET_PCT &&
        (variation.deltaPp ?? 0) >= RECURRING_DIFFICULTY_RULES.SIGNIFICANT_TRAJECTORY_SHIFT_PP
      ) {
        trajectory = 'IMPROVED';
      } else if (
        hadEarlierGood &&
        latestExamAccuracyPct !== null &&
        latestExamAccuracyPct < RECURRING_DIFFICULTY_RULES.RECURRING_ACCURACY_THRESHOLD_PCT &&
        (variation.deltaPp ?? 0) <= -RECURRING_DIFFICULTY_RULES.SIGNIFICANT_TRAJECTORY_SHIFT_PP
      ) {
        trajectory = 'REGRESSED';
      } else {
        trajectory = 'STABLE_OR_MIXED';
      }

      if (
        overallAccuracyPct < RECURRING_DIFFICULTY_RULES.RECURRING_ACCURACY_THRESHOLD_PCT &&
        examsBelowThresholdCount >= RECURRING_DIFFICULTY_RULES.MIN_EXAMS_BELOW_RECURRING_THRESHOLD
      ) {
        category = 'RECURRING_DIFFICULTY';
        counts.recurringDifficulty += 1;
        diagnosticNote = `Desempenho abaixo de ${RECURRING_DIFFICULTY_RULES.RECURRING_ACCURACY_THRESHOLD_PCT}% em ${examsBelowThresholdCount} avaliações distintas (${acc.incorrectCount} erro(s) e ${acc.blankCount} em branco em ${acc.validQuestions} questões válidas). Priorize revisão direcionada deste conteúdo.`;
      } else if (
        overallAccuracyPct < RECURRING_DIFFICULTY_RULES.ATTENTION_ACCURACY_THRESHOLD_PCT ||
        examsBelowThresholdCount >= 1
      ) {
        category = 'ATTENTION';
        counts.attention += 1;
        diagnosticNote =
          trajectory === 'IMPROVED'
            ? `Conteúdo apresentou melhora recente (+${variation.deltaPp?.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} p.p.), mas ainda requer acompanhamento para consolidar regularidade.`
            : trajectory === 'REGRESSED'
              ? `Conteúdo voltou a apresentar queda na avaliação mais recente (${latestExamAccuracyPct?.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%). Recomendada revisão preventiva.`
              : `Desempenho intermediário ou com oscilação abaixo de ${RECURRING_DIFFICULTY_RULES.ATTENTION_ACCURACY_THRESHOLD_PCT}% em ${examsAppearedCount} avaliações.`;
      } else {
        category = 'SATISFACTORY';
        counts.satisfactory += 1;
        diagnosticNote = `Aproveitamento consistente (≥ ${RECURRING_DIFFICULTY_RULES.ATTENTION_ACCURACY_THRESHOLD_PCT}%) ao longo de ${examsAppearedCount} avaliações (${acc.validQuestions} questões válidas). Mantenha revisões periódicas de manutenção.`;
      }
    }

    const errorFraction = acc.validQuestions > 0 ? errorAndBlankCount / acc.validQuestions : 0;
    const priorityScore = hasSufficientSample
      ? Math.round(
          errorFraction *
            Math.log2(1 + acc.validQuestions) *
            Math.max(1, examsWithErrorsCount) *
            1000,
        ) / 1000
      : 0;

    items.push({
      nodeType: acc.nodeType,
      nodeId: acc.nodeId,
      subjectId: acc.subjectId,
      subjectName: acc.subjectName,
      name: acc.name,
      fullPath: acc.fullPath,
      depth: acc.depth,
      examsAppearedCount,
      examsWithErrorsCount,
      examsBelowThresholdCount,
      totalQuestions: acc.totalQuestions,
      validQuestions: acc.validQuestions,
      correctCount: acc.correctCount,
      incorrectCount: acc.incorrectCount,
      blankCount: acc.blankCount,
      voidCount: acc.voidCount,
      pendingCount: acc.pendingCount,
      overallAccuracyPct,
      errorAndBlankRatePct,
      latestExamAccuracyPct,
      earliestExamAccuracyPct,
      deltaFirstToLatestPp: variation.deltaPp,
      category,
      trajectory,
      priorityScore,
      diagnosticNote,
    });
  }

  const categoryRank: Record<DiagnosticCategory, number> = {
    RECURRING_DIFFICULTY: 0,
    ATTENTION: 1,
    SATISFACTORY: 2,
    INSUFFICIENT_DATA: 3,
  };

  items.sort((a, b) => {
    const rankDiff = categoryRank[a.category] - categoryRank[b.category];
    if (rankDiff !== 0) return rankDiff;
    if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
    const accA = a.overallAccuracyPct ?? 101;
    const accB = b.overallAccuracyPct ?? 101;
    if (accA !== accB) return accA - accB;
    return a.fullPath.localeCompare(b.fullPath, 'pt-BR');
  });

  return {
    rules: RECURRING_DIFFICULTY_RULES,
    items,
    counts,
  };
}

export interface ComparisonExamColumnDto {
  examId: string;
  examName: string;
  contestName: string | null;
  board: string | null;
  institution: string | null;
  examYear: number | null;
  takenAt: string;
  completedAt: string | null;
  originType: string;
  evaluationMode: string;
  examStatus: string;
  visualState: HistoryVisualState;
  ruleLabel: string;
  scoring: EvaluatedExamContext['scoring'];
  summary: AssessmentSummary;
}

export interface ComparisonNodeExamCellDto {
  totalQuestions: number;
  directQuestionCount: number;
  validQuestions: number;
  correctCount: number;
  incorrectCount: number;
  blankCount: number;
  voidCount: number;
  pendingCount: number;
  overallAccuracyPct: number | null;
  answeredPrecisionPct: number | null;
  responseRatePct: number | null;
}

export interface TopicComparisonNodeDto {
  id: string;
  subjectId: string;
  parentId: string | null;
  name: string;
  depth: number;
  fullPath: string;
  examsAppearedCount: number;
  totalValidQuestionsAcrossExams: number;
  isLowSample: boolean;
  /** Mapa examId -> celula (null quando o assunto NAO apareceu naquela prova, renderizado como "—", nunca 0%) */
  perExam: Record<string, ComparisonNodeExamCellDto | null>;
  deltaFirstToLastPp: number | null;
  relativeChangeFirstToLastPct: number | null;
  children: TopicComparisonNodeDto[];
}

export interface SubjectComparisonRowDto {
  id: string;
  name: string;
  examsAppearedCount: number;
  totalValidQuestionsAcrossExams: number;
  isLowSample: boolean;
  /** Mapa examId -> celula (null quando a materia NAO apareceu naquela prova, renderizado como "—", nunca 0%) */
  perExam: Record<string, ComparisonNodeExamCellDto | null>;
  deltaFirstToLastPp: number | null;
  relativeChangeFirstToLastPct: number | null;
  topics: TopicComparisonNodeDto[];
}

export interface ExamComparisonDto {
  exams: ComparisonExamColumnDto[];
  baselineExamId: string;
  latestExamId: string;
  comparability: {
    areRulesIdentical: boolean;
    areRawScoresDirectlyComparable: boolean;
    incompatibilityReasons: string[];
    guidanceMessage: string;
  };
  overallInsights: {
    isSimulatedOnly: boolean;
    hasDifferentBoardsOrContests: boolean;
    highestAccuracyExamId: string | null;
    lowestAccuracyExamId: string | null;
    baselineToLatestAccuracyDeltaPp: number | null;
    baselineToLatestAccuracyRelativePct: number | null;
    baselineToLatestPrecisionDeltaPp: number | null;
    baselineToLatestCorrectDelta: number;
    baselineToLatestQuestionsDelta: number;
    contextNotes: string[];
  };
  subjects: SubjectComparisonRowDto[];
  unclassified: {
    examsAppearedCount: number;
    perExam: Record<string, ComparisonNodeExamCellDto | null>;
    deltaFirstToLastPp: number | null;
  };
}

function toComparisonCell(
  summary: AssessmentSummary,
  directQuestionCount: number,
): ComparisonNodeExamCellDto {
  return {
    totalQuestions: summary.totalQuestions,
    directQuestionCount,
    validQuestions: summary.validQuestions,
    correctCount: summary.correctCount,
    incorrectCount: summary.incorrectCount,
    blankCount: summary.blankCount,
    voidCount: summary.voidCount,
    pendingCount: summary.pendingCount,
    overallAccuracyPct: summary.overallAccuracyPct,
    answeredPrecisionPct: summary.answeredPrecisionPct,
    responseRatePct: summary.responseRatePct,
  };
}

export function buildComparisonAnalysis(
  selectedExams: EvaluatedExamContext[],
  taxonomyTree: SubjectTreeDto[],
): ExamComparisonDto {
  // Ordena cronologicamente da mais antiga (baseline) para a mais recente (latest)
  const ordered = [...selectedExams].sort((a, b) => {
    const byDate = a.takenAt.localeCompare(b.takenAt);
    if (byDate !== 0) return byDate;
    return a.createdAtIso.localeCompare(b.createdAtIso);
  });

  const baseline = ordered[0]!;
  const latest = ordered[ordered.length - 1]!;

  // 1. Verifica comparabilidade matematica de pontuacoes brutas (§7.3, BR-009, BR-021)
  const ruleSignatures = new Set(ordered.map((e) => e.scoringSignature));
  const weightSignatures = new Set(ordered.map((e) => e.weightsSignature));
  const maxScores = new Set(ordered.map((e) => e.summary.maxPossibleScore));
  const questionCounts = new Set(ordered.map((e) => e.summary.totalQuestions));

  const areRulesIdentical = ruleSignatures.size === 1;
  const incompatibilityReasons: string[] = [];

  if (!areRulesIdentical) {
    incompatibilityReasons.push(
      'As avaliações utilizam regras de pontuação ou políticas de anulação distintas (ex.: penalização por erro ou valores por acerto diferentes).',
    );
  }
  if (weightSignatures.size > 1) {
    incompatibilityReasons.push(
      'Existem diferenças nos pesos configurados por matéria ou por questão entre as provas selecionadas.',
    );
  }
  if (questionCounts.size > 1) {
    incompatibilityReasons.push(
      `As provas possuem quantidades diferentes de questões (${ordered.map((e) => e.summary.totalQuestions).join(' vs ')} questões).`,
    );
  }
  if (maxScores.size > 1) {
    incompatibilityReasons.push(
      `As pontuações máximas possíveis diferem entre as provas (${ordered.map((e) => `${e.summary.maxPossibleScore.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} pts`).join(' vs ')}).`,
    );
  }

  const areRawScoresDirectlyComparable = incompatibilityReasons.length === 0;
  const guidanceMessage = areRawScoresDirectlyComparable
    ? 'As avaliações selecionadas compartilham a mesma regra, quantidade de questões e pontuação máxima; tanto o aproveitamento percentual quanto a pontuação líquida podem ser comparados diretamente.'
    : 'Escalas de pontuação incompatíveis para comparação bruta direta: priorize Aproveitamento Geral (%), Precisão nas Respondidas (%) e variação em pontos percentuais (p.p.). As pontuações líquidas individuais permanecem exibidas com suas respectivas escalas máximas.';

  // 2. Insights gerais e contexto estatistico (§7.4 e §7.5)
  const isSimulatedOnly = ordered.every(
    (e) => e.originType === 'OWN_SIMULATED' || e.originType === 'THIRD_PARTY_SIMULATED',
  );
  const boardsSet = new Set(ordered.map((e) => e.board?.trim().toLowerCase() ?? ''));
  const contestsSet = new Set(ordered.map((e) => e.contestName?.trim().toLowerCase() ?? ''));
  const hasDifferentBoardsOrContests = boardsSet.size > 1 || contestsSet.size > 1;

  let highestAccuracyExamId: string | null = null;
  let highestAcc = -Infinity;
  let lowestAccuracyExamId: string | null = null;
  let lowestAcc = Infinity;

  for (const ex of ordered) {
    const acc = ex.summary.overallAccuracyPct;
    if (acc !== null) {
      if (acc > highestAcc) {
        highestAcc = acc;
        highestAccuracyExamId = ex.examId;
      }
      if (acc < lowestAcc) {
        lowestAcc = acc;
        lowestAccuracyExamId = ex.examId;
      }
    }
  }

  const accVar = computeAccuracyVariations(
    baseline.summary.overallAccuracyPct,
    latest.summary.overallAccuracyPct,
  );
  const precVar = computeAccuracyVariations(
    baseline.summary.answeredPrecisionPct,
    latest.summary.answeredPrecisionPct,
  );

  const contextNotes: string[] = [];
  if (questionCounts.size > 1) {
    contextNotes.push(
      'A quantidade total de questões difere entre as avaliações; uma diferença bruta no número de acertos não representa, isoladamente, melhora ou piora proporcional.',
    );
  }
  if (hasDifferentBoardsOrContests) {
    contextNotes.push(
      'Esta comparação envolve bancas ou concursos distintos. Diferenças observadas refletem cada prova específica e não permitem inferir aprovação garantida ou preparo definitivo para determinada banca.',
    );
  }
  if (ordered.some((e) => e.visualState !== 'COMPLETED')) {
    contextNotes.push(
      'Há avaliação(ões) em andamento, incompleta(s) ou com questões pendentes na seleção; conclua-as para obter comparabilidade integral.',
    );
  }

  // 3. Indexa os roll-ups por ID estavel (subject.id e topicNode.id — BR-013) para cada prova
  const subjectByExamAndId = new Map<string, Map<string, SubjectPerformanceNode>>();
  const topicByExamAndId = new Map<string, Map<string, TopicPerformanceNode>>();

  function indexTopics(map: Map<string, TopicPerformanceNode>, nodes: TopicPerformanceNode[]) {
    for (const n of nodes) {
      map.set(n.id, n);
      indexTopics(map, n.children);
    }
  }

  for (const ex of ordered) {
    const sMap = new Map<string, SubjectPerformanceNode>();
    const tMap = new Map<string, TopicPerformanceNode>();
    for (const subj of ex.taxonomyRollup.subjects) {
      sMap.set(subj.id, subj);
      indexTopics(tMap, subj.topics);
    }
    subjectByExamAndId.set(ex.examId, sMap);
    topicByExamAndId.set(ex.examId, tMap);
  }

  function buildTopicComparison(
    treeNode: TopicNodeTreeDto,
    prefixPath: string,
  ): TopicComparisonNodeDto | null {
    const fullPath = `${prefixPath} > ${treeNode.name}`;
    const childrenDtos: TopicComparisonNodeDto[] = [];

    for (const child of treeNode.children) {
      const builtChild = buildTopicComparison(child, fullPath);
      if (builtChild) {
        childrenDtos.push(builtChild);
      }
    }

    const perExam: Record<string, ComparisonNodeExamCellDto | null> = {};
    let examsAppearedCount = 0;
    let totalValidQuestionsAcrossExams = 0;

    for (const ex of ordered) {
      const topicPerf = topicByExamAndId.get(ex.examId)?.get(treeNode.id);
      if (topicPerf && topicPerf.summary.totalQuestions > 0) {
        perExam[ex.examId] = toComparisonCell(topicPerf.summary, topicPerf.directQuestionCount);
        examsAppearedCount += 1;
        totalValidQuestionsAcrossExams += topicPerf.summary.validQuestions;
      } else {
        perExam[ex.examId] = null; // Ausente naquela prova -> renderiza "—", jamais 0% (BR-021)
      }
    }

    if (examsAppearedCount === 0 && childrenDtos.length === 0) {
      return null;
    }

    const baselineAcc = perExam[baseline.examId]?.overallAccuracyPct ?? null;
    const latestAcc = perExam[latest.examId]?.overallAccuracyPct ?? null;
    const delta = computeAccuracyVariations(baselineAcc, latestAcc);

    return {
      id: treeNode.id,
      subjectId: treeNode.subjectId,
      parentId: treeNode.parentId,
      name: treeNode.name,
      depth: treeNode.depth,
      fullPath,
      examsAppearedCount,
      totalValidQuestionsAcrossExams,
      isLowSample: examsAppearedCount < 2 || totalValidQuestionsAcrossExams < 4,
      perExam,
      deltaFirstToLastPp: delta.deltaPp,
      relativeChangeFirstToLastPct: delta.relativeChangePct,
      children: childrenDtos,
    };
  }

  const subjectRows: SubjectComparisonRowDto[] = [];

  for (const subjectTree of taxonomyTree) {
    const perExam: Record<string, ComparisonNodeExamCellDto | null> = {};
    let examsAppearedCount = 0;
    let totalValidQuestionsAcrossExams = 0;

    for (const ex of ordered) {
      const subjPerf = subjectByExamAndId.get(ex.examId)?.get(subjectTree.id);
      if (subjPerf && subjPerf.summary.totalQuestions > 0) {
        perExam[ex.examId] = toComparisonCell(
          subjPerf.summary,
          subjPerf.directSubjectOnlyQuestionCount,
        );
        examsAppearedCount += 1;
        totalValidQuestionsAcrossExams += subjPerf.summary.validQuestions;
      } else {
        perExam[ex.examId] = null;
      }
    }

    const topicComparisonRows: TopicComparisonNodeDto[] = [];
    for (const childTopic of subjectTree.children) {
      const builtTopic = buildTopicComparison(childTopic, subjectTree.name);
      if (builtTopic) {
        topicComparisonRows.push(builtTopic);
      }
    }

    if (examsAppearedCount === 0 && topicComparisonRows.length === 0) {
      continue;
    }

    const baselineAcc = perExam[baseline.examId]?.overallAccuracyPct ?? null;
    const latestAcc = perExam[latest.examId]?.overallAccuracyPct ?? null;
    const delta = computeAccuracyVariations(baselineAcc, latestAcc);

    subjectRows.push({
      id: subjectTree.id,
      name: subjectTree.name,
      examsAppearedCount,
      totalValidQuestionsAcrossExams,
      isLowSample: examsAppearedCount < 2 || totalValidQuestionsAcrossExams < 4,
      perExam,
      deltaFirstToLastPp: delta.deltaPp,
      relativeChangeFirstToLastPct: delta.relativeChangePct,
      topics: topicComparisonRows,
    });
  }

  // Questoes nao classificadas isoladas por prova (BR-016 / §9.2)
  const unclassifiedPerExam: Record<string, ComparisonNodeExamCellDto | null> = {};
  let unclassifiedExamsAppeared = 0;
  for (const ex of ordered) {
    const unc = ex.taxonomyRollup.unclassified;
    if (unc.summary.totalQuestions > 0) {
      unclassifiedPerExam[ex.examId] = toComparisonCell(unc.summary, unc.summary.totalQuestions);
      unclassifiedExamsAppeared += 1;
    } else {
      unclassifiedPerExam[ex.examId] = null;
    }
  }
  const uncDelta = computeAccuracyVariations(
    unclassifiedPerExam[baseline.examId]?.overallAccuracyPct ?? null,
    unclassifiedPerExam[latest.examId]?.overallAccuracyPct ?? null,
  );

  return {
    exams: ordered.map((ex) => ({
      examId: ex.examId,
      examName: ex.examName,
      contestName: ex.contestName,
      board: ex.board,
      institution: ex.institution,
      examYear: ex.examYear,
      takenAt: ex.takenAt,
      completedAt: ex.completedAt,
      originType: ex.originType,
      evaluationMode: ex.evaluationMode,
      examStatus: ex.examStatus,
      visualState: ex.visualState,
      ruleLabel: ex.ruleLabel,
      scoring: ex.scoring,
      summary: ex.summary,
    })),
    baselineExamId: baseline.examId,
    latestExamId: latest.examId,
    comparability: {
      areRulesIdentical,
      areRawScoresDirectlyComparable,
      incompatibilityReasons,
      guidanceMessage,
    },
    overallInsights: {
      isSimulatedOnly,
      hasDifferentBoardsOrContests,
      highestAccuracyExamId,
      lowestAccuracyExamId,
      baselineToLatestAccuracyDeltaPp: accVar.deltaPp,
      baselineToLatestAccuracyRelativePct: accVar.relativeChangePct,
      baselineToLatestPrecisionDeltaPp: precVar.deltaPp,
      baselineToLatestCorrectDelta: latest.summary.correctCount - baseline.summary.correctCount,
      baselineToLatestQuestionsDelta:
        latest.summary.totalQuestions - baseline.summary.totalQuestions,
      contextNotes,
    },
    subjects: subjectRows,
    unclassified: {
      examsAppearedCount: unclassifiedExamsAppeared,
      perExam: unclassifiedPerExam,
      deltaFirstToLastPp: uncDelta.deltaPp,
    },
  };
}
