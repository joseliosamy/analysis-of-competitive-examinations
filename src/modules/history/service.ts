import 'server-only';
import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import {
  ASSESSMENT_ENGINE_VERSION,
  type AssessmentSummary,
  evaluateExamQuestions,
  type QuestionEvaluationInput,
  type QuestionType,
  type ScoringRuleConfig,
  type UserAnswerState,
  type VoidPolicy,
} from '@/modules/assessment/engine';
import { buildTaxonomyPerformanceRollup } from '@/modules/assessment/rollup';
import {
  AssessmentService,
  type EvaluationSnapshotDetailsDto,
  type ExamAssessmentDetailDto,
  type ExamListItemAssessmentDto,
  type ExamScoringDto,
} from '@/modules/assessment/service';
import type { SubjectTreeDto } from '@/modules/taxonomy/normalize';
import { TaxonomyService } from '@/modules/taxonomy/service';
import { AuditRepository } from '@/server/audit/repository';
import { type AppDatabase, withTransaction } from '@/server/db';
import {
  auditEvents,
  examEvaluations,
  examQuestions,
  exams,
  examSubjectWeights,
  type QuestionOptionItem,
  questionClassifications,
} from '@/server/db/schema';
import { assertValidUuid } from '@/server/repositories/base';
import {
  analyzeRecurringDifficulties,
  buildComparisonAnalysis,
  buildEvolutionSeries,
  type EvaluatedExamContext,
  type EvolutionSeriesDto,
  type ExamComparisonDto,
  type RecurringDifficultiesReportDto,
  resolveHistoryPeriodWindow,
  resolveHistoryVisualState,
} from './analytics-rules';
import { HistoryError } from './errors';
import {
  compareExamsQuerySchema,
  deleteHistoryExamSchema,
  type HistoryFilterInput,
  historyFilterSchema,
  type HistoryPeriod,
  type HistorySortOption,
  type HistoryStatusFilter,
  type HistoryVisualState,
  type UpdateHistoryExamInput,
  updateHistoryExamSchema,
} from './schemas';

export interface HistoryListItemDto {
  examId: string;
  name: string;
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
  version: number;
  archivedAt: string | null;
  ruleLabel: string;
  scoring: ExamScoringDto;
  examTotalQuestions: number;
  summary: AssessmentSummary;
}

export interface HistorySelectableExamDto {
  examId: string;
  name: string;
  contestName: string | null;
  board: string | null;
  takenAt: string;
  originType: string;
  visualState: HistoryVisualState;
  totalQuestions: number;
  overallAccuracyPct: number | null;
  ruleLabel: string;
}

export interface HistoryAvailableFiltersDto {
  contests: string[];
  boards: string[];
  institutions: string[];
  subjects: Array<{ id: string; name: string }>;
  exams: Array<{ id: string; name: string; takenAt: string }>;
}

export interface HistoryOverviewDto {
  engineVersion: string;
  generatedAt: string;
  hasAnyExams: boolean;
  totalNonArchivedCount: number;
  totalArchivedCount: number;
  activeFilters: {
    q: string | null;
    period: HistoryPeriod;
    dateFrom: string | null;
    dateTo: string | null;
    contest: string | null;
    board: string | null;
    institution: string | null;
    examId: string | null;
    originType: string | null;
    subjectId: string | null;
    status: HistoryStatusFilter;
    minAccuracy: number | null;
    maxAccuracy: number | null;
    includeArchived: boolean;
    sortBy: HistorySortOption;
  };
  availableFilters: HistoryAvailableFiltersDto;
  selectableExams: HistorySelectableExamDto[];
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
  sorting: {
    sortBy: HistorySortOption;
    isScoreSortComparable: boolean;
    scoreSortNotice: string | null;
  };
  items: HistoryListItemDto[];
  evolution: EvolutionSeriesDto;
  recurringDifficulties: RecurringDifficultiesReportDto;
}

export interface HistoricalEvaluationSnapshotDto {
  id: string;
  engineVersion: string;
  examVersion: number;
  triggerReason: string;
  officialAnswersHash: string;
  evaluatedAt: string;
  scoring: ExamScoringDto;
  summary: AssessmentSummary;
  details: EvaluationSnapshotDetailsDto | null;
}

export interface AuditTimelineItemDto {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  reason: string | null;
  beforeJson: unknown;
  afterJson: unknown;
  createdAt: string;
}

export interface HistoryExamDetailDto {
  detail: ExamAssessmentDetailDto;
  completedAt: string | null;
  visualState: HistoryVisualState;
  ruleLabel: string;
  snapshots: HistoricalEvaluationSnapshotDto[];
  auditTimeline: AuditTimelineItemDto[];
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
    Number(exam.pointsPerCorrect).toFixed(4),
    Number(exam.pointsPerWrong).toFixed(4),
    Number(exam.pointsPerBlank).toFixed(4),
    exam.voidPolicy,
    String(exam.allowNegativeScore),
  ].join('|');
}

function buildWeightsSignature(
  subjectWeights: Map<string, string>,
  questions: Array<{ questionNumber: number; weight: string; voidCustomPoints: string | null }>,
): string {
  const sw = Array.from(subjectWeights.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}:${Number(v).toFixed(4)}`)
    .join(',');
  const qw = [...questions]
    .sort((a, b) => a.questionNumber - b.questionNumber)
    .filter((q) => Number(q.weight) !== 1 || q.voidCustomPoints !== null)
    .map(
      (q) =>
        `${q.questionNumber}:${Number(q.weight).toFixed(4)}:${q.voidCustomPoints ? Number(q.voidCustomPoints).toFixed(4) : ''}`,
    )
    .join(',');
  return `sw[${sw}]|qw[${qw}]`;
}

export function formatExamRuleLabel(exam: {
  pointsPerCorrect: string | number;
  pointsPerWrong: string | number;
  pointsPerBlank: string | number;
  voidPolicy: string;
}): string {
  const fmt = (raw: string | number) =>
    Number(raw).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const voidMap: Record<string, string> = {
    EXCLUDE_FROM_TOTAL: 'Anuladas excluídas',
    AWARD_ALL: 'Anuladas pontuam',
    CUSTOM_POINTS: 'Anuladas personalizadas',
  };
  return `+${fmt(exam.pointsPerCorrect)} / ${fmt(exam.pointsPerWrong)} / ${fmt(exam.pointsPerBlank)} · ${voidMap[exam.voidPolicy] ?? exam.voidPolicy}`;
}

export class HistoryService {
  private readonly auditRepo: AuditRepository;

  constructor(private readonly db: AppDatabase) {
    this.auditRepo = new AuditRepository(db);
  }

  private async loadEvaluatedContextsForExams(
    validUserId: string,
    examRows: Array<typeof exams.$inferSelect>,
    subjectFilterId?: string,
    prefetchedTaxonomyTree?: SubjectTreeDto[],
  ): Promise<{
    contexts: Array<EvaluatedExamContext & { version: number; examTotalQuestions: number }>;
    fullExamSummaries: Map<
      string,
      { totalQuestions: number; overallAccuracyPct: number | null; visualState: HistoryVisualState }
    >;
  }> {
    if (examRows.length === 0) {
      return { contexts: [], fullExamSummaries: new Map() };
    }

    const examIds = examRows.map((e) => e.id);

    const [taxonomyTree, qRows, weightRows, classifRows, evalRows] = await Promise.all([
      prefetchedTaxonomyTree
        ? Promise.resolve(prefetchedTaxonomyTree)
        : new TaxonomyService(this.db).getTaxonomyTree(validUserId, {
            includeInactive: true,
            includeCounts: false,
          }),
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
        .where(and(eq(examQuestions.userId, validUserId), inArray(examQuestions.examId, examIds)))
        .orderBy(asc(examQuestions.questionNumber)),
      this.db
        .select({
          examId: examSubjectWeights.examId,
          subjectId: examSubjectWeights.subjectId,
          weight: examSubjectWeights.weight,
        })
        .from(examSubjectWeights)
        .where(inArray(examSubjectWeights.examId, examIds)),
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
      this.db
        .select({
          examId: examEvaluations.examId,
          evaluatedAt: examEvaluations.evaluatedAt,
        })
        .from(examEvaluations)
        .where(
          and(eq(examEvaluations.userId, validUserId), inArray(examEvaluations.examId, examIds)),
        )
        .orderBy(desc(examEvaluations.evaluatedAt)),
    ]);

    const latestEvaluatedAtByExam = new Map<string, string>();
    for (const ev of evalRows) {
      if (!latestEvaluatedAtByExam.has(ev.examId)) {
        latestEvaluatedAtByExam.set(ev.examId, ev.evaluatedAt.toISOString());
      }
    }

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

    const allQuestionsByExam = new Map<string, typeof qRows>();
    for (const q of qRows) {
      const list = allQuestionsByExam.get(q.examId) ?? [];
      list.push(q);
      allQuestionsByExam.set(q.examId, list);
    }

    const contexts: Array<EvaluatedExamContext & { version: number; examTotalQuestions: number }> =
      [];
    const fullExamSummaries = new Map<
      string,
      { totalQuestions: number; overallAccuracyPct: number | null; visualState: HistoryVisualState }
    >();

    for (const examRow of examRows) {
      const rawAllQs = allQuestionsByExam.get(examRow.id) ?? [];
      const subjectWeightsMap = weightsByExam.get(examRow.id) ?? new Map<string, string>();

      const rule: ScoringRuleConfig = {
        pointsPerCorrect: examRow.pointsPerCorrect,
        pointsPerWrong: examRow.pointsPerWrong,
        pointsPerBlank: examRow.pointsPerBlank,
        voidPolicy: examRow.voidPolicy as VoidPolicy,
        allowNegativeScore: examRow.allowNegativeScore,
      };

      const buildInputs = (subset: typeof qRows): QuestionEvaluationInput[] =>
        subset.map((q) => {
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

      const fullEvaluated = evaluateExamQuestions(buildInputs(rawAllQs), rule, subjectWeightsMap);
      const fullVisualState = resolveHistoryVisualState(examRow.status, fullEvaluated.summary);
      fullExamSummaries.set(examRow.id, {
        totalQuestions: fullEvaluated.summary.totalQuestions,
        overallAccuracyPct: fullEvaluated.summary.overallAccuracyPct,
        visualState: fullVisualState,
      });

      const scopedQs = subjectFilterId
        ? rawAllQs.filter((q) => classifByQuestionId.get(q.id)?.subjectId === subjectFilterId)
        : rawAllQs;

      if (subjectFilterId && scopedQs.length === 0) {
        continue;
      }

      const evaluated = subjectFilterId
        ? evaluateExamQuestions(buildInputs(scopedQs), rule, subjectWeightsMap)
        : fullEvaluated;

      const scopedClassifs = scopedQs
        .map((q) => {
          const c = classifByQuestionId.get(q.id);
          if (!c) return null;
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
        evaluatedQuestions: evaluated.evaluatedWithInternals,
        classifications: scopedClassifs,
        taxonomyTree,
        allowNegativeScore: examRow.allowNegativeScore,
      });

      const isCompletedStatus = examRow.status === 'ANALYZED' || examRow.status === 'CORRECTED';
      const completedAt = isCompletedStatus
        ? (latestEvaluatedAtByExam.get(examRow.id) ?? null)
        : null;

      contexts.push({
        examId: examRow.id,
        examName: examRow.name,
        contestName: examRow.contestName,
        board: examRow.board,
        institution: examRow.institution,
        examYear: examRow.examYear,
        takenAt: examRow.takenAt,
        createdAtIso: examRow.createdAt.toISOString(),
        completedAt,
        originType: examRow.originType,
        evaluationMode: examRow.evaluationMode,
        examStatus: examRow.status,
        visualState: resolveHistoryVisualState(examRow.status, evaluated.summary),
        version: examRow.version,
        archivedAt: examRow.archivedAt ? examRow.archivedAt.toISOString() : null,
        scoringSignature: buildScoringSignature(examRow),
        weightsSignature: buildWeightsSignature(subjectWeightsMap, scopedQs),
        ruleLabel: formatExamRuleLabel(examRow),
        scoring: {
          pointsPerCorrect: Number(examRow.pointsPerCorrect),
          pointsPerWrong: Number(examRow.pointsPerWrong),
          pointsPerBlank: Number(examRow.pointsPerBlank),
          voidPolicy: examRow.voidPolicy as VoidPolicy,
          allowNegativeScore: examRow.allowNegativeScore,
        },
        examTotalQuestions: rawAllQs.length,
        summary: evaluated.summary,
        taxonomyRollup,
      });
    }

    return { contexts, fullExamSummaries };
  }

  /**
   * Consulta unificada leve para /provas: retorna a lista de provas e a serie de evolucao
   * em uma unica passagem pelo banco (sem duplicar queries e sem carregar taxonomyTree/enunciados).
   */
  async getProvasListAndEvolution(userId: string): Promise<{
    exams: ExamListItemAssessmentDto[];
    evolution: EvolutionSeriesDto;
  }> {
    const validUserId = assertValidUuid(userId, 'userId');

    const examRows = await this.db
      .select({
        id: exams.id,
        name: exams.name,
        contestName: exams.contestName,
        board: exams.board,
        institution: exams.institution,
        examYear: exams.examYear,
        takenAt: exams.takenAt,
        originType: exams.originType,
        evaluationMode: exams.evaluationMode,
        status: exams.status,
        expectedQuestionCount: exams.expectedQuestionCount,
        version: exams.version,
        pointsPerCorrect: exams.pointsPerCorrect,
        pointsPerWrong: exams.pointsPerWrong,
        pointsPerBlank: exams.pointsPerBlank,
        voidPolicy: exams.voidPolicy,
        allowNegativeScore: exams.allowNegativeScore,
        createdAt: exams.createdAt,
      })
      .from(exams)
      .where(and(eq(exams.userId, validUserId), isNull(exams.archivedAt)))
      .orderBy(desc(exams.takenAt), desc(exams.createdAt));

    if (examRows.length === 0) {
      return {
        exams: [],
        evolution: buildEvolutionSeries([]),
      };
    }

    const examIds = examRows.map((e) => e.id);

    const [qRows, weightRows, classifRows, evalRows] = await Promise.all([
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
        .where(and(eq(examQuestions.userId, validUserId), inArray(examQuestions.examId, examIds)))
        .orderBy(asc(examQuestions.questionNumber)),
      this.db
        .select({
          examId: examSubjectWeights.examId,
          subjectId: examSubjectWeights.subjectId,
          weight: examSubjectWeights.weight,
        })
        .from(examSubjectWeights)
        .where(inArray(examSubjectWeights.examId, examIds)),
      this.db
        .select({
          examQuestionId: questionClassifications.examQuestionId,
          subjectId: questionClassifications.subjectId,
        })
        .from(questionClassifications)
        .where(
          and(
            eq(questionClassifications.userId, validUserId),
            eq(questionClassifications.isPrimary, true),
          ),
        ),
      this.db
        .select({
          examId: examEvaluations.examId,
          evaluatedAt: examEvaluations.evaluatedAt,
        })
        .from(examEvaluations)
        .where(
          and(eq(examEvaluations.userId, validUserId), inArray(examEvaluations.examId, examIds)),
        )
        .orderBy(desc(examEvaluations.evaluatedAt)),
    ]);

    const latestEvaluatedAtByExam = new Map<string, string>();
    for (const ev of evalRows) {
      if (!latestEvaluatedAtByExam.has(ev.examId)) {
        latestEvaluatedAtByExam.set(ev.examId, ev.evaluatedAt.toISOString());
      }
    }

    const subjectByQuestionId = new Map<string, string>();
    for (const c of classifRows) {
      subjectByQuestionId.set(c.examQuestionId, c.subjectId);
    }

    const weightsByExam = new Map<string, Map<string, string>>();
    for (const w of weightRows) {
      const m = weightsByExam.get(w.examId) ?? new Map<string, string>();
      m.set(w.subjectId, w.weight);
      weightsByExam.set(w.examId, m);
    }

    const questionsByExam = new Map<string, typeof qRows>();
    for (const q of qRows) {
      const arr = questionsByExam.get(q.examId) ?? [];
      arr.push(q);
      questionsByExam.set(q.examId, arr);
    }

    const examItems: ExamListItemAssessmentDto[] = [];
    const evolutionContexts: EvaluatedExamContext[] = [];

    for (const examRow of examRows) {
      const rawQs = questionsByExam.get(examRow.id) ?? [];
      const subjectWeightsMap = weightsByExam.get(examRow.id) ?? new Map<string, string>();
      const rule: ScoringRuleConfig = {
        pointsPerCorrect: examRow.pointsPerCorrect,
        pointsPerWrong: examRow.pointsPerWrong,
        pointsPerBlank: examRow.pointsPerBlank,
        voidPolicy: examRow.voidPolicy as VoidPolicy,
        allowNegativeScore: examRow.allowNegativeScore,
      };

      const evalInputs: QuestionEvaluationInput[] = rawQs.map((q) => {
        const opts = extractOptions(q.questionType, q.optionsJson);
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
          subjectId: subjectByQuestionId.get(q.id) ?? null,
        };
      });

      const evaluated = evaluateExamQuestions(evalInputs, rule, subjectWeightsMap);
      const scoringDto: ExamScoringDto = {
        pointsPerCorrect: Number(examRow.pointsPerCorrect),
        pointsPerWrong: Number(examRow.pointsPerWrong),
        pointsPerBlank: Number(examRow.pointsPerBlank),
        voidPolicy: examRow.voidPolicy as VoidPolicy,
        allowNegativeScore: examRow.allowNegativeScore,
      };

      examItems.push({
        id: examRow.id,
        name: examRow.name,
        contestName: examRow.contestName,
        board: examRow.board,
        takenAt: examRow.takenAt,
        originType: examRow.originType,
        evaluationMode: examRow.evaluationMode,
        status: examRow.status,
        expectedQuestionCount: examRow.expectedQuestionCount,
        version: examRow.version,
        scoring: scoringDto,
        summary: evaluated.summary,
      });

      const isCompletedStatus = examRow.status === 'ANALYZED' || examRow.status === 'CORRECTED';
      evolutionContexts.push({
        examId: examRow.id,
        examName: examRow.name,
        contestName: examRow.contestName,
        board: examRow.board,
        institution: examRow.institution,
        examYear: examRow.examYear,
        takenAt: examRow.takenAt,
        createdAtIso: examRow.createdAt.toISOString(),
        completedAt: isCompletedStatus ? (latestEvaluatedAtByExam.get(examRow.id) ?? null) : null,
        originType: examRow.originType,
        evaluationMode: examRow.evaluationMode,
        examStatus: examRow.status,
        visualState: resolveHistoryVisualState(examRow.status, evaluated.summary),
        archivedAt: null,
        scoringSignature: buildScoringSignature(examRow),
        weightsSignature: buildWeightsSignature(subjectWeightsMap, rawQs),
        ruleLabel: formatExamRuleLabel(examRow),
        scoring: scoringDto,
        summary: evaluated.summary,
        taxonomyRollup: {
          subjects: [],
          unclassified: {
            questionIds: [],
            questionNumbers: [],
            summary: evaluated.summary,
          },
        },
      });
    }

    return {
      exams: examItems,
      evolution: buildEvolutionSeries(evolutionContexts),
    };
  }

  async getHistoryOverview(
    userId: string,
    rawFilters: Partial<HistoryFilterInput> = {},
    options?: { referenceDate?: Date },
  ): Promise<HistoryOverviewDto> {
    const validUserId = assertValidUuid(userId, 'userId');
    const parsedRes = historyFilterSchema.safeParse({
      q: rawFilters.q || undefined,
      period: rawFilters.period ?? 'ALL',
      dateFrom: rawFilters.dateFrom || undefined,
      dateTo: rawFilters.dateTo || undefined,
      contest: rawFilters.contest || undefined,
      board: rawFilters.board || undefined,
      institution: rawFilters.institution || undefined,
      examId: rawFilters.examId || undefined,
      originType: rawFilters.originType || undefined,
      subjectId: rawFilters.subjectId || undefined,
      status: rawFilters.status ?? 'ALL',
      minAccuracy: rawFilters.minAccuracy,
      maxAccuracy: rawFilters.maxAccuracy,
      includeArchived: rawFilters.includeArchived ?? false,
      sortBy: rawFilters.sortBy ?? 'RECENT_FIRST',
      page: rawFilters.page ?? 1,
      pageSize: rawFilters.pageSize ?? 10,
    });

    if (!parsedRes.success) {
      throw new HistoryError(
        'VALIDATION_ERROR',
        400,
        parsedRes.error.issues[0]?.message ?? 'Parâmetros de filtro inválidos.',
      );
    }

    const filters = parsedRes.data;

    const [allUserExams, taxonomyTree] = await Promise.all([
      this.db
        .select()
        .from(exams)
        .where(eq(exams.userId, validUserId))
        .orderBy(desc(exams.takenAt), desc(exams.createdAt)),
      new TaxonomyService(this.db).getTaxonomyTree(validUserId, {
        includeInactive: true,
        includeCounts: false,
      }),
    ]);

    const totalArchivedCount = allUserExams.filter((e) => e.archivedAt !== null).length;
    const totalNonArchivedCount = allUserExams.length - totalArchivedCount;

    const contestsSet = new Set<string>();
    const boardsSet = new Set<string>();
    const institutionsSet = new Set<string>();
    for (const ex of allUserExams) {
      if (!filters.includeArchived && ex.archivedAt !== null) continue;
      if (ex.contestName?.trim()) contestsSet.add(ex.contestName.trim());
      if (ex.board?.trim()) boardsSet.add(ex.board.trim());
      if (ex.institution?.trim()) institutionsSet.add(ex.institution.trim());
    }

    const availableFilters: HistoryAvailableFiltersDto = {
      contests: Array.from(contestsSet).sort((a, b) => a.localeCompare(b, 'pt-BR')),
      boards: Array.from(boardsSet).sort((a, b) => a.localeCompare(b, 'pt-BR')),
      institutions: Array.from(institutionsSet).sort((a, b) => a.localeCompare(b, 'pt-BR')),
      subjects: taxonomyTree.map((s) => ({ id: s.id, name: s.name })),
      exams: allUserExams
        .filter((e) => filters.includeArchived || e.archivedAt === null)
        .map((e) => ({ id: e.id, name: e.name, takenAt: e.takenAt })),
    };

    const window = resolveHistoryPeriodWindow(
      filters.period,
      filters.dateFrom,
      filters.dateTo,
      options?.referenceDate,
    );

    const { contexts: allLoadedContexts, fullExamSummaries } =
      await this.loadEvaluatedContextsForExams(
        validUserId,
        allUserExams,
        filters.subjectId,
        taxonomyTree,
      );

    // Lista leve de todas as provas selecionaveis para comparacao (mesmo fora da pagina atual)
    const selectableExams: HistorySelectableExamDto[] = allUserExams
      .filter((e) => filters.includeArchived || e.archivedAt === null)
      .map((e) => {
        const fullMeta = fullExamSummaries.get(e.id);
        return {
          examId: e.id,
          name: e.name,
          contestName: e.contestName,
          board: e.board,
          takenAt: e.takenAt,
          originType: e.originType,
          visualState: fullMeta?.visualState ?? 'RESULT_UNAVAILABLE',
          totalQuestions: fullMeta?.totalQuestions ?? 0,
          overallAccuracyPct: fullMeta?.overallAccuracyPct ?? null,
          ruleLabel: formatExamRuleLabel(e),
        };
      });

    // Aplica todos os filtros combinados de forma consistente
    const qNormalized = filters.q?.toLowerCase() ?? null;
    const filteredContexts = allLoadedContexts.filter((ctx) => {
      if (!filters.includeArchived && ctx.archivedAt !== null) return false;
      if (filters.examId && ctx.examId !== filters.examId) return false;
      if (filters.contest && ctx.contestName?.trim() !== filters.contest) return false;
      if (filters.board && ctx.board?.trim() !== filters.board) return false;
      if (filters.institution && ctx.institution?.trim() !== filters.institution) return false;
      if (filters.originType && ctx.originType !== filters.originType) return false;
      if (window.dateFrom && ctx.takenAt < window.dateFrom) return false;
      if (window.dateTo && ctx.takenAt > window.dateTo) return false;
      if (filters.status !== 'ALL' && ctx.visualState !== filters.status) return false;

      if (filters.minAccuracy !== undefined) {
        if (
          ctx.summary.overallAccuracyPct === null ||
          ctx.summary.overallAccuracyPct < filters.minAccuracy
        ) {
          return false;
        }
      }
      if (filters.maxAccuracy !== undefined) {
        if (
          ctx.summary.overallAccuracyPct === null ||
          ctx.summary.overallAccuracyPct > filters.maxAccuracy
        ) {
          return false;
        }
      }

      if (qNormalized) {
        const haystack = [ctx.examName, ctx.contestName, ctx.board, ctx.institution]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(qNormalized)) return false;
      }

      return true;
    });

    // Verifica comparabilidade de escala para ordenacao por pontuacao (§5.2 e §7.3)
    const ruleSigs = new Set(
      filteredContexts.map(
        (c) => `${c.scoringSignature}|${c.weightsSignature}|${c.summary.maxPossibleScore}`,
      ),
    );
    const isScoreSortComparable = filteredContexts.length <= 1 || ruleSigs.size === 1;
    const scoreSortNotice =
      filters.sortBy === 'HIGHEST_SCORE' && !isScoreSortComparable
        ? 'As avaliações filtradas possuem regras ou escalas máximas diferentes. Para evitar comparação enganosa de notas brutas incompatíveis, os registros foram ordenados pela razão relativa sobre a pontuação máxima de cada prova (filtre uma banca/escala única para comparar notas brutas diretamente).'
        : null;

    // Ordenacao real dos registros filtrados
    const sortedContexts = [...filteredContexts].sort((a, b) => {
      switch (filters.sortBy) {
        case 'RECENT_FIRST': {
          const d = b.takenAt.localeCompare(a.takenAt);
          return d !== 0 ? d : b.createdAtIso.localeCompare(a.createdAtIso);
        }
        case 'OLDEST_FIRST': {
          const d = a.takenAt.localeCompare(b.takenAt);
          return d !== 0 ? d : a.createdAtIso.localeCompare(b.createdAtIso);
        }
        case 'ALPHABETICAL':
          return a.examName.localeCompare(b.examName, 'pt-BR');
        case 'HIGHEST_ACCURACY': {
          const accA = a.summary.overallAccuracyPct ?? -1;
          const accB = b.summary.overallAccuracyPct ?? -1;
          if (accB !== accA) return accB - accA;
          return b.takenAt.localeCompare(a.takenAt);
        }
        case 'LOWEST_ACCURACY': {
          const accA = a.summary.overallAccuracyPct ?? 1000;
          const accB = b.summary.overallAccuracyPct ?? 1000;
          if (accA !== accB) return accA - accB;
          return b.takenAt.localeCompare(a.takenAt);
        }
        case 'MOST_QUESTIONS': {
          if (b.summary.totalQuestions !== a.summary.totalQuestions) {
            return b.summary.totalQuestions - a.summary.totalQuestions;
          }
          return b.takenAt.localeCompare(a.takenAt);
        }
        case 'HIGHEST_SCORE': {
          if (isScoreSortComparable) {
            if (b.summary.netScore !== a.summary.netScore) {
              return b.summary.netScore - a.summary.netScore;
            }
            return b.takenAt.localeCompare(a.takenAt);
          }
          const ratioA =
            a.summary.maxPossibleScore > 0
              ? a.summary.netScore / a.summary.maxPossibleScore
              : -Infinity;
          const ratioB =
            b.summary.maxPossibleScore > 0
              ? b.summary.netScore / b.summary.maxPossibleScore
              : -Infinity;
          if (ratioB !== ratioA) return ratioB - ratioA;
          return b.takenAt.localeCompare(a.takenAt);
        }
      }
    });

    const totalItems = sortedContexts.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / filters.pageSize));
    const safePage = Math.min(filters.page, totalPages);
    const startIdx = (safePage - 1) * filters.pageSize;
    const paginatedSlice = sortedContexts.slice(startIdx, startIdx + filters.pageSize);

    const items: HistoryListItemDto[] = paginatedSlice.map((ctx) => ({
      examId: ctx.examId,
      name: ctx.examName,
      contestName: ctx.contestName,
      board: ctx.board,
      institution: ctx.institution,
      examYear: ctx.examYear,
      takenAt: ctx.takenAt,
      completedAt: ctx.completedAt,
      originType: ctx.originType,
      evaluationMode: ctx.evaluationMode,
      examStatus: ctx.examStatus,
      visualState: ctx.visualState,
      version: ctx.version,
      archivedAt: ctx.archivedAt,
      ruleLabel: ctx.ruleLabel,
      scoring: ctx.scoring,
      examTotalQuestions: ctx.examTotalQuestions,
      summary: ctx.summary,
    }));

    const evolution = buildEvolutionSeries(filteredContexts);
    const recurringDifficulties = analyzeRecurringDifficulties(filteredContexts);

    return {
      engineVersion: ASSESSMENT_ENGINE_VERSION,
      generatedAt: new Date().toISOString(),
      hasAnyExams: allUserExams.length > 0,
      totalNonArchivedCount,
      totalArchivedCount,
      activeFilters: {
        q: filters.q ?? null,
        period: filters.period,
        dateFrom: window.dateFrom,
        dateTo: window.dateTo,
        contest: filters.contest ?? null,
        board: filters.board ?? null,
        institution: filters.institution ?? null,
        examId: filters.examId ?? null,
        originType: filters.originType ?? null,
        subjectId: filters.subjectId ?? null,
        status: filters.status,
        minAccuracy: filters.minAccuracy ?? null,
        maxAccuracy: filters.maxAccuracy ?? null,
        includeArchived: filters.includeArchived,
        sortBy: filters.sortBy,
      },
      availableFilters,
      selectableExams,
      pagination: {
        page: safePage,
        pageSize: filters.pageSize,
        totalItems,
        totalPages,
      },
      sorting: {
        sortBy: filters.sortBy,
        isScoreSortComparable,
        scoreSortNotice,
      },
      items,
      evolution,
      recurringDifficulties,
    };
  }

  async getHistoryExamDetail(userId: string, examId: string): Promise<HistoryExamDetailDto> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validExamId = assertValidUuid(examId, 'examId');

    const detail = await new AssessmentService(this.db).getExamAssessmentDetail(
      validUserId,
      validExamId,
    );

    const questionIds = detail.questions.map((q) => q.id);

    const [snapshotRows, auditRows] = await Promise.all([
      this.db
        .select()
        .from(examEvaluations)
        .where(
          and(eq(examEvaluations.userId, validUserId), eq(examEvaluations.examId, validExamId)),
        )
        .orderBy(desc(examEvaluations.evaluatedAt), desc(examEvaluations.examVersion)),
      this.db
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.userId, validUserId),
            questionIds.length > 0
              ? or(
                  and(eq(auditEvents.entityType, 'EXAM'), eq(auditEvents.entityId, validExamId)),
                  and(
                    eq(auditEvents.entityType, 'QUESTION'),
                    inArray(auditEvents.entityId, questionIds),
                  ),
                )
              : and(eq(auditEvents.entityType, 'EXAM'), eq(auditEvents.entityId, validExamId)),
          ),
        )
        .orderBy(desc(auditEvents.createdAt))
        .limit(100),
    ]);

    const snapshots: HistoricalEvaluationSnapshotDto[] = snapshotRows.map((row) => ({
      id: row.id,
      engineVersion: row.engineVersion,
      examVersion: row.examVersion,
      triggerReason: row.triggerReason,
      officialAnswersHash: row.officialAnswersHash,
      evaluatedAt: row.evaluatedAt.toISOString(),
      scoring: row.scoringSnapshotJson as ExamScoringDto,
      summary: row.summaryJson as AssessmentSummary,
      details: (row.detailsSnapshotJson as EvaluationSnapshotDetailsDto | null) ?? null,
    }));

    const isEvaluatedStatus =
      detail.exam.status === 'ANALYZED' || detail.exam.status === 'CORRECTED';
    const completedAt = isEvaluatedStatus ? (snapshots[0]?.evaluatedAt ?? null) : null;

    return {
      detail,
      completedAt,
      visualState: resolveHistoryVisualState(detail.exam.status, detail.summary),
      ruleLabel: formatExamRuleLabel({
        pointsPerCorrect: detail.exam.scoring.pointsPerCorrect,
        pointsPerWrong: detail.exam.scoring.pointsPerWrong,
        pointsPerBlank: detail.exam.scoring.pointsPerBlank,
        voidPolicy: detail.exam.scoring.voidPolicy,
      }),
      snapshots,
      auditTimeline: auditRows.map((a) => ({
        id: a.id,
        entityType: a.entityType,
        entityId: a.entityId,
        action: a.action,
        reason: a.reason,
        beforeJson: a.beforeJson,
        afterJson: a.afterJson,
        createdAt: a.createdAt.toISOString(),
      })),
    };
  }

  async compareExams(
    userId: string,
    rawExamIds: string[],
  ): Promise<{
    comparison: ExamComparisonDto;
    selectableExams: HistorySelectableExamDto[];
  }> {
    const validUserId = assertValidUuid(userId, 'userId');
    const parsed = compareExamsQuerySchema.safeParse({ examIds: rawExamIds });
    if (!parsed.success) {
      throw new HistoryError(
        'VALIDATION_ERROR',
        400,
        parsed.error.issues[0]?.message ?? 'Seleção de avaliações inválida para comparação.',
      );
    }

    const requestedIds = parsed.data.examIds;

    const [allUserExams, taxonomyTree] = await Promise.all([
      this.db
        .select()
        .from(exams)
        .where(eq(exams.userId, validUserId))
        .orderBy(desc(exams.takenAt), desc(exams.createdAt)),
      new TaxonomyService(this.db).getTaxonomyTree(validUserId, {
        includeInactive: true,
        includeCounts: false,
      }),
    ]);

    const examById = new Map(allUserExams.map((e) => [e.id, e]));
    for (const id of requestedIds) {
      if (!examById.has(id)) {
        throw new HistoryError(
          'NOT_FOUND',
          404,
          'Uma ou mais avaliações selecionadas não foram encontradas ou não pertencem a este usuário.',
        );
      }
    }

    const { contexts, fullExamSummaries } = await this.loadEvaluatedContextsForExams(
      validUserId,
      allUserExams,
    );

    const selectedSet = new Set(requestedIds);
    const selectedContexts = contexts.filter((c) => selectedSet.has(c.examId));

    const selectableExams: HistorySelectableExamDto[] = allUserExams
      .filter((e) => e.archivedAt === null || selectedSet.has(e.id))
      .map((e) => {
        const meta = fullExamSummaries.get(e.id);
        return {
          examId: e.id,
          name: e.name,
          contestName: e.contestName,
          board: e.board,
          takenAt: e.takenAt,
          originType: e.originType,
          visualState: meta?.visualState ?? 'RESULT_UNAVAILABLE',
          totalQuestions: meta?.totalQuestions ?? 0,
          overallAccuracyPct: meta?.overallAccuracyPct ?? null,
          ruleLabel: formatExamRuleLabel(e),
        };
      });

    const comparison = buildComparisonAnalysis(selectedContexts, taxonomyTree);

    return {
      comparison,
      selectableExams,
    };
  }

  async listSelectableExams(userId: string): Promise<HistorySelectableExamDto[]> {
    const validUserId = assertValidUuid(userId, 'userId');
    const allUserExams = await this.db
      .select()
      .from(exams)
      .where(eq(exams.userId, validUserId))
      .orderBy(desc(exams.takenAt), desc(exams.createdAt));

    const activeExams = allUserExams.filter((e) => e.archivedAt === null);
    const { fullExamSummaries } = await this.loadEvaluatedContextsForExams(
      validUserId,
      activeExams,
    );

    return activeExams.map((e) => {
      const meta = fullExamSummaries.get(e.id);
      return {
        examId: e.id,
        name: e.name,
        contestName: e.contestName,
        board: e.board,
        takenAt: e.takenAt,
        originType: e.originType,
        visualState: meta?.visualState ?? 'RESULT_UNAVAILABLE',
        totalQuestions: meta?.totalQuestions ?? 0,
        overallAccuracyPct: meta?.overallAccuracyPct ?? null,
        ruleLabel: formatExamRuleLabel(e),
      };
    });
  }

  async updateExamMetadata(
    userId: string,
    examId: string,
    rawInput: UpdateHistoryExamInput,
  ): Promise<{ examId: string; version: number; archivedAt: string | null }> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validExamId = assertValidUuid(examId, 'examId');

    const parsed = updateHistoryExamSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new HistoryError(
        'VALIDATION_ERROR',
        422,
        parsed.error.issues[0]?.message ?? 'Metadados inválidos.',
      );
    }
    const input = parsed.data;

    return withTransaction(this.db, async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${validUserId}))`);

      const [existing] = await tx
        .select()
        .from(exams)
        .where(and(eq(exams.id, validExamId), eq(exams.userId, validUserId)))
        .limit(1);

      if (!existing) {
        throw new HistoryError('NOT_FOUND', 404, 'Avaliação não encontrada.');
      }

      if (input.expectedVersion !== undefined && input.expectedVersion !== existing.version) {
        throw new HistoryError(
          'VERSION_CONFLICT',
          409,
          'Este registro foi alterado simultaneamente. Recarregue antes de salvar.',
        );
      }

      const nextArchivedAt =
        input.archived === undefined
          ? existing.archivedAt
          : input.archived
            ? (existing.archivedAt ?? new Date())
            : null;

      const nextVersion = existing.version + 1;

      const [updated] = await tx
        .update(exams)
        .set({
          name: input.name !== undefined ? input.name : existing.name,
          contestName:
            input.contestName !== undefined ? input.contestName || null : existing.contestName,
          board: input.board !== undefined ? input.board || null : existing.board,
          institution:
            input.institution !== undefined ? input.institution || null : existing.institution,
          examYear: input.examYear !== undefined ? input.examYear : existing.examYear,
          takenAt: input.takenAt !== undefined ? input.takenAt : existing.takenAt,
          originType: input.originType !== undefined ? input.originType : existing.originType,
          description:
            input.description !== undefined ? input.description || null : existing.description,
          archivedAt: nextArchivedAt,
          version: nextVersion,
          updatedAt: new Date(),
        })
        .where(and(eq(exams.id, validExamId), eq(exams.userId, validUserId)))
        .returning();

      if (!updated) {
        throw new HistoryError('INTERNAL_ERROR', 500, 'Falha ao atualizar registro histórico.');
      }

      const action =
        input.archived !== undefined
          ? input.archived
            ? 'EXAM_ARCHIVED'
            : 'EXAM_UNARCHIVED'
          : 'EXAM_METADATA_UPDATED';

      await this.auditRepo.record(
        validUserId,
        {
          entityType: 'EXAM',
          entityId: validExamId,
          action,
          beforeJson: {
            name: existing.name,
            contestName: existing.contestName,
            board: existing.board,
            institution: existing.institution,
            examYear: existing.examYear,
            takenAt: existing.takenAt,
            originType: existing.originType,
            archivedAt: existing.archivedAt ? existing.archivedAt.toISOString() : null,
          },
          afterJson: {
            name: updated.name,
            contestName: updated.contestName,
            board: updated.board,
            institution: updated.institution,
            examYear: updated.examYear,
            takenAt: updated.takenAt,
            originType: updated.originType,
            archivedAt: updated.archivedAt ? updated.archivedAt.toISOString() : null,
          },
        },
        tx,
      );

      return {
        examId: updated.id,
        version: updated.version,
        archivedAt: updated.archivedAt ? updated.archivedAt.toISOString() : null,
      };
    });
  }

  /**
   * Separa a prova cadastrada da avaliacao pessoal do usuario (§13.3):
   * limpa as respostas marcadas e os snapshots da tentativa pessoal sem apagar
   * a prova, as questoes, os gabaritos oficiais nem a taxonomia.
   */
  async resetPersonalEvaluation(
    userId: string,
    examId: string,
  ): Promise<{ examId: string; status: string; clearedSnapshotsCount: number }> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validExamId = assertValidUuid(examId, 'examId');

    return withTransaction(this.db, async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${validUserId}))`);

      const [existing] = await tx
        .select()
        .from(exams)
        .where(and(eq(exams.id, validExamId), eq(exams.userId, validUserId)))
        .limit(1);

      if (!existing) {
        throw new HistoryError('NOT_FOUND', 404, 'Avaliação não encontrada.');
      }

      const qRows = await tx
        .select({
          id: examQuestions.id,
          isVoid: examQuestions.isVoid,
          officialAnswer: examQuestions.officialAnswer,
        })
        .from(examQuestions)
        .where(and(eq(examQuestions.examId, validExamId), eq(examQuestions.userId, validUserId)));

      const hasMissingOfficial = qRows.some((q) => !q.isVoid && !q.officialAnswer);
      const nextStatus = qRows.length === 0 || hasMissingOfficial ? 'INCOMPLETE' : 'DRAFT';

      await tx
        .update(examQuestions)
        .set({
          answerState: 'MISSING',
          selectedAnswer: null,
          updatedAt: new Date(),
        })
        .where(and(eq(examQuestions.examId, validExamId), eq(examQuestions.userId, validUserId)));

      const removedSnapshots = await tx
        .delete(examEvaluations)
        .where(
          and(eq(examEvaluations.examId, validExamId), eq(examEvaluations.userId, validUserId)),
        )
        .returning({ id: examEvaluations.id });

      await tx
        .update(exams)
        .set({
          status: nextStatus,
          version: existing.version + 1,
          updatedAt: new Date(),
        })
        .where(and(eq(exams.id, validExamId), eq(exams.userId, validUserId)));

      await this.auditRepo.record(
        validUserId,
        {
          entityType: 'EXAM',
          entityId: validExamId,
          action: 'EXAM_PERSONAL_EVALUATION_RESET',
          beforeJson: {
            previousStatus: existing.status,
            snapshotsRemoved: removedSnapshots.length,
          },
          afterJson: {
            status: nextStatus,
            preservedQuestionsCount: qRows.length,
          },
        },
        tx,
      );

      return {
        examId: validExamId,
        status: nextStatus,
        clearedSnapshotsCount: removedSnapshots.length,
      };
    });
  }

  /**
   * Exclusao controlada de registro do usuario (§13.1):
   * verifica propriedade, exige confirmacao explicita, preserva integralmente
   * a taxonomia compartilhada (`subjects` e `topic_nodes`) e registra auditoria.
   */
  async deleteExam(
    userId: string,
    examId: string,
    rawInput: unknown,
  ): Promise<{
    deletedExamId: string;
    deletedQuestionsCount: number;
    deletedSnapshotsCount: number;
  }> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validExamId = assertValidUuid(examId, 'examId');

    const parsed = deleteHistoryExamSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new HistoryError(
        'VALIDATION_ERROR',
        422,
        parsed.error.issues[0]?.message ?? 'Confirmação explícita é obrigatória para excluir.',
      );
    }

    return withTransaction(this.db, async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${validUserId}))`);

      const [existing] = await tx
        .select()
        .from(exams)
        .where(and(eq(exams.id, validExamId), eq(exams.userId, validUserId)))
        .limit(1);

      if (!existing) {
        throw new HistoryError('NOT_FOUND', 404, 'Avaliação não encontrada.');
      }

      const [qCountRows, snapCountRows] = await Promise.all([
        tx
          .select({ id: examQuestions.id })
          .from(examQuestions)
          .where(and(eq(examQuestions.examId, validExamId), eq(examQuestions.userId, validUserId))),
        tx
          .select({ id: examEvaluations.id })
          .from(examEvaluations)
          .where(
            and(eq(examEvaluations.examId, validExamId), eq(examEvaluations.userId, validUserId)),
          ),
      ]);

      await tx.delete(exams).where(and(eq(exams.id, validExamId), eq(exams.userId, validUserId)));

      await this.auditRepo.record(
        validUserId,
        {
          entityType: 'EXAM',
          entityId: validExamId,
          action: 'DELETE_EXAM',
          beforeJson: {
            name: existing.name,
            contestName: existing.contestName,
            board: existing.board,
            takenAt: existing.takenAt,
            deletedQuestionsCount: qCountRows.length,
            deletedSnapshotsCount: snapCountRows.length,
          },
        },
        tx,
      );

      return {
        deletedExamId: validExamId,
        deletedQuestionsCount: qCountRows.length,
        deletedSnapshotsCount: snapCountRows.length,
      };
    });
  }
}
