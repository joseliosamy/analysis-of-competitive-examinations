import 'server-only';
import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import {
  ASSESSMENT_ENGINE_VERSION,
  type AssessmentSummary,
  type EvaluatedQuestionResult,
  evaluateExamQuestions,
  type QuestionEvaluationInput,
  type QuestionType,
  type ScoringRuleConfig,
  summarizeEvaluatedQuestions,
  type UserAnswerState,
  type VoidPolicy,
} from '@/modules/assessment/engine';
import {
  buildTaxonomyPerformanceRollup,
  type TaxonomyPerformanceRollup,
} from '@/modules/assessment/rollup';
import { TaxonomyService } from '@/modules/taxonomy/service';
import type { AppDatabase } from '@/server/db';
import {
  examQuestions,
  exams,
  examSubjectWeights,
  type QuestionOptionItem,
  questionClassifications,
} from '@/server/db/schema';
import { assertValidUuid } from '@/server/repositories/base';
import {
  type DashboardFilterInput,
  dashboardFilterSchema,
  type DashboardStatusScope,
} from './schemas';

export interface DashboardExamScoreItem {
  examId: string;
  examName: string;
  contestName: string | null;
  board: string | null;
  takenAt: string;
  status: string;
  ruleLabel: string;
  summary: AssessmentSummary;
}

export interface DashboardScoreComparability {
  isComparable: boolean;
  ruleLabel: string | null;
  reason: string | null;
  netScore: number | null;
  grossScore: number | null;
  maxPossibleScore: number | null;
}

export interface DashboardAvailableFilters {
  exams: Array<{ id: string; name: string; status: string; takenAt: string }>;
  contests: string[];
  boards: string[];
  subjects: Array<{ id: string; name: string }>;
}

export interface DashboardUnclassifiedExamRef {
  examId: string;
  examName: string;
  questionNumbers: number[];
}

export interface DashboardAnalyticsDto {
  engineVersion: string;
  generatedAt: string;
  hasAnyExams: boolean;
  activeFilters: {
    examId: string | null;
    contest: string | null;
    board: string | null;
    subjectId: string | null;
    statusScope: DashboardStatusScope;
  };
  availableFilters: DashboardAvailableFilters;
  overview: {
    totalExamsCount: number;
    evaluatedExamsCount: number;
    inProgressExamsCount: number;
    totalQuestions: number;
    validQuestions: number;
    answeredQuestions: number;
    correctCount: number;
    incorrectCount: number;
    blankCount: number;
    voidCount: number;
    pendingCount: number;
    overallAccuracyPct: number | null;
    answeredPrecisionPct: number | null;
    responseRatePct: number | null;
  };
  scoreSummary: DashboardScoreComparability;
  taxonomyRollup: TaxonomyPerformanceRollup;
  unclassifiedByExam: DashboardUnclassifiedExamRef[];
  examsBreakdown: DashboardExamScoreItem[];
}

function extractOptions(
  questionType: string,
  optionsJson: QuestionOptionItem[] | null,
): QuestionOptionItem[] {
  if (questionType === 'TRUE_FALSE') {
    return optionsJson && optionsJson.length > 0
      ? optionsJson
      : [
          { key: 'TRUE', text: 'Certo' },
          { key: 'FALSE', text: 'Errado' },
        ];
  }
  return optionsJson ?? [];
}

function buildScoringSignature(exam: {
  pointsPerCorrect: string;
  pointsPerWrong: string;
  pointsPerBlank: string;
  voidPolicy: string;
  allowNegativeScore: boolean;
}): string {
  return [
    exam.pointsPerCorrect,
    exam.pointsPerWrong,
    exam.pointsPerBlank,
    exam.voidPolicy,
    String(exam.allowNegativeScore),
  ].join('|');
}

function formatRuleLabel(exam: {
  pointsPerCorrect: string;
  pointsPerWrong: string;
  pointsPerBlank: string;
  voidPolicy: string;
}): string {
  const fmt = (raw: string) =>
    Number(raw).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const voidMap: Record<string, string> = {
    EXCLUDE_FROM_TOTAL: 'Anuladas excluídas',
    AWARD_ALL: 'Anuladas pontuam',
    CUSTOM_POINTS: 'Anuladas personalizadas',
  };
  return `+${fmt(exam.pointsPerCorrect)} / ${fmt(exam.pointsPerWrong)} / ${fmt(exam.pointsPerBlank)} · ${voidMap[exam.voidPolicy] ?? exam.voidPolicy}`;
}

export class AnalyticsService {
  constructor(private readonly db: AppDatabase) {}

  async getDashboardAnalytics(
    userId: string,
    rawFilters: Partial<DashboardFilterInput> = {},
  ): Promise<DashboardAnalyticsDto> {
    const validUserId = assertValidUuid(userId, 'userId');
    const parsed = dashboardFilterSchema.parse({
      examId: rawFilters.examId || undefined,
      contest: rawFilters.contest || undefined,
      board: rawFilters.board || undefined,
      subjectId: rawFilters.subjectId || undefined,
      statusScope: rawFilters.statusScope ?? 'ALL',
    });

    // 1. Carrega provas do usuario (projecao leve) e arvore taxonomica sem contagens em paralelo
    const [allUserExams, taxonomyTree] = await Promise.all([
      this.db
        .select({
          id: exams.id,
          name: exams.name,
          contestName: exams.contestName,
          board: exams.board,
          takenAt: exams.takenAt,
          status: exams.status,
          pointsPerCorrect: exams.pointsPerCorrect,
          pointsPerWrong: exams.pointsPerWrong,
          pointsPerBlank: exams.pointsPerBlank,
          voidPolicy: exams.voidPolicy,
          allowNegativeScore: exams.allowNegativeScore,
        })
        .from(exams)
        .where(and(eq(exams.userId, validUserId), isNull(exams.archivedAt)))
        .orderBy(desc(exams.takenAt), desc(exams.createdAt)),
      new TaxonomyService(this.db).getTaxonomyTree(validUserId, {
        includeInactive: true,
        includeCounts: false,
      }),
    ]);

    const contestsSet = new Set<string>();
    const boardsSet = new Set<string>();
    for (const ex of allUserExams) {
      if (ex.contestName?.trim()) contestsSet.add(ex.contestName.trim());
      if (ex.board?.trim()) boardsSet.add(ex.board.trim());
    }

    const availableFilters: DashboardAvailableFilters = {
      exams: allUserExams.map((e) => ({
        id: e.id,
        name: e.name,
        status: e.status,
        takenAt: e.takenAt,
      })),
      contests: Array.from(contestsSet).sort((a, b) => a.localeCompare(b, 'pt-BR')),
      boards: Array.from(boardsSet).sort((a, b) => a.localeCompare(b, 'pt-BR')),
      subjects: taxonomyTree.map((s) => ({ id: s.id, name: s.name })),
    };

    // 2. Aplica filtros de prova, concurso, banca e situacao
    const filteredExams = allUserExams.filter((ex) => {
      if (parsed.examId && ex.id !== parsed.examId) return false;
      if (parsed.contest && ex.contestName?.trim() !== parsed.contest) return false;
      if (parsed.board && ex.board?.trim() !== parsed.board) return false;
      if (parsed.statusScope === 'EVALUATED') {
        if (ex.status !== 'ANALYZED' && ex.status !== 'CORRECTED') return false;
      } else if (parsed.statusScope === 'IN_PROGRESS') {
        if (ex.status !== 'DRAFT' && ex.status !== 'INCOMPLETE') return false;
      }
      return true;
    });

    const activeFilters = {
      examId: parsed.examId ?? null,
      contest: parsed.contest ?? null,
      board: parsed.board ?? null,
      subjectId: parsed.subjectId ?? null,
      statusScope: parsed.statusScope,
    };

    if (filteredExams.length === 0) {
      const emptySummary = summarizeEvaluatedQuestions([], true);
      return {
        engineVersion: ASSESSMENT_ENGINE_VERSION,
        generatedAt: new Date().toISOString(),
        hasAnyExams: allUserExams.length > 0,
        activeFilters,
        availableFilters,
        overview: {
          totalExamsCount: 0,
          evaluatedExamsCount: 0,
          inProgressExamsCount: 0,
          totalQuestions: 0,
          validQuestions: 0,
          answeredQuestions: 0,
          correctCount: 0,
          incorrectCount: 0,
          blankCount: 0,
          voidCount: 0,
          pendingCount: 0,
          overallAccuracyPct: null,
          answeredPrecisionPct: null,
          responseRatePct: null,
        },
        scoreSummary: {
          isComparable: false,
          ruleLabel: null,
          reason: 'Nenhuma prova selecionada para os filtros atuais.',
          netScore: null,
          grossScore: null,
          maxPossibleScore: null,
        },
        taxonomyRollup: {
          subjects: [],
          unclassified: {
            questionIds: [],
            questionNumbers: [],
            summary: emptySummary,
          },
        },
        unclassifiedByExam: [],
        examsBreakdown: [],
      };
    }

    const filteredExamIds = filteredExams.map((e) => e.id);

    // 3. Batch load de questoes (projecao leve, sem enunciados), pesos e classificacoes primarias
    const [qRows, weightRows, classifRows] = await Promise.all([
      this.db
        .select({
          id: examQuestions.id,
          examId: examQuestions.examId,
          questionNumber: examQuestions.questionNumber,
          questionType: examQuestions.questionType,
          optionsJson: examQuestions.optionsJson,
          answerState: examQuestions.answerState,
          selectedAnswer: examQuestions.selectedAnswer,
          officialAnswer: examQuestions.officialAnswer,
          isVoid: examQuestions.isVoid,
          voidCustomPoints: examQuestions.voidCustomPoints,
          weight: examQuestions.weight,
        })
        .from(examQuestions)
        .where(
          and(
            eq(examQuestions.userId, validUserId),
            inArray(examQuestions.examId, filteredExamIds),
          ),
        )
        .orderBy(asc(examQuestions.questionNumber)),
      this.db
        .select({
          examId: examSubjectWeights.examId,
          subjectId: examSubjectWeights.subjectId,
          weight: examSubjectWeights.weight,
        })
        .from(examSubjectWeights)
        .where(inArray(examSubjectWeights.examId, filteredExamIds)),
      this.db
        .select({
          examQuestionId: questionClassifications.examQuestionId,
          subjectId: questionClassifications.subjectId,
          topicNodeId: questionClassifications.topicNodeId,
        })
        .from(questionClassifications)
        .where(
          and(
            eq(questionClassifications.userId, validUserId),
            eq(questionClassifications.isPrimary, true),
          ),
        ),
    ]);

    const classifByQuestionId = new Map<
      string,
      { subjectId: string; topicNodeId: string | null }
    >();
    for (const c of classifRows) {
      classifByQuestionId.set(c.examQuestionId, {
        subjectId: c.subjectId,
        topicNodeId: c.topicNodeId,
      });
    }

    const weightsByExam = new Map<string, Map<string, string>>();
    for (const w of weightRows) {
      const m = weightsByExam.get(w.examId) ?? new Map<string, string>();
      m.set(w.subjectId, w.weight);
      weightsByExam.set(w.examId, m);
    }

    const questionsByExam = new Map<string, typeof qRows>();
    for (const q of qRows) {
      // Se filtro por materia estiver ativo, restringe estritamente as questoes daquela materia
      if (parsed.subjectId) {
        const c = classifByQuestionId.get(q.id);
        if (!c || c.subjectId !== parsed.subjectId) {
          continue;
        }
      }
      const arr = questionsByExam.get(q.examId) ?? [];
      arr.push(q);
      questionsByExam.set(q.examId, arr);
    }

    // 4. Avalia cada prova usando EXCLUSIVAMENTE o motor oficial do Marco 7 (fonte unica de verdade)
    const allEvaluatedWithInternals: EvaluatedQuestionResult[] = [];
    const examsBreakdown: DashboardExamScoreItem[] = [];
    const scoringSignatures = new Set<string>();
    const unclassifiedByExamMap = new Map<
      string,
      { examId: string; examName: string; questionNumbers: number[] }
    >();

    let evaluatedExamsCount = 0;
    let inProgressExamsCount = 0;

    for (const examRow of filteredExams) {
      const examQRows = questionsByExam.get(examRow.id) ?? [];
      // Quando filtrando por materia, omite provas que nao possuem questoes naquela materia
      if (parsed.subjectId && examQRows.length === 0) {
        continue;
      }

      if (examRow.status === 'ANALYZED' || examRow.status === 'CORRECTED') {
        evaluatedExamsCount += 1;
      } else {
        inProgressExamsCount += 1;
      }

      scoringSignatures.add(buildScoringSignature(examRow));

      const rule: ScoringRuleConfig = {
        pointsPerCorrect: examRow.pointsPerCorrect,
        pointsPerWrong: examRow.pointsPerWrong,
        pointsPerBlank: examRow.pointsPerBlank,
        voidPolicy: examRow.voidPolicy as VoidPolicy,
        allowNegativeScore: examRow.allowNegativeScore,
      };

      const evalInputs: QuestionEvaluationInput[] = examQRows.map((q) => {
        const opts = extractOptions(q.questionType, q.optionsJson);
        const c = classifByQuestionId.get(q.id);
        return {
          id: q.id,
          questionNumber: q.questionNumber,
          questionType: q.questionType as QuestionType,
          validOptionKeys: opts.map((o) => o.key),
          answerState: q.answerState as UserAnswerState,
          selectedAnswer: q.selectedAnswer,
          officialAnswer: q.officialAnswer,
          isVoid: q.isVoid,
          voidCustomPoints: q.voidCustomPoints,
          weight: q.weight,
          subjectId: c?.subjectId ?? null,
          topicNodeId: c?.topicNodeId ?? null,
        };
      });

      const evaluated = evaluateExamQuestions(
        evalInputs,
        rule,
        weightsByExam.get(examRow.id) ?? new Map(),
      );

      allEvaluatedWithInternals.push(...evaluated.evaluatedWithInternals);

      examsBreakdown.push({
        examId: examRow.id,
        examName: examRow.name,
        contestName: examRow.contestName,
        board: examRow.board,
        takenAt: examRow.takenAt,
        status: examRow.status,
        ruleLabel: formatRuleLabel(examRow),
        summary: evaluated.summary,
      });

      // Mapeia questoes nao classificadas por prova para navegacao direta
      for (const q of examQRows) {
        if (!classifByQuestionId.has(q.id)) {
          const entry = unclassifiedByExamMap.get(examRow.id) ?? {
            examId: examRow.id,
            examName: examRow.name,
            questionNumbers: [],
          };
          entry.questionNumbers.push(q.questionNumber);
          unclassifiedByExamMap.set(examRow.id, entry);
        }
      }
    }

    // 5. Consolida indicadores gerais e verifica comparabilidade matematica de pontuacao (BR-009)
    const effectiveExamsCount = examsBreakdown.length;
    const isComparable = effectiveExamsCount > 0 && scoringSignatures.size === 1;
    const referenceExam =
      isComparable && examsBreakdown[0]
        ? filteredExams.find((e) => e.id === examsBreakdown[0]?.examId)
        : undefined;
    const allowNegativeConsolidated = referenceExam ? referenceExam.allowNegativeScore : true;

    const consolidatedSummary = summarizeEvaluatedQuestions(
      allEvaluatedWithInternals,
      allowNegativeConsolidated,
    );

    const scoreSummary: DashboardScoreComparability = isComparable
      ? {
          isComparable: true,
          ruleLabel: examsBreakdown[0]?.ruleLabel ?? null,
          reason: null,
          netScore: consolidatedSummary.netScore,
          grossScore: consolidatedSummary.grossScore,
          maxPossibleScore: consolidatedSummary.maxPossibleScore,
        }
      : {
          isComparable: false,
          ruleLabel: null,
          reason:
            effectiveExamsCount === 0
              ? 'Nenhuma questão encontrada para os filtros selecionados.'
              : 'As provas filtradas possuem regras de pontuação diferentes (ex.: escalas ou penalizações distintas). Para evitar distorção matemática, a pontuação líquida consolidada não é somada entre escalas incompatíveis (BR-009); consulte cada prova individualmente abaixo.',
          netScore: null,
          grossScore: null,
          maxPossibleScore: null,
        };

    // 6. Roll-up hierarquico deduplicado (BR-015 / BR-016) reutilizando Marco 7
    const relevantClassifs = qRows
      .map((q) => {
        const c = classifByQuestionId.get(q.id);
        if (!c) return null;
        if (parsed.subjectId && c.subjectId !== parsed.subjectId) return null;
        return {
          questionId: q.id,
          subjectId: c.subjectId,
          topicNodeId: c.topicNodeId,
        };
      })
      .filter(
        (item): item is { questionId: string; subjectId: string; topicNodeId: string | null } =>
          item !== null,
      );

    const taxonomyRollup = buildTaxonomyPerformanceRollup({
      evaluatedQuestions: allEvaluatedWithInternals,
      classifications: relevantClassifs,
      taxonomyTree,
      allowNegativeScore: allowNegativeConsolidated,
    });

    return {
      engineVersion: ASSESSMENT_ENGINE_VERSION,
      generatedAt: new Date().toISOString(),
      hasAnyExams: allUserExams.length > 0,
      activeFilters,
      availableFilters,
      overview: {
        totalExamsCount: effectiveExamsCount,
        evaluatedExamsCount,
        inProgressExamsCount,
        totalQuestions: consolidatedSummary.totalQuestions,
        validQuestions: consolidatedSummary.validQuestions,
        answeredQuestions: consolidatedSummary.answeredQuestions,
        correctCount: consolidatedSummary.correctCount,
        incorrectCount: consolidatedSummary.incorrectCount,
        blankCount: consolidatedSummary.blankCount,
        voidCount: consolidatedSummary.voidCount,
        pendingCount: consolidatedSummary.pendingCount,
        overallAccuracyPct: consolidatedSummary.overallAccuracyPct,
        answeredPrecisionPct: consolidatedSummary.answeredPrecisionPct,
        responseRatePct: consolidatedSummary.responseRatePct,
      },
      scoreSummary,
      taxonomyRollup,
      unclassifiedByExam: Array.from(unclassifiedByExamMap.values()),
      examsBreakdown,
    };
  }
}
