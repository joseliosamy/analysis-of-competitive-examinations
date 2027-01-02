import 'server-only';
import { createHash } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { AuditRepository } from '@/server/audit/repository';
import { type AppDatabase, withTransaction } from '@/server/db';
import {
  examEvaluations,
  examQuestions,
  exams,
  examSubjectWeights,
  type QuestionOptionItem,
  questionClassifications,
} from '@/server/db/schema';
import { assertValidUuid } from '@/server/repositories/base';
import type { SubjectTreeDto, TopicNodeTreeDto } from '@/modules/taxonomy/normalize';
import { TaxonomyService } from '@/modules/taxonomy/service';
import {
  ASSESSMENT_ENGINE_VERSION,
  type AssessmentSummary,
  evaluateExamQuestions,
  normalizeQuestionAnswer,
  type QuestionEvaluationInput,
  type QuestionOutcome,
  type QuestionType,
  type ScoringRuleConfig,
  type UserAnswerState,
  validateScoringConfiguration,
  type VoidPolicy,
} from './engine';
import { AssessmentError } from './errors';
import { buildTaxonomyPerformanceRollup, type TaxonomyPerformanceRollup } from './rollup';
import {
  type SaveQuestionAnswerInput,
  saveQuestionAnswerSchema,
  type UpdateExamScoringInput,
  updateExamScoringSchema,
  type UpdateQuestionOfficialKeyInput,
  updateQuestionOfficialKeySchema,
} from './schemas';

export interface ExamScoringDto {
  pointsPerCorrect: number;
  pointsPerWrong: number;
  pointsPerBlank: number;
  voidPolicy: VoidPolicy;
  allowNegativeScore: boolean;
}

export interface ExamListItemAssessmentDto {
  id: string;
  name: string;
  contestName: string | null;
  board: string | null;
  takenAt: string;
  originType: string;
  evaluationMode: string;
  status: string;
  expectedQuestionCount: number | null;
  version: number;
  scoring: ExamScoringDto;
  summary: AssessmentSummary;
}

export interface ExamQuestionAssessmentItemDto {
  id: string;
  questionNumber: number;
  questionType: QuestionType;
  statement: string | null;
  complementaryContent: string | null;
  comment: string | null;
  options: QuestionOptionItem[];
  answerState: UserAnswerState;
  selectedAnswer: string | null;
  officialAnswer: string | null;
  isVoid: boolean;
  voidCustomPoints: number | null;
  weight: number;
  needsReview: boolean;
  reviewReason: string | null;
  version: number;
  classification: {
    subjectId: string;
    topicNodeId: string | null;
    fullPath: string;
  } | null;
  evaluation: {
    outcome: QuestionOutcome;
    awardedPoints: number;
    awardedPointsExact: string;
    maxPoints: number;
    pendingReason: string | null;
  };
}

export interface EvaluationSnapshotMetaDto {
  id: string;
  engineVersion: string;
  examVersion: number;
  triggerReason: string;
  officialAnswersHash: string;
  evaluatedAt: string;
}

export interface EvaluationSnapshotQuestionItemDto {
  questionId: string;
  questionNumber: number;
  answerState: UserAnswerState;
  selectedAnswer: string | null;
  officialAnswer: string | null;
  isVoid: boolean;
  voidCustomPoints: number | null;
  weight: number;
  outcome: QuestionOutcome;
  awardedPoints: number;
  maxPoints: number;
  classification: {
    subjectId: string;
    topicNodeId: string | null;
    fullPathAtEvaluation: string;
  } | null;
}

export interface EvaluationSnapshotDetailsDto {
  questions: EvaluationSnapshotQuestionItemDto[];
}

export interface ExamScoringValidationDto {
  confirmed: boolean;
  status: 'CONFIRMED' | 'PENDING_DISCOVERY' | 'UNCONFIRMED';
  reason: string | null;
  note: string | null;
}

export interface ExamClassificationProgressDto {
  total: number;
  withSubject: number;
  withTopic: number;
  pending: number;
  status: 'COMPLETE' | 'IN_PROGRESS' | 'RETRY_NEEDED';
}

export interface ExamAssessmentDetailDto {
  exam: {
    id: string;
    name: string;
    contestName: string | null;
    board: string | null;
    institution: string | null;
    examYear: number | null;
    takenAt: string;
    originalExamDate?: string | null;
    bookletVersion?: string | null;
    choicesCount?: number | null;
    description: string | null;
    expectedQuestionCount: number | null;
    originType: string;
    evaluationMode: string;
    status: string;
    version: number;
    archivedAt: string | null;
    scoring: ExamScoringDto;
  };
  scoringValidation?: ExamScoringValidationDto;
  classificationProgress?: ExamClassificationProgressDto | null;
  engineVersion: string;
  officialAnswersHash: string;
  lastSnapshot: EvaluationSnapshotMetaDto | null;
  summary: AssessmentSummary;
  questions: ExamQuestionAssessmentItemDto[];
  taxonomyRollup: TaxonomyPerformanceRollup;
}

function computeOfficialAnswersHash(
  questions: Array<{
    questionNumber: number;
    officialAnswer: string | null;
    isVoid: boolean;
    voidCustomPoints: string | null;
    weight: string;
  }>,
): string {
  const canonical = [...questions]
    .sort((a, b) => a.questionNumber - b.questionNumber)
    .map((q) => ({
      n: q.questionNumber,
      oa: q.officialAnswer,
      v: q.isVoid,
      vc: q.voidCustomPoints,
      w: q.weight,
    }));
  return createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex');
}

function extractOptionsForQuestion(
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

function buildTaxonomyPathIndex(tree: SubjectTreeDto[]): {
  subjectPathById: Map<string, string>;
  topicPathById: Map<string, string>;
} {
  const subjectPathById = new Map<string, string>();
  const topicPathById = new Map<string, string>();

  function walk(nodes: TopicNodeTreeDto[], prefix: string) {
    for (const node of nodes) {
      const path = `${prefix} > ${node.name}`;
      topicPathById.set(node.id, path);
      walk(node.children, path);
    }
  }

  for (const subject of tree) {
    subjectPathById.set(subject.id, subject.name);
    walk(subject.children, subject.name);
  }

  return { subjectPathById, topicPathById };
}

export class AssessmentService {
  private readonly auditRepo: AuditRepository;

  constructor(private readonly db: AppDatabase) {
    this.auditRepo = new AuditRepository(db);
  }

  async listUserExamsWithSummary(userId: string): Promise<ExamListItemAssessmentDto[]> {
    const validUserId = assertValidUuid(userId, 'userId');

    const examRows = await this.db
      .select({
        id: exams.id,
        name: exams.name,
        contestName: exams.contestName,
        board: exams.board,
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
      })
      .from(exams)
      .where(and(eq(exams.userId, validUserId), isNull(exams.archivedAt)))
      .orderBy(desc(exams.takenAt), desc(exams.createdAt));

    if (examRows.length === 0) {
      return [];
    }

    const examIds = examRows.map((e) => e.id);

    const [allQuestions, allWeights, allPrimaryClassifs] = await Promise.all([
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
    ]);

    const subjectByQuestionId = new Map<string, string>();
    for (const c of allPrimaryClassifs) {
      subjectByQuestionId.set(c.examQuestionId, c.subjectId);
    }

    const weightsByExam = new Map<string, Map<string, string>>();
    for (const w of allWeights) {
      const m = weightsByExam.get(w.examId) ?? new Map<string, string>();
      m.set(w.subjectId, w.weight);
      weightsByExam.set(w.examId, m);
    }

    const questionsByExam = new Map<string, typeof allQuestions>();
    for (const q of allQuestions) {
      const arr = questionsByExam.get(q.examId) ?? [];
      arr.push(q);
      questionsByExam.set(q.examId, arr);
    }

    return examRows.map((examRow) => {
      const qRows = questionsByExam.get(examRow.id) ?? [];
      const rule: ScoringRuleConfig = {
        pointsPerCorrect: examRow.pointsPerCorrect,
        pointsPerWrong: examRow.pointsPerWrong,
        pointsPerBlank: examRow.pointsPerBlank,
        voidPolicy: examRow.voidPolicy as VoidPolicy,
        allowNegativeScore: examRow.allowNegativeScore,
      };

      const evalInputs: QuestionEvaluationInput[] = qRows.map((q) => {
        const opts = extractOptionsForQuestion(q.questionType, q.optionsJson);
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

      const evaluated = evaluateExamQuestions(
        evalInputs,
        rule,
        weightsByExam.get(examRow.id) ?? new Map(),
      );

      return {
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
        scoring: {
          pointsPerCorrect: Number(examRow.pointsPerCorrect),
          pointsPerWrong: Number(examRow.pointsPerWrong),
          pointsPerBlank: Number(examRow.pointsPerBlank),
          voidPolicy: examRow.voidPolicy as VoidPolicy,
          allowNegativeScore: examRow.allowNegativeScore,
        },
        summary: evaluated.summary,
      };
    });
  }

  async getExamSummaryOnly(
    userId: string,
    examId: string,
  ): Promise<{
    exam: {
      id: string;
      name: string;
      contestName: string | null;
      board: string | null;
      originType: string;
    };
    summary: AssessmentSummary;
  }> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validExamId = assertValidUuid(examId, 'examId');

    const [examRows, qRows, weightRows, classifRows] = await Promise.all([
      this.db
        .select({
          id: exams.id,
          name: exams.name,
          contestName: exams.contestName,
          board: exams.board,
          originType: exams.originType,
          pointsPerCorrect: exams.pointsPerCorrect,
          pointsPerWrong: exams.pointsPerWrong,
          pointsPerBlank: exams.pointsPerBlank,
          voidPolicy: exams.voidPolicy,
          allowNegativeScore: exams.allowNegativeScore,
        })
        .from(exams)
        .where(and(eq(exams.id, validExamId), eq(exams.userId, validUserId)))
        .limit(1),
      this.db
        .select({
          id: examQuestions.id,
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
        .where(and(eq(examQuestions.examId, validExamId), eq(examQuestions.userId, validUserId)))
        .orderBy(asc(examQuestions.questionNumber)),
      this.db
        .select({
          subjectId: examSubjectWeights.subjectId,
          weight: examSubjectWeights.weight,
        })
        .from(examSubjectWeights)
        .where(eq(examSubjectWeights.examId, validExamId)),
      this.db
        .select({
          examQuestionId: questionClassifications.examQuestionId,
          subjectId: questionClassifications.subjectId,
        })
        .from(questionClassifications)
        .innerJoin(examQuestions, eq(examQuestions.id, questionClassifications.examQuestionId))
        .where(
          and(
            eq(examQuestions.examId, validExamId),
            eq(examQuestions.userId, validUserId),
            eq(questionClassifications.userId, validUserId),
            eq(questionClassifications.isPrimary, true),
          ),
        ),
    ]);

    const examRow = examRows[0];
    if (!examRow) {
      throw new AssessmentError('NOT_FOUND', 404, 'Prova não encontrada.');
    }

    const subjectByQuestionId = new Map<string, string>();
    for (const c of classifRows) {
      subjectByQuestionId.set(c.examQuestionId, c.subjectId);
    }

    const subjectWeightsMap = new Map<string, string>();
    for (const w of weightRows) {
      subjectWeightsMap.set(w.subjectId, w.weight);
    }

    const rule: ScoringRuleConfig = {
      pointsPerCorrect: examRow.pointsPerCorrect,
      pointsPerWrong: examRow.pointsPerWrong,
      pointsPerBlank: examRow.pointsPerBlank,
      voidPolicy: examRow.voidPolicy as VoidPolicy,
      allowNegativeScore: examRow.allowNegativeScore,
    };

    const evalInputs: QuestionEvaluationInput[] = qRows.map((q) => {
      const opts = extractOptionsForQuestion(q.questionType, q.optionsJson);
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

    return {
      exam: {
        id: examRow.id,
        name: examRow.name,
        contestName: examRow.contestName,
        board: examRow.board,
        originType: examRow.originType,
      },
      summary: evaluated.summary,
    };
  }

  private async assembleDetailFromConn(
    conn: AppDatabase,
    validUserId: string,
    validExamId: string,
    prefetchedExamRow?: typeof exams.$inferSelect,
  ): Promise<ExamAssessmentDetailDto> {
    const examRow =
      prefetchedExamRow ??
      (
        await conn
          .select()
          .from(exams)
          .where(and(eq(exams.id, validExamId), eq(exams.userId, validUserId)))
          .limit(1)
      )[0];

    if (!examRow) {
      throw new AssessmentError('NOT_FOUND', 404, 'Prova não encontrada.');
    }

    const [qRows, weightRows, classifRows, taxonomyTree, snapshotRows] = await Promise.all([
      conn
        .select()
        .from(examQuestions)
        .where(and(eq(examQuestions.examId, validExamId), eq(examQuestions.userId, validUserId)))
        .orderBy(asc(examQuestions.questionNumber)),
      conn
        .select({
          subjectId: examSubjectWeights.subjectId,
          weight: examSubjectWeights.weight,
        })
        .from(examSubjectWeights)
        .where(eq(examSubjectWeights.examId, validExamId)),
      conn
        .select({
          examQuestionId: questionClassifications.examQuestionId,
          subjectId: questionClassifications.subjectId,
          topicNodeId: questionClassifications.topicNodeId,
        })
        .from(questionClassifications)
        .innerJoin(examQuestions, eq(examQuestions.id, questionClassifications.examQuestionId))
        .where(
          and(
            eq(examQuestions.examId, validExamId),
            eq(examQuestions.userId, validUserId),
            eq(questionClassifications.userId, validUserId),
            eq(questionClassifications.isPrimary, true),
          ),
        ),
      new TaxonomyService(conn).getTaxonomyTree(validUserId, {
        includeInactive: true,
        includeCounts: false,
      }),
      conn
        .select({
          id: examEvaluations.id,
          engineVersion: examEvaluations.engineVersion,
          examVersion: examEvaluations.examVersion,
          triggerReason: examEvaluations.triggerReason,
          officialAnswersHash: examEvaluations.officialAnswersHash,
          evaluatedAt: examEvaluations.evaluatedAt,
          detailsSnapshotJson: examEvaluations.detailsSnapshotJson,
        })
        .from(examEvaluations)
        .where(
          and(eq(examEvaluations.examId, validExamId), eq(examEvaluations.userId, validUserId)),
        )
        .orderBy(desc(examEvaluations.evaluatedAt))
        .limit(1),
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

    const subjectWeightsMap = new Map<string, string>();
    for (const w of weightRows) {
      subjectWeightsMap.set(w.subjectId, w.weight);
    }

    const rule: ScoringRuleConfig = {
      pointsPerCorrect: examRow.pointsPerCorrect,
      pointsPerWrong: examRow.pointsPerWrong,
      pointsPerBlank: examRow.pointsPerBlank,
      voidPolicy: examRow.voidPolicy as VoidPolicy,
      allowNegativeScore: examRow.allowNegativeScore,
    };

    const evalInputs: QuestionEvaluationInput[] = qRows.map((q) => {
      const opts = extractOptionsForQuestion(q.questionType, q.optionsJson);
      const classif = classifByQuestionId.get(q.id);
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
        subjectId: classif?.subjectId ?? null,
        topicNodeId: classif?.topicNodeId ?? null,
      };
    });

    const evaluated = evaluateExamQuestions(evalInputs, rule, subjectWeightsMap);
    const evalByQuestionId = new Map(
      evaluated.questions.map((eqItem) => [eqItem.questionId, eqItem]),
    );

    const rollup = buildTaxonomyPerformanceRollup({
      evaluatedQuestions: evaluated.evaluatedWithInternals,
      classifications: classifRows.map((c) => ({
        questionId: c.examQuestionId,
        subjectId: c.subjectId,
        topicNodeId: c.topicNodeId,
      })),
      taxonomyTree,
      allowNegativeScore: examRow.allowNegativeScore,
    });

    const { subjectPathById, topicPathById } = buildTaxonomyPathIndex(taxonomyTree);
    const officialAnswersHash = computeOfficialAnswersHash(qRows);
    const latestSnap = snapshotRows[0] ?? null;
    const snapDetails = ((latestSnap?.detailsSnapshotJson ?? {}) as Record<string, unknown>) || {};
    const ruleConfirmed = snapDetails.ruleConfirmed !== false;
    const rawRuleStatus = snapDetails.ruleResolutionStatus;
    const scoringValidation: ExamScoringValidationDto = {
      confirmed: ruleConfirmed,
      status: ruleConfirmed
        ? 'CONFIRMED'
        : rawRuleStatus === 'PENDING_DISCOVERY'
          ? 'PENDING_DISCOVERY'
          : 'UNCONFIRMED',
      reason:
        typeof snapDetails.rulePendingReason === 'string' ? snapDetails.rulePendingReason : null,
      note: typeof snapDetails.note === 'string' ? snapDetails.note : null,
    };

    const withSubjectCount = classifRows.length;
    const withTopicCount = classifRows.filter((c) => Boolean(c.topicNodeId)).length;
    const pendingTopicsCount = Math.max(0, qRows.length - withTopicCount);
    const rawClassifProgress = snapDetails.classificationProgress as
      Partial<ExamClassificationProgressDto> | undefined;
    const classificationProgress: ExamClassificationProgressDto | null = rawClassifProgress
      ? {
          total: qRows.length,
          withSubject: withSubjectCount,
          withTopic: withTopicCount,
          pending: pendingTopicsCount,
          status:
            pendingTopicsCount === 0 && qRows.length > 0
              ? 'COMPLETE'
              : rawClassifProgress.status === 'RETRY_NEEDED'
                ? 'RETRY_NEEDED'
                : 'IN_PROGRESS',
        }
      : null;

    const questionDtos: ExamQuestionAssessmentItemDto[] = qRows.map((q) => {
      const opts = extractOptionsForQuestion(q.questionType, q.optionsJson);
      const classif = classifByQuestionId.get(q.id) ?? null;
      const ev = evalByQuestionId.get(q.id)!;
      const addInfo = (q.additionalInfo ?? {}) as Record<string, unknown>;

      let fullPath: string | null = null;
      if (classif) {
        if (classif.topicNodeId && topicPathById.has(classif.topicNodeId)) {
          fullPath = topicPathById.get(classif.topicNodeId) ?? null;
        } else if (subjectPathById.has(classif.subjectId)) {
          fullPath = subjectPathById.get(classif.subjectId) ?? null;
        }
      }

      return {
        id: q.id,
        questionNumber: q.questionNumber,
        questionType: q.questionType as QuestionType,
        statement: q.statement,
        complementaryContent:
          typeof addInfo.complementaryContent === 'string' ? addInfo.complementaryContent : null,
        comment: typeof addInfo.comment === 'string' ? addInfo.comment : null,
        options: opts,
        answerState: q.answerState as UserAnswerState,
        selectedAnswer: q.selectedAnswer,
        officialAnswer: q.officialAnswer,
        isVoid: q.isVoid,
        voidCustomPoints: q.voidCustomPoints != null ? Number(q.voidCustomPoints) : null,
        weight: Number(q.weight),
        needsReview: q.needsReview,
        reviewReason: q.reviewReason,
        version: q.version,
        classification:
          classif && fullPath
            ? {
                subjectId: classif.subjectId,
                topicNodeId: classif.topicNodeId,
                fullPath,
              }
            : null,
        evaluation: {
          outcome: ev.outcome,
          awardedPoints: ev.awardedPoints,
          awardedPointsExact: ev.awardedPointsExact,
          maxPoints: ev.maxPoints,
          pendingReason: ev.pendingReason,
        },
      };
    });

    return {
      exam: {
        id: examRow.id,
        name: examRow.name,
        contestName: examRow.contestName,
        board: examRow.board,
        institution: examRow.institution,
        examYear: examRow.examYear,
        takenAt: examRow.takenAt,
        originalExamDate:
          typeof snapDetails.originalExamDate === 'string' ? snapDetails.originalExamDate : null,
        bookletVersion:
          typeof snapDetails.bookletVersion === 'string' ? snapDetails.bookletVersion : null,
        choicesCount:
          typeof snapDetails.choicesCount === 'number' ? snapDetails.choicesCount : null,
        description: examRow.description,
        expectedQuestionCount: examRow.expectedQuestionCount,
        originType: examRow.originType,
        evaluationMode: examRow.evaluationMode,
        status: examRow.status,
        version: examRow.version,
        archivedAt: examRow.archivedAt ? examRow.archivedAt.toISOString() : null,
        scoring: {
          pointsPerCorrect: Number(examRow.pointsPerCorrect),
          pointsPerWrong: Number(examRow.pointsPerWrong),
          pointsPerBlank: Number(examRow.pointsPerBlank),
          voidPolicy: examRow.voidPolicy as VoidPolicy,
          allowNegativeScore: examRow.allowNegativeScore,
        },
      },
      scoringValidation,
      classificationProgress,
      engineVersion: ASSESSMENT_ENGINE_VERSION,
      officialAnswersHash,
      lastSnapshot: latestSnap
        ? {
            id: latestSnap.id,
            engineVersion: latestSnap.engineVersion,
            examVersion: latestSnap.examVersion,
            triggerReason: latestSnap.triggerReason,
            officialAnswersHash: latestSnap.officialAnswersHash,
            evaluatedAt: latestSnap.evaluatedAt.toISOString(),
          }
        : null,
      summary: evaluated.summary,
      questions: questionDtos,
      taxonomyRollup: rollup,
    };
  }

  async getExamAssessmentDetail(userId: string, examId: string): Promise<ExamAssessmentDetailDto> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validExamId = assertValidUuid(examId, 'examId');
    return this.assembleDetailFromConn(this.db, validUserId, validExamId);
  }

  private async recordEvaluationSnapshotInTx(
    tx: AppDatabase,
    userId: string,
    detail: ExamAssessmentDetailDto,
    triggerReason: string,
  ): Promise<EvaluationSnapshotMetaDto> {
    const ruleConfirmedAfter =
      triggerReason === 'SCORING_RULE_UPDATED'
        ? true
        : (detail.scoringValidation?.confirmed ?? true);

    const detailsSnapshot = {
      questions: detail.questions.map((q) => ({
        questionId: q.id,
        questionNumber: q.questionNumber,
        answerState: q.answerState,
        selectedAnswer: q.selectedAnswer,
        officialAnswer: q.officialAnswer,
        isVoid: q.isVoid,
        voidCustomPoints: q.voidCustomPoints,
        weight: q.weight,
        outcome: q.evaluation.outcome,
        awardedPoints: q.evaluation.awardedPoints,
        maxPoints: q.evaluation.maxPoints,
        classification: q.classification
          ? {
              subjectId: q.classification.subjectId,
              topicNodeId: q.classification.topicNodeId,
              fullPathAtEvaluation: q.classification.fullPath,
            }
          : null,
      })),
      ruleConfirmed: ruleConfirmedAfter,
      ruleResolutionStatus: ruleConfirmedAfter
        ? 'CONFIRMED'
        : (detail.scoringValidation?.status ?? 'UNCONFIRMED'),
      rulePendingReason: ruleConfirmedAfter ? null : (detail.scoringValidation?.reason ?? null),
      note: detail.scoringValidation?.note ?? null,
      originalExamDate: detail.exam.originalExamDate ?? null,
      bookletVersion: detail.exam.bookletVersion ?? null,
      choicesCount: detail.exam.choicesCount ?? null,
      classificationProgress: detail.classificationProgress ?? null,
    };

    const [inserted] = await tx
      .insert(examEvaluations)
      .values({
        userId,
        examId: detail.exam.id,
        engineVersion: ASSESSMENT_ENGINE_VERSION,
        examVersion: detail.exam.version,
        triggerReason,
        officialAnswersHash: detail.officialAnswersHash,
        scoringSnapshotJson: detail.exam.scoring,
        summaryJson: detail.summary,
        detailsSnapshotJson: detailsSnapshot,
      })
      .returning();

    if (!inserted) {
      throw new AssessmentError('INTERNAL_ERROR', 500, 'Falha ao persistir snapshot de avaliação.');
    }

    return {
      id: inserted.id,
      engineVersion: inserted.engineVersion,
      examVersion: inserted.examVersion,
      triggerReason: inserted.triggerReason,
      officialAnswersHash: inserted.officialAnswersHash,
      evaluatedAt: inserted.evaluatedAt.toISOString(),
    };
  }

  async saveQuestionAnswer(
    userId: string,
    examId: string,
    questionId: string,
    rawInput: SaveQuestionAnswerInput,
  ): Promise<{
    question: ExamQuestionAssessmentItemDto;
    examStatus: string;
    summary: AssessmentSummary;
    taxonomyRollup: TaxonomyPerformanceRollup;
    lastSnapshot: EvaluationSnapshotMetaDto | null;
  }> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validExamId = assertValidUuid(examId, 'examId');
    const validQuestionId = assertValidUuid(questionId, 'questionId');

    const parsed = saveQuestionAnswerSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new AssessmentError(
        'VALIDATION_ERROR',
        422,
        parsed.error.issues[0]?.message ?? 'Dados de resposta inválidos.',
      );
    }
    const input = parsed.data;

    return withTransaction(this.db, async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${validUserId}))`);

      const [[examRow], [qRow]] = await Promise.all([
        tx
          .select()
          .from(exams)
          .where(and(eq(exams.id, validExamId), eq(exams.userId, validUserId)))
          .limit(1),
        tx
          .select({
            id: examQuestions.id,
            questionType: examQuestions.questionType,
            optionsJson: examQuestions.optionsJson,
            answerState: examQuestions.answerState,
            selectedAnswer: examQuestions.selectedAnswer,
            version: examQuestions.version,
          })
          .from(examQuestions)
          .where(
            and(
              eq(examQuestions.id, validQuestionId),
              eq(examQuestions.examId, validExamId),
              eq(examQuestions.userId, validUserId),
            ),
          )
          .limit(1),
      ]);

      if (!examRow) {
        throw new AssessmentError('NOT_FOUND', 404, 'Prova não encontrada.');
      }

      if (!qRow) {
        throw new AssessmentError('NOT_FOUND', 404, 'Questão não encontrada nesta prova.');
      }

      if (input.expectedVersion !== undefined && input.expectedVersion !== qRow.version) {
        throw new AssessmentError(
          'VERSION_CONFLICT',
          409,
          'Esta questão foi atualizada por outra requisição. Recarregue antes de salvar.',
          { currentVersion: qRow.version, expectedVersion: input.expectedVersion },
        );
      }

      const options = extractOptionsForQuestion(qRow.questionType, qRow.optionsJson);
      const validKeys = new Set(options.map((o) => o.key.trim().toUpperCase()));
      let normalizedSelected: string | null = null;

      if (input.answerState === 'ANSWERED') {
        normalizedSelected = normalizeQuestionAnswer(
          input.selectedAnswer,
          qRow.questionType as QuestionType,
        );
        if (!normalizedSelected || (validKeys.size > 0 && !validKeys.has(normalizedSelected))) {
          throw new AssessmentError(
            'INVALID_ANSWER_OPTION',
            422,
            `A alternativa "${String(input.selectedAnswer ?? '')}" não pertence às opções válidas desta questão (${Array.from(validKeys).join(', ')}).`,
          );
        }
      }

      const now = new Date();
      // Se a prova ja havia sido analisada, marca como CORRECTED (BR-020)
      const wasEvaluated = examRow.status === 'ANALYZED' || examRow.status === 'CORRECTED';
      const nextExamRow: typeof exams.$inferSelect =
        examRow.status === 'ANALYZED'
          ? {
              ...examRow,
              status: 'CORRECTED',
              version: examRow.version + 1,
              updatedAt: now,
            }
          : examRow;

      // Atualiza resposta, eventual status da prova e trilha de auditoria em paralelo
      const writeOps: Array<Promise<unknown>> = [
        tx
          .update(examQuestions)
          .set({
            answerState: input.answerState,
            selectedAnswer: normalizedSelected,
            version: qRow.version + 1,
            updatedAt: now,
          })
          .where(and(eq(examQuestions.id, validQuestionId), eq(examQuestions.userId, validUserId))),
        this.auditRepo.record(
          validUserId,
          {
            entityType: 'QUESTION',
            entityId: validQuestionId,
            action: 'QUESTION_ANSWER_UPDATED',
            beforeJson: {
              answerState: qRow.answerState,
              selectedAnswer: qRow.selectedAnswer,
              version: qRow.version,
            },
            afterJson: {
              answerState: input.answerState,
              selectedAnswer: normalizedSelected,
              version: qRow.version + 1,
            },
          },
          tx,
        ),
      ];

      if (examRow.status === 'ANALYZED') {
        writeOps.push(
          tx
            .update(exams)
            .set({
              status: 'CORRECTED',
              version: examRow.version + 1,
              updatedAt: now,
            })
            .where(and(eq(exams.id, validExamId), eq(exams.userId, validUserId))),
        );
      }

      await Promise.all(writeOps);

      const refreshedDetail = await this.assembleDetailFromConn(
        tx,
        validUserId,
        validExamId,
        nextExamRow,
      );

      let latestSnap = refreshedDetail.lastSnapshot;
      if (wasEvaluated) {
        latestSnap = await this.recordEvaluationSnapshotInTx(
          tx,
          validUserId,
          refreshedDetail,
          'ANSWER_UPDATED_AFTER_EVALUATION',
        );
      }

      const updatedQuestionDto = refreshedDetail.questions.find((q) => q.id === validQuestionId);
      if (!updatedQuestionDto) {
        throw new AssessmentError('INTERNAL_ERROR', 500, 'Falha ao recarregar questão atualizada.');
      }

      return {
        question: updatedQuestionDto,
        examStatus: refreshedDetail.exam.status,
        summary: refreshedDetail.summary,
        taxonomyRollup: refreshedDetail.taxonomyRollup,
        lastSnapshot: latestSnap,
      };
    });
  }

  /**
   * Conclui ou reavalia explicitamente a prova sem JAMAIS converter respostas MISSING em BLANK (BR-002).
   * Persiste um snapshot imutavel e reproduzivel em `exam_evaluations`.
   */
  async concludeExamEvaluation(userId: string, examId: string): Promise<ExamAssessmentDetailDto> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validExamId = assertValidUuid(examId, 'examId');

    return withTransaction(this.db, async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${validUserId}))`);

      const [examRow] = await tx
        .select()
        .from(exams)
        .where(and(eq(exams.id, validExamId), eq(exams.userId, validUserId)))
        .limit(1);

      if (!examRow) {
        throw new AssessmentError('NOT_FOUND', 404, 'Prova não encontrada.');
      }

      const currentDetail = await this.assembleDetailFromConn(tx, validUserId, validExamId);

      const nextStatus =
        currentDetail.summary.totalQuestions === 0
          ? 'INCOMPLETE'
          : examRow.status === 'ANALYZED' || examRow.status === 'CORRECTED'
            ? 'CORRECTED'
            : 'ANALYZED';

      const nextVersion = examRow.version + 1;

      await tx
        .update(exams)
        .set({
          status: nextStatus,
          version: nextVersion,
          updatedAt: new Date(),
        })
        .where(and(eq(exams.id, validExamId), eq(exams.userId, validUserId)));

      const updatedDetail: ExamAssessmentDetailDto = {
        ...currentDetail,
        exam: {
          ...currentDetail.exam,
          status: nextStatus,
          version: nextVersion,
        },
      };

      const snap = await this.recordEvaluationSnapshotInTx(
        tx,
        validUserId,
        updatedDetail,
        examRow.status === 'ANALYZED' || examRow.status === 'CORRECTED'
          ? 'CONTROLLED_REEVALUATION'
          : 'CONCLUDE_EVALUATION',
      );

      await this.auditRepo.record(
        validUserId,
        {
          entityType: 'EXAM',
          entityId: validExamId,
          action: 'EXAM_EVALUATED',
          afterJson: {
            status: nextStatus,
            snapshotId: snap.id,
            engineVersion: ASSESSMENT_ENGINE_VERSION,
            netScore: updatedDetail.summary.netScore,
            overallAccuracyPct: updatedDetail.summary.overallAccuracyPct,
          },
        },
        tx,
      );

      return {
        ...updatedDetail,
        lastSnapshot: snap,
      };
    });
  }

  async updateExamScoringRules(
    userId: string,
    examId: string,
    rawInput: UpdateExamScoringInput,
  ): Promise<ExamAssessmentDetailDto> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validExamId = assertValidUuid(examId, 'examId');

    const parsed = updateExamScoringSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new AssessmentError(
        'VALIDATION_ERROR',
        422,
        parsed.error.issues[0]?.message ?? 'Configuração de pontuação inválida.',
      );
    }
    const input = parsed.data;

    try {
      validateScoringConfiguration({
        pointsPerCorrect: input.pointsPerCorrect,
        pointsPerWrong: input.pointsPerWrong,
        pointsPerBlank: input.pointsPerBlank,
        voidPolicy: input.voidPolicy,
        allowNegativeScore: input.allowNegativeScore,
      });
    } catch (err) {
      throw new AssessmentError(
        'VALIDATION_ERROR',
        422,
        err instanceof Error ? err.message : 'Regra de pontuação inválida.',
      );
    }

    return withTransaction(this.db, async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${validUserId}))`);

      const [examRow] = await tx
        .select()
        .from(exams)
        .where(and(eq(exams.id, validExamId), eq(exams.userId, validUserId)))
        .limit(1);

      if (!examRow) {
        throw new AssessmentError('NOT_FOUND', 404, 'Prova não encontrada.');
      }

      if (input.expectedVersion !== undefined && input.expectedVersion !== examRow.version) {
        throw new AssessmentError(
          'VERSION_CONFLICT',
          409,
          'A configuração da prova foi alterada simultaneamente. Recarregue a página.',
        );
      }

      const wasEvaluated = examRow.status === 'ANALYZED' || examRow.status === 'CORRECTED';
      const nextStatus = wasEvaluated ? 'CORRECTED' : examRow.status;
      const nextVersion = examRow.version + 1;

      await tx
        .update(exams)
        .set({
          pointsPerCorrect: input.pointsPerCorrect.toFixed(4),
          pointsPerWrong: input.pointsPerWrong.toFixed(4),
          pointsPerBlank: input.pointsPerBlank.toFixed(4),
          voidPolicy: input.voidPolicy,
          allowNegativeScore: input.allowNegativeScore,
          status: nextStatus,
          version: nextVersion,
          updatedAt: new Date(),
        })
        .where(and(eq(exams.id, validExamId), eq(exams.userId, validUserId)));

      await this.auditRepo.record(
        validUserId,
        {
          entityType: 'EXAM',
          entityId: validExamId,
          action: 'EXAM_SCORING_UPDATED',
          beforeJson: {
            pointsPerCorrect: examRow.pointsPerCorrect,
            pointsPerWrong: examRow.pointsPerWrong,
            pointsPerBlank: examRow.pointsPerBlank,
            voidPolicy: examRow.voidPolicy,
            allowNegativeScore: examRow.allowNegativeScore,
          },
          afterJson: {
            pointsPerCorrect: input.pointsPerCorrect.toFixed(4),
            pointsPerWrong: input.pointsPerWrong.toFixed(4),
            pointsPerBlank: input.pointsPerBlank.toFixed(4),
            voidPolicy: input.voidPolicy,
            allowNegativeScore: input.allowNegativeScore,
          },
        },
        tx,
      );

      const refreshed = await this.assembleDetailFromConn(tx, validUserId, validExamId);

      if (wasEvaluated) {
        const snap = await this.recordEvaluationSnapshotInTx(
          tx,
          validUserId,
          refreshed,
          'SCORING_RULE_UPDATED',
        );
        return {
          ...refreshed,
          scoringValidation: {
            confirmed: true,
            status: 'CONFIRMED',
            reason: null,
            note: refreshed.scoringValidation?.note ?? null,
          },
          lastSnapshot: snap,
        };
      }

      return refreshed;
    });
  }

  /**
   * Correcao controlada de gabarito oficial ou anulacao posterior de questao (BR-020 / Marco 9 §15.2).
   * Preserva integralmente os snapshots historicos anteriores em `exam_evaluations` (imutaveis)
   * e adiciona um novo snapshot rastreavel + registro em `audit_events` quando a prova ja foi avaliada.
   */
  async updateQuestionOfficialKey(
    userId: string,
    examId: string,
    questionId: string,
    rawInput: UpdateQuestionOfficialKeyInput,
  ): Promise<ExamAssessmentDetailDto> {
    const validUserId = assertValidUuid(userId, 'userId');
    const validExamId = assertValidUuid(examId, 'examId');
    const validQuestionId = assertValidUuid(questionId, 'questionId');

    const parsed = updateQuestionOfficialKeySchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new AssessmentError(
        'VALIDATION_ERROR',
        422,
        parsed.error.issues[0]?.message ?? 'Dados de gabarito oficial ou anulação inválidos.',
      );
    }
    const input = parsed.data;

    return withTransaction(this.db, async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${validUserId}))`);

      const [examRow] = await tx
        .select()
        .from(exams)
        .where(and(eq(exams.id, validExamId), eq(exams.userId, validUserId)))
        .limit(1);

      if (!examRow) {
        throw new AssessmentError('NOT_FOUND', 404, 'Prova não encontrada.');
      }

      const [qRow] = await tx
        .select()
        .from(examQuestions)
        .where(
          and(
            eq(examQuestions.id, validQuestionId),
            eq(examQuestions.examId, validExamId),
            eq(examQuestions.userId, validUserId),
          ),
        )
        .limit(1);

      if (!qRow) {
        throw new AssessmentError('NOT_FOUND', 404, 'Questão não encontrada nesta prova.');
      }

      if (input.expectedVersion !== undefined && input.expectedVersion !== qRow.version) {
        throw new AssessmentError(
          'VERSION_CONFLICT',
          409,
          'Esta questão foi atualizada por outra requisição. Recarregue antes de salvar.',
          { currentVersion: qRow.version, expectedVersion: input.expectedVersion },
        );
      }

      const options = extractOptionsForQuestion(qRow.questionType, qRow.optionsJson);
      const validKeys = new Set(options.map((o) => o.key.trim().toUpperCase()));

      let normalizedOfficial: string | null = null;
      if (!input.isVoid && input.officialAnswer != null && input.officialAnswer.trim().length > 0) {
        normalizedOfficial = normalizeQuestionAnswer(
          input.officialAnswer,
          qRow.questionType as QuestionType,
        );
        if (!normalizedOfficial || (validKeys.size > 0 && !validKeys.has(normalizedOfficial))) {
          throw new AssessmentError(
            'INVALID_OFFICIAL_OPTION',
            422,
            `O gabarito oficial "${input.officialAnswer}" não pertence às opções válidas desta questão (${Array.from(validKeys).join(', ')}).`,
          );
        }
      }

      const nextVoidCustomPoints =
        input.isVoid && input.voidCustomPoints != null ? input.voidCustomPoints.toFixed(4) : null;

      await tx
        .update(examQuestions)
        .set({
          isVoid: input.isVoid,
          officialAnswer: input.isVoid ? null : normalizedOfficial,
          voidCustomPoints: nextVoidCustomPoints,
          needsReview: !input.isVoid && normalizedOfficial === null,
          reviewReason: !input.isVoid && normalizedOfficial === null ? 'Gabarito ausente' : null,
          dataSource: 'MANUAL_EDIT',
          version: qRow.version + 1,
          updatedAt: new Date(),
        })
        .where(and(eq(examQuestions.id, validQuestionId), eq(examQuestions.userId, validUserId)));

      const wasEvaluated = examRow.status === 'ANALYZED' || examRow.status === 'CORRECTED';
      const nextExamVersion = examRow.version + 1;
      const nextExamStatus = wasEvaluated ? 'CORRECTED' : examRow.status;

      await tx
        .update(exams)
        .set({
          status: nextExamStatus,
          version: nextExamVersion,
          updatedAt: new Date(),
        })
        .where(and(eq(exams.id, validExamId), eq(exams.userId, validUserId)));

      const actionName =
        input.isVoid !== qRow.isVoid ? 'QUESTION_VOID_UPDATED' : 'QUESTION_OFFICIAL_KEY_UPDATED';

      await this.auditRepo.record(
        validUserId,
        {
          entityType: 'QUESTION',
          entityId: validQuestionId,
          action: actionName,
          reason: input.reason ?? null,
          beforeJson: {
            isVoid: qRow.isVoid,
            officialAnswer: qRow.officialAnswer,
            voidCustomPoints: qRow.voidCustomPoints,
            version: qRow.version,
          },
          afterJson: {
            isVoid: input.isVoid,
            officialAnswer: input.isVoid ? null : normalizedOfficial,
            voidCustomPoints: nextVoidCustomPoints,
            version: qRow.version + 1,
          },
        },
        tx,
      );

      const refreshed = await this.assembleDetailFromConn(tx, validUserId, validExamId);

      if (wasEvaluated) {
        const snap = await this.recordEvaluationSnapshotInTx(
          tx,
          validUserId,
          refreshed,
          actionName,
        );
        return {
          ...refreshed,
          lastSnapshot: snap,
        };
      }

      return refreshed;
    });
  }
}
