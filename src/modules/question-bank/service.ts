import 'server-only';
import { and, asc, eq, ilike, inArray, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { QuestionType } from '@/modules/assessment/engine';
import { normalizeSubjectDisplayName } from '@/lib/human-formatters';
import type { AppDatabase } from '@/server/db';
import {
  examQuestions,
  exams,
  qbAnswerKeyItems,
  qbAnswerKeyVersions,
  qbQuestionOccurrences,
  qbQuestions,
  qbSourceDocuments,
  questionClassifications,
  subjects,
  topicNodes,
  userQuestionResponses,
  type QuestionOptionItem,
} from '@/server/db/schema';
import {
  computeSharedQuestionKey,
  evaluatePracticeAttempt,
  extractPublicPosition,
  questionBankFilterSchema,
  submitPracticeAnswerSchema,
  type PracticeOutcome,
  type QuestionBankFilterInput,
  type SubmitPracticeAnswerInput,
} from './fingerprint';

export interface UserPracticeStateDto {
  attemptsCount: number;
  correctCount: number;
  incorrectCount: number;
  lastAnswerState: 'ANSWERED' | 'BLANK';
  lastSelectedAnswer: string | null;
  lastOutcome: PracticeOutcome;
  lastAnsweredAt: string;
}

export interface SharedQuestionItemDto {
  questionId: string;
  publicId: number | null;
  questionKey: string;
  questionNumber: number;
  questionType: QuestionType;
  statement: string;
  complementaryContent: string | null;
  options: QuestionOptionItem[];
  board: string | null;
  examYear: number | null;
  contestName: string | null;
  institution: string | null;
  position: string | null;
  subjectName: string | null;
  topicPath: string[];
  fullTaxonomyPath: string | null;
  officialAnswer: string | null;
  isVoid: boolean;
  sourceCitation?: string | null;
  userPractice: UserPracticeStateDto | null;
}

export interface QuestionBankFacetsDto {
  subjects: string[];
  topicsBySubject: Record<string, string[]>;
  boards: string[];
  years: number[];
  contests: string[];
  positions: string[];
  types: Array<'TRUE_FALSE' | 'MULTIPLE_CHOICE'>;
}

export interface QuestionBankUserStatsDto {
  resolvedCount: number;
  correctCount: number;
  incorrectCount: number;
}

export interface QuestionBankListResultDto {
  items: SharedQuestionItemDto[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  facets: QuestionBankFacetsDto;
  userStats: QuestionBankUserStatsDto;
}

export interface SubmitPracticeAnswerResultDto {
  questionKey: string;
  outcome: PracticeOutcome;
  officialAnswer: string | null;
  isVoid: boolean;
  userPractice: UserPracticeStateDto;
  userStats: QuestionBankUserStatsDto;
}

interface SqlJoinedRow {
  qbQuestionId: string;
  publicId: number;
  questionNumber: number;
  questionType: string;
  statement: string;
  optionsJson: unknown;
  complementaryJson: unknown;
  board: string | null;
  examYear: number | null;
  contestName: string | null;
  institution: string | null;
  positionName: string | null;
  sourceFileName: string | null;
  legacyExamQuestionId: string | null;
  isVoid: boolean;
  acceptedAnswerJson: unknown;
  responseState: string | null;
  responseSelected: string | null;
  responseOutcome: string | null;
  responseAttempts: number | null;
  responseCorrect: number | null;
  responseIncorrect: number | null;
  responseAnsweredAt: Date | null;
}

function extractComplementaryContent(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const val = obj.complementary_content ?? obj.complementaryContent;
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : null;
}

function extractOfficialAnswerValue(acceptedJson: unknown): string | null {
  if (!acceptedJson || typeof acceptedJson !== 'object') return null;
  const obj = acceptedJson as Record<string, unknown>;
  const val = obj.value;
  return typeof val === 'string' && val.trim().length > 0 ? val.trim().toUpperCase() : null;
}

function normalizeQuestionType(raw: string): QuestionType {
  return raw.toUpperCase() === 'TRUE_FALSE' ? 'TRUE_FALSE' : 'MULTIPLE_CHOICE';
}

function buildSourceCitation(row: {
  board: string | null;
  institution: string | null;
  contestName: string | null;
  examYear: number | null;
  sourceFileName: string | null;
}): string | null {
  const parts = [
    row.board?.trim() || null,
    row.institution?.trim() || row.contestName?.trim() || null,
    row.examYear ? String(row.examYear) : null,
  ].filter(Boolean);
  if (parts.length > 0) return parts.join(' · ');
  return row.sourceFileName?.trim() || null;
}

export class QuestionBankService {
  constructor(private readonly db: AppDatabase) {}

  private async loadUserStats(userId: string): Promise<QuestionBankUserStatsDto> {
    const rows = await this.db
      .select({
        resolvedCount: sql<number>`count(*) filter (where ${userQuestionResponses.answerState} = 'ANSWERED')::int`,
        correctCount: sql<number>`count(*) filter (where ${userQuestionResponses.answerState} = 'ANSWERED' and ${userQuestionResponses.outcome} = 'CORRECT')::int`,
        incorrectCount: sql<number>`count(*) filter (where ${userQuestionResponses.answerState} = 'ANSWERED' and ${userQuestionResponses.outcome} = 'INCORRECT')::int`,
      })
      .from(userQuestionResponses)
      .where(eq(userQuestionResponses.userId, userId));

    const r = rows[0];
    return {
      resolvedCount: Number(r?.resolvedCount ?? 0),
      correctCount: Number(r?.correctCount ?? 0),
      incorrectCount: Number(r?.incorrectCount ?? 0),
    };
  }

  private async loadTaxonomyMetaByLegacyQuestionIds(
    legacyIds: string[],
  ): Promise<Map<string, { subjectName: string | null; topicPath: string[] }>> {
    const map = new Map<string, { subjectName: string | null; topicPath: string[] }>();
    if (legacyIds.length === 0) return map;

    const clsRows = await this.db
      .select({
        examQuestionId: questionClassifications.examQuestionId,
        subjectId: questionClassifications.subjectId,
        topicNodeId: questionClassifications.topicNodeId,
      })
      .from(questionClassifications)
      .where(
        and(
          eq(questionClassifications.isPrimary, true),
          inArray(questionClassifications.examQuestionId, legacyIds),
        ),
      );

    if (clsRows.length === 0) return map;

    const subjectIds = Array.from(new Set(clsRows.map((c) => c.subjectId)));
    const [subjRows, nodeRows] = await Promise.all([
      this.db
        .select({ id: subjects.id, name: subjects.name })
        .from(subjects)
        .where(inArray(subjects.id, subjectIds)),
      this.db
        .select({ id: topicNodes.id, parentId: topicNodes.parentId, name: topicNodes.name })
        .from(topicNodes)
        .where(inArray(topicNodes.subjectId, subjectIds)),
    ]);

    const subjMap = new Map(subjRows.map((s) => [s.id, normalizeSubjectDisplayName(s.name)]));
    const nodeMap = new Map(nodeRows.map((n) => [n.id, n]));

    for (const c of clsRows) {
      const subjectName = subjMap.get(c.subjectId) ?? null;
      const topicPath: string[] = [];
      const visited = new Set<string>();
      let cursor = c.topicNodeId;
      while (cursor && !visited.has(cursor) && topicPath.length < 20) {
        visited.add(cursor);
        const node = nodeMap.get(cursor);
        if (!node) break;
        topicPath.unshift(node.name);
        cursor = node.parentId;
      }
      map.set(c.examQuestionId, { subjectName, topicPath });
    }
    return map;
  }

  /**
   * Constroi facetas reais via consultas SQL distintas e leves (sem carregar enunciados).
   */
  private async loadFacetsFromQb(): Promise<QuestionBankFacetsDto> {
    const [boardRows, yearRows, contestRows, positionRows, typeRows, subjRows] = await Promise.all([
      this.db
        .selectDistinct({ val: qbQuestions.board })
        .from(qbQuestions)
        .where(isNotNull(qbQuestions.board)),
      this.db
        .selectDistinct({ val: qbQuestions.examYear })
        .from(qbQuestions)
        .where(isNotNull(qbQuestions.examYear)),
      this.db
        .selectDistinct({
          contestName: qbQuestions.contestName,
          institution: qbQuestions.institution,
        })
        .from(qbQuestions),
      this.db
        .selectDistinct({ val: qbQuestions.positionName })
        .from(qbQuestions)
        .where(isNotNull(qbQuestions.positionName)),
      this.db.selectDistinct({ val: qbQuestions.questionType }).from(qbQuestions),
      this.db.selectDistinct({ val: subjects.name }).from(subjects),
    ]);

    const contestSet = new Set<string>();
    for (const row of contestRows) {
      const label = row.contestName?.trim() || row.institution?.trim();
      if (label) contestSet.add(label);
    }

    const typeSet = new Set<'TRUE_FALSE' | 'MULTIPLE_CHOICE'>();
    for (const row of typeRows) {
      typeSet.add(normalizeQuestionType(row.val));
    }

    return {
      subjects: subjRows
        .map((r) => normalizeSubjectDisplayName(r.val))
        .filter((v, i, arr) => v && arr.indexOf(v) === i)
        .sort((a, b) => a.localeCompare(b, 'pt-BR')),
      topicsBySubject: {},
      boards: boardRows
        .map((r) => r.val?.trim() ?? '')
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, 'pt-BR')),
      years: yearRows
        .map((r) => r.val)
        .filter((v): v is number => typeof v === 'number')
        .sort((a, b) => b - a),
      contests: Array.from(contestSet).sort((a, b) => a.localeCompare(b, 'pt-BR')),
      positions: positionRows
        .map((r) => r.val?.trim() ?? '')
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, 'pt-BR')),
      types: Array.from(typeSet),
    };
  }

  /**
   * Consulta SQL paginada diretamente nas tabelas canonicas qb_* (sem deduplicacao em memoria).
   */
  private async queryQbPage(
    userId: string,
    filters: ReturnType<typeof questionBankFilterSchema.parse>,
  ): Promise<{ rows: SqlJoinedRow[]; totalCount: number }> {
    const conditions: SQL[] = [
      sql`length(trim(${qbQuestions.statement})) >= 10`,
      or(eq(qbAnswerKeyItems.isVoid, true), isNotNull(qbAnswerKeyItems.acceptedAnswerJson))!,
    ];

    if (filters.publicId) {
      conditions.push(eq(qbQuestions.publicId, filters.publicId));
    }
    if (filters.questionId) {
      conditions.push(eq(qbQuestions.id, filters.questionId));
    }
    if (filters.q?.trim()) {
      conditions.push(ilike(qbQuestions.statement, `%${filters.q.trim()}%`));
    }
    if (filters.board?.trim()) {
      conditions.push(ilike(qbQuestions.board, filters.board.trim()));
    }
    if (filters.year) {
      conditions.push(eq(qbQuestions.examYear, filters.year));
    }
    if (filters.contest?.trim()) {
      const pattern = `%${filters.contest.trim()}%`;
      conditions.push(
        or(ilike(qbQuestions.contestName, pattern), ilike(qbQuestions.institution, pattern))!,
      );
    }
    if (filters.position?.trim()) {
      conditions.push(ilike(qbQuestions.positionName, `%${filters.position.trim()}%`));
    }
    if (filters.questionType === 'TRUE_FALSE') {
      conditions.push(eq(qbQuestions.questionType, 'TRUE_FALSE'));
    } else if (filters.questionType === 'MULTIPLE_CHOICE') {
      conditions.push(sql`${qbQuestions.questionType} <> 'TRUE_FALSE'`);
    }

    if (filters.subject?.trim()) {
      const pattern = filters.subject.trim();
      conditions.push(
        sql`EXISTS (
          SELECT 1 FROM ${questionClassifications} qc
          INNER JOIN ${subjects} s ON s.id = qc.subject_id
          WHERE qc.exam_question_id = ${qbQuestionOccurrences.legacyExamQuestionId}
            AND qc.is_primary = true
            AND s.name ILIKE ${pattern}
        )`,
      );
    }
    if (filters.topic?.trim()) {
      const pattern = `%${filters.topic.trim()}%`;
      conditions.push(
        sql`EXISTS (
          SELECT 1 FROM ${questionClassifications} qc
          INNER JOIN ${topicNodes} tn ON tn.id = qc.topic_node_id
          WHERE qc.exam_question_id = ${qbQuestionOccurrences.legacyExamQuestionId}
            AND qc.is_primary = true
            AND tn.name ILIKE ${pattern}
        )`,
      );
    }

    if (filters.status === 'UNRESOLVED') {
      conditions.push(
        or(
          isNull(userQuestionResponses.id),
          sql`${userQuestionResponses.answerState} <> 'ANSWERED'`,
        )!,
      );
    } else if (filters.status === 'CORRECT') {
      conditions.push(eq(userQuestionResponses.outcome, 'CORRECT'));
    } else if (filters.status === 'INCORRECT') {
      conditions.push(eq(userQuestionResponses.outcome, 'INCORRECT'));
    }

    const whereClause = and(...conditions);
    const offset = (filters.page - 1) * filters.pageSize;

    const [countRows, rows] = await Promise.all([
      this.db
        .select({ total: sql<number>`count(distinct ${qbQuestions.id})::int` })
        .from(qbQuestions)
        .innerJoin(qbQuestionOccurrences, eq(qbQuestionOccurrences.questionId, qbQuestions.id))
        .innerJoin(
          qbAnswerKeyVersions,
          and(
            eq(qbAnswerKeyVersions.examId, qbQuestionOccurrences.examId),
            eq(qbAnswerKeyVersions.isCurrent, true),
          ),
        )
        .innerJoin(
          qbAnswerKeyItems,
          and(
            eq(qbAnswerKeyItems.answerKeyVersionId, qbAnswerKeyVersions.id),
            eq(qbAnswerKeyItems.questionId, qbQuestions.id),
          ),
        )
        .leftJoin(
          userQuestionResponses,
          and(
            eq(userQuestionResponses.userId, userId),
            eq(userQuestionResponses.sourceQuestionId, qbQuestionOccurrences.legacyExamQuestionId),
          ),
        )
        .where(whereClause),
      this.db
        .select({
          qbQuestionId: qbQuestions.id,
          publicId: qbQuestions.publicId,
          questionNumber: qbQuestionOccurrences.questionNumber,
          questionType: qbQuestions.questionType,
          statement: qbQuestions.statement,
          optionsJson: qbQuestions.optionsJson,
          complementaryJson: qbQuestions.complementaryJson,
          board: qbQuestions.board,
          examYear: qbQuestions.examYear,
          contestName: qbQuestions.contestName,
          institution: qbQuestions.institution,
          positionName: qbQuestions.positionName,
          sourceFileName: qbSourceDocuments.fileName,
          legacyExamQuestionId: qbQuestionOccurrences.legacyExamQuestionId,
          isVoid: qbAnswerKeyItems.isVoid,
          acceptedAnswerJson: qbAnswerKeyItems.acceptedAnswerJson,
          responseState: userQuestionResponses.answerState,
          responseSelected: userQuestionResponses.selectedAnswer,
          responseOutcome: userQuestionResponses.outcome,
          responseAttempts: userQuestionResponses.attemptsCount,
          responseCorrect: userQuestionResponses.correctCount,
          responseIncorrect: userQuestionResponses.incorrectCount,
          responseAnsweredAt: userQuestionResponses.answeredAt,
        })
        .from(qbQuestions)
        .innerJoin(qbQuestionOccurrences, eq(qbQuestionOccurrences.questionId, qbQuestions.id))
        .innerJoin(
          qbAnswerKeyVersions,
          and(
            eq(qbAnswerKeyVersions.examId, qbQuestionOccurrences.examId),
            eq(qbAnswerKeyVersions.isCurrent, true),
          ),
        )
        .innerJoin(
          qbAnswerKeyItems,
          and(
            eq(qbAnswerKeyItems.answerKeyVersionId, qbAnswerKeyVersions.id),
            eq(qbAnswerKeyItems.questionId, qbQuestions.id),
          ),
        )
        .leftJoin(qbSourceDocuments, eq(qbSourceDocuments.id, qbQuestionOccurrences.sourceDocumentId))
        .leftJoin(
          userQuestionResponses,
          and(
            eq(userQuestionResponses.userId, userId),
            eq(userQuestionResponses.sourceQuestionId, qbQuestionOccurrences.legacyExamQuestionId),
          ),
        )
        .where(whereClause)
        .orderBy(asc(qbQuestions.examYear), asc(qbQuestionOccurrences.questionNumber), asc(qbQuestions.id))
        .limit(filters.pageSize)
        .offset(offset),
    ]);

    const totalCount = Number(countRows[0]?.total ?? 0);
    if (totalCount === 0) {
      return { rows: [], totalCount: 0 };
    }

    return { rows, totalCount };
  }

  async listQuestions(
    userId: string,
    rawFilters: Partial<QuestionBankFilterInput>,
  ): Promise<QuestionBankListResultDto> {
    const filters = questionBankFilterSchema.parse(rawFilters);
    const [qbSampleRows, userStats] = await Promise.all([
      this.db.select({ id: qbQuestions.id }).from(qbQuestions).limit(1),
      this.loadUserStats(userId),
    ]);

    const hasQbData = qbSampleRows.length > 0;
    if (!hasQbData) {
      // Fallback temporario caso o ambiente ainda nao tenha rodado scripts/backfill-qb-from-exams.ts
      return this.listFromLegacyExamQuestions(userId, filters, userStats);
    }

    const [{ rows, totalCount }, facets] = await Promise.all([
      this.queryQbPage(userId, filters),
      this.loadFacetsFromQb(),
    ]);

    const legacyIds = rows
      .map((r) => r.legacyExamQuestionId)
      .filter((id): id is string => Boolean(id));

    // Preserva compatibilidade com user_question_responses.question_key
    const keysForPage = rows.map((row) =>
      computeSharedQuestionKey({
        questionType: normalizeQuestionType(row.questionType),
        statement: row.statement,
        board: row.board,
        examYear: row.examYear,
        officialAnswer: extractOfficialAnswerValue(row.acceptedAnswerJson),
        isVoid: row.isVoid,
      }),
    );

    const [taxMetaMap, respRows] = await Promise.all([
      this.loadTaxonomyMetaByLegacyQuestionIds(legacyIds),
      keysForPage.length > 0
        ? this.db
            .select({
              questionKey: userQuestionResponses.questionKey,
              attemptsCount: userQuestionResponses.attemptsCount,
              correctCount: userQuestionResponses.correctCount,
              incorrectCount: userQuestionResponses.incorrectCount,
              answerState: userQuestionResponses.answerState,
              selectedAnswer: userQuestionResponses.selectedAnswer,
              outcome: userQuestionResponses.outcome,
              answeredAt: userQuestionResponses.answeredAt,
            })
            .from(userQuestionResponses)
            .where(
              and(
                eq(userQuestionResponses.userId, userId),
                inArray(userQuestionResponses.questionKey, keysForPage),
              ),
            )
        : Promise.resolve([]),
    ]);

    const responsesByKey = new Map<string, UserPracticeStateDto>();
    for (const r of respRows) {
      responsesByKey.set(r.questionKey, {
        attemptsCount: r.attemptsCount,
        correctCount: r.correctCount,
        incorrectCount: r.incorrectCount,
        lastAnswerState: r.answerState as 'ANSWERED' | 'BLANK',
        lastSelectedAnswer: r.selectedAnswer,
        lastOutcome: r.outcome as PracticeOutcome,
        lastAnsweredAt: r.answeredAt.toISOString(),
      });
    }

    const items: SharedQuestionItemDto[] = rows.map((row, idx) => {
      const questionType = normalizeQuestionType(row.questionType);
      const officialAnswer = extractOfficialAnswerValue(row.acceptedAnswerJson);
      const questionKey = keysForPage[idx]!;
      const taxMeta = row.legacyExamQuestionId
        ? taxMetaMap.get(row.legacyExamQuestionId)
        : undefined;
      const subjectName = taxMeta?.subjectName ?? null;
      const topicPath = taxMeta?.topicPath ?? [];
      const userPractice: UserPracticeStateDto | null =
        responsesByKey.get(questionKey) ??
        (row.responseState && row.responseOutcome && row.responseAnsweredAt
          ? {
              attemptsCount: row.responseAttempts ?? 1,
              correctCount: row.responseCorrect ?? 0,
              incorrectCount: row.responseIncorrect ?? 0,
              lastAnswerState: row.responseState as 'ANSWERED' | 'BLANK',
              lastSelectedAnswer: row.responseSelected,
              lastOutcome: row.responseOutcome as PracticeOutcome,
              lastAnsweredAt: row.responseAnsweredAt.toISOString(),
            }
          : null);

      return {
        questionId: row.qbQuestionId,
        publicId: row.publicId,
        questionKey,
        questionNumber: row.questionNumber,
        questionType,
        statement: row.statement,
        complementaryContent: extractComplementaryContent(row.complementaryJson),
        options: Array.isArray(row.optionsJson) ? (row.optionsJson as QuestionOptionItem[]) : [],
        board: row.board?.trim() || null,
        examYear: row.examYear ?? null,
        contestName: row.contestName?.trim() || null,
        institution: row.institution?.trim() || null,
        position: row.positionName?.trim() || null,
        subjectName,
        topicPath,
        fullTaxonomyPath: subjectName ? [subjectName, ...topicPath].join(' > ') : null,
        officialAnswer,
        isVoid: row.isVoid,
        sourceCitation: buildSourceCitation(row),
        userPractice,
      };
    });

    const totalPages = Math.max(1, Math.ceil(totalCount / filters.pageSize));
    return {
      items,
      totalCount,
      page: Math.min(filters.page, totalPages),
      pageSize: filters.pageSize,
      totalPages,
      facets,
      userStats,
    };
  }

  private async listFromLegacyExamQuestions(
    userId: string,
    filters: ReturnType<typeof questionBankFilterSchema.parse>,
    userStats: QuestionBankUserStatsDto,
  ): Promise<QuestionBankListResultDto> {
    const conds: SQL[] = [
      isNull(exams.archivedAt),
      isNotNull(examQuestions.statement),
      sql`length(trim(${examQuestions.statement})) >= 10`,
      or(isNotNull(examQuestions.officialAnswer), eq(examQuestions.isVoid, true))!,
    ];
    if (filters.questionId) conds.push(eq(examQuestions.id, filters.questionId));
    if (filters.q?.trim()) conds.push(ilike(examQuestions.statement, `%${filters.q.trim()}%`));
    if (filters.board?.trim()) conds.push(ilike(exams.board, filters.board.trim()));
    if (filters.year) conds.push(eq(exams.examYear, filters.year));

    const whereClause = and(...conds);
    const countRows = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(examQuestions)
      .innerJoin(exams, eq(examQuestions.examId, exams.id))
      .where(whereClause);
    const totalCount = Number(countRows[0]?.total ?? 0);
    const offset = (filters.page - 1) * filters.pageSize;

    const qRows = await this.db
      .select({
        sourceQuestionId: examQuestions.id,
        questionNumber: examQuestions.questionNumber,
        questionType: examQuestions.questionType,
        statement: examQuestions.statement,
        optionsJson: examQuestions.optionsJson,
        officialAnswer: examQuestions.officialAnswer,
        isVoid: examQuestions.isVoid,
        additionalInfo: examQuestions.additionalInfo,
        board: exams.board,
        examYear: exams.examYear,
        contestName: exams.contestName,
        institution: exams.institution,
        description: exams.description,
      })
      .from(examQuestions)
      .innerJoin(exams, eq(examQuestions.examId, exams.id))
      .where(whereClause)
      .orderBy(asc(exams.examYear), asc(examQuestions.questionNumber))
      .limit(filters.pageSize)
      .offset(offset);

    const items: SharedQuestionItemDto[] = qRows.map((row) => {
      const qt = normalizeQuestionType(row.questionType);
      const key = computeSharedQuestionKey({
        questionType: qt,
        statement: row.statement ?? '',
        board: row.board,
        examYear: row.examYear,
        officialAnswer: row.officialAnswer,
        isVoid: row.isVoid,
      });
      return {
        questionId: row.sourceQuestionId,
        publicId: null,
        questionKey: key,
        questionNumber: row.questionNumber,
        questionType: qt,
        statement: row.statement ?? '',
        complementaryContent: extractComplementaryContent(row.additionalInfo),
        options: Array.isArray(row.optionsJson) ? (row.optionsJson as QuestionOptionItem[]) : [],
        board: row.board?.trim() || null,
        examYear: row.examYear ?? null,
        contestName: row.contestName?.trim() || null,
        institution: row.institution?.trim() || null,
        position: extractPublicPosition(row.description),
        subjectName: null,
        topicPath: [],
        fullTaxonomyPath: null,
        officialAnswer: row.officialAnswer?.trim().toUpperCase() || null,
        isVoid: row.isVoid,
        sourceCitation: buildSourceCitation({
          board: row.board,
          institution: row.institution,
          contestName: row.contestName,
          examYear: row.examYear,
          sourceFileName: null,
        }),
        userPractice: null,
      };
    });

    const totalPages = Math.max(1, Math.ceil(totalCount / filters.pageSize));
    return {
      items,
      totalCount,
      page: Math.min(filters.page, totalPages),
      pageSize: filters.pageSize,
      totalPages,
      facets: {
        subjects: [],
        topicsBySubject: {},
        boards: [],
        years: [],
        contests: [],
        positions: [],
        types: ['TRUE_FALSE', 'MULTIPLE_CHOICE'],
      },
      userStats,
    };
  }

  private async findQuestionByKey(questionKey: string): Promise<{
    questionType: QuestionType;
    officialAnswer: string | null;
    isVoid: boolean;
    sourceQuestionId: string | null;
  } | null> {
    // Fast-path indexado via user_question_responses.question_key -> source_question_id
    const [knownRef] = await this.db
      .select({ sourceQuestionId: userQuestionResponses.sourceQuestionId })
      .from(userQuestionResponses)
      .where(
        and(
          eq(userQuestionResponses.questionKey, questionKey),
          isNotNull(userQuestionResponses.sourceQuestionId),
        ),
      )
      .limit(1);

    if (knownRef?.sourceQuestionId) {
      const [qbDirect] = await this.db
        .select({
          questionType: qbQuestions.questionType,
          statement: qbQuestions.statement,
          board: qbQuestions.board,
          examYear: qbQuestions.examYear,
          isVoid: qbAnswerKeyItems.isVoid,
          acceptedAnswerJson: qbAnswerKeyItems.acceptedAnswerJson,
          legacyExamQuestionId: qbQuestionOccurrences.legacyExamQuestionId,
        })
        .from(qbQuestionOccurrences)
        .innerJoin(qbQuestions, eq(qbQuestions.id, qbQuestionOccurrences.questionId))
        .innerJoin(
          qbAnswerKeyVersions,
          and(
            eq(qbAnswerKeyVersions.examId, qbQuestionOccurrences.examId),
            eq(qbAnswerKeyVersions.isCurrent, true),
          ),
        )
        .innerJoin(
          qbAnswerKeyItems,
          and(
            eq(qbAnswerKeyItems.answerKeyVersionId, qbAnswerKeyVersions.id),
            eq(qbAnswerKeyItems.questionId, qbQuestions.id),
          ),
        )
        .where(eq(qbQuestionOccurrences.legacyExamQuestionId, knownRef.sourceQuestionId))
        .limit(1);

      if (qbDirect) {
        const qt = normalizeQuestionType(qbDirect.questionType);
        const oa = extractOfficialAnswerValue(qbDirect.acceptedAnswerJson);
        const k = computeSharedQuestionKey({
          questionType: qt,
          statement: qbDirect.statement,
          board: qbDirect.board,
          examYear: qbDirect.examYear,
          officialAnswer: oa,
          isVoid: qbDirect.isVoid,
        });
        if (k === questionKey) {
          return {
            questionType: qt,
            officialAnswer: oa,
            isVoid: qbDirect.isVoid,
            sourceQuestionId: qbDirect.legacyExamQuestionId,
          };
        }
      }

      const [eqDirect] = await this.db
        .select({
          id: examQuestions.id,
          questionType: examQuestions.questionType,
          statement: examQuestions.statement,
          officialAnswer: examQuestions.officialAnswer,
          isVoid: examQuestions.isVoid,
          board: exams.board,
          examYear: exams.examYear,
        })
        .from(examQuestions)
        .innerJoin(exams, eq(examQuestions.examId, exams.id))
        .where(
          and(
            eq(examQuestions.id, knownRef.sourceQuestionId),
            isNull(exams.archivedAt),
            isNotNull(examQuestions.statement),
          ),
        )
        .limit(1);

      if (eqDirect) {
        const qt = normalizeQuestionType(eqDirect.questionType);
        const oa = eqDirect.officialAnswer?.trim().toUpperCase() || null;
        const k = computeSharedQuestionKey({
          questionType: qt,
          statement: eqDirect.statement ?? '',
          board: eqDirect.board,
          examYear: eqDirect.examYear,
          officialAnswer: oa,
          isVoid: eqDirect.isVoid,
        });
        if (k === questionKey) {
          return {
            questionType: qt,
            officialAnswer: oa,
            isVoid: eqDirect.isVoid,
            sourceQuestionId: eqDirect.id,
          };
        }
      }
    }

    // 1) Busca em qb_questions + gabarito vigente (fallback para 1a resposta global)
    const qbRows = await this.db
      .select({
        questionType: qbQuestions.questionType,
        statement: qbQuestions.statement,
        board: qbQuestions.board,
        examYear: qbQuestions.examYear,
        isVoid: qbAnswerKeyItems.isVoid,
        acceptedAnswerJson: qbAnswerKeyItems.acceptedAnswerJson,
        legacyExamQuestionId: qbQuestionOccurrences.legacyExamQuestionId,
      })
      .from(qbQuestions)
      .innerJoin(qbQuestionOccurrences, eq(qbQuestionOccurrences.questionId, qbQuestions.id))
      .innerJoin(
        qbAnswerKeyVersions,
        and(
          eq(qbAnswerKeyVersions.examId, qbQuestionOccurrences.examId),
          eq(qbAnswerKeyVersions.isCurrent, true),
        ),
      )
      .innerJoin(
        qbAnswerKeyItems,
        and(
          eq(qbAnswerKeyItems.answerKeyVersionId, qbAnswerKeyVersions.id),
          eq(qbAnswerKeyItems.questionId, qbQuestions.id),
        ),
      );

    for (const r of qbRows) {
      const qt = normalizeQuestionType(r.questionType);
      const oa = extractOfficialAnswerValue(r.acceptedAnswerJson);
      const k = computeSharedQuestionKey({
        questionType: qt,
        statement: r.statement,
        board: r.board,
        examYear: r.examYear,
        officialAnswer: oa,
        isVoid: r.isVoid,
      });
      if (k === questionKey) {
        return {
          questionType: qt,
          officialAnswer: oa,
          isVoid: r.isVoid,
          sourceQuestionId: r.legacyExamQuestionId,
        };
      }
    }

    // 2) Fallback para exam_questions
    const eqRows = await this.db
      .select({
        id: examQuestions.id,
        questionType: examQuestions.questionType,
        statement: examQuestions.statement,
        officialAnswer: examQuestions.officialAnswer,
        isVoid: examQuestions.isVoid,
        board: exams.board,
        examYear: exams.examYear,
      })
      .from(examQuestions)
      .innerJoin(exams, eq(examQuestions.examId, exams.id))
      .where(and(isNull(exams.archivedAt), isNotNull(examQuestions.statement)));

    for (const r of eqRows) {
      const qt = normalizeQuestionType(r.questionType);
      const oa = r.officialAnswer?.trim().toUpperCase() || null;
      const k = computeSharedQuestionKey({
        questionType: qt,
        statement: r.statement ?? '',
        board: r.board,
        examYear: r.examYear,
        officialAnswer: oa,
        isVoid: r.isVoid,
      });
      if (k === questionKey) {
        return {
          questionType: qt,
          officialAnswer: oa,
          isVoid: r.isVoid,
          sourceQuestionId: r.id,
        };
      }
    }
    return null;
  }

  async submitAnswer(
    userId: string,
    rawInput: SubmitPracticeAnswerInput,
  ): Promise<SubmitPracticeAnswerResultDto> {
    const input = submitPracticeAnswerSchema.parse(rawInput);
    const target = await this.findQuestionByKey(input.questionKey);

    if (!target) {
      throw new Error('Questão não encontrada no Banco de Questões.');
    }

    const evaluated = evaluatePracticeAttempt({
      questionType: target.questionType,
      officialAnswer: target.officialAnswer,
      isVoid: target.isVoid,
      answerState: input.answerState,
      selectedAnswer: input.selectedAnswer ?? null,
    });

    const existingRows = await this.db
      .select()
      .from(userQuestionResponses)
      .where(
        and(
          eq(userQuestionResponses.userId, userId),
          eq(userQuestionResponses.questionKey, input.questionKey),
        ),
      )
      .limit(1);

    const existing = existingRows[0];
    const now = new Date();
    const deltaCorrect = evaluated.outcome === 'CORRECT' ? 1 : 0;
    const deltaIncorrect = evaluated.outcome === 'INCORRECT' ? 1 : 0;

    let savedRecord;
    if (existing) {
      const [updated] = await this.db
        .update(userQuestionResponses)
        .set({
          answerState: input.answerState,
          selectedAnswer: evaluated.normalizedSelectedAnswer,
          outcome: evaluated.outcome,
          attemptsCount: existing.attemptsCount + 1,
          correctCount: existing.correctCount + deltaCorrect,
          incorrectCount: existing.incorrectCount + deltaIncorrect,
          answeredAt: now,
          updatedAt: now,
        })
        .where(eq(userQuestionResponses.id, existing.id))
        .returning();
      savedRecord = updated;
    } else {
      const [inserted] = await this.db
        .insert(userQuestionResponses)
        .values({
          userId,
          questionKey: input.questionKey,
          sourceQuestionId: target.sourceQuestionId,
          answerState: input.answerState,
          selectedAnswer: evaluated.normalizedSelectedAnswer,
          outcome: evaluated.outcome,
          attemptsCount: 1,
          correctCount: deltaCorrect,
          incorrectCount: deltaIncorrect,
          answeredAt: now,
          updatedAt: now,
        })
        .returning();
      savedRecord = inserted;
    }

    const userStats = await this.loadUserStats(userId);

    return {
      questionKey: input.questionKey,
      outcome: evaluated.outcome,
      officialAnswer: target.officialAnswer,
      isVoid: target.isVoid,
      userPractice: {
        attemptsCount: savedRecord?.attemptsCount ?? 1,
        correctCount: savedRecord?.correctCount ?? deltaCorrect,
        incorrectCount: savedRecord?.incorrectCount ?? deltaIncorrect,
        lastAnswerState: input.answerState,
        lastSelectedAnswer: evaluated.normalizedSelectedAnswer,
        lastOutcome: evaluated.outcome,
        lastAnsweredAt: (savedRecord?.answeredAt ?? now).toISOString(),
      },
      userStats,
    };
  }
}
