import 'server-only';
import { and, asc, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';
import type { QuestionType } from '@/modules/assessment/engine';
import { normalizeSubjectDisplayName } from '@/lib/human-formatters';
import type { AppDatabase } from '@/server/db';
import {
  examQuestions,
  exams,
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

interface CanonicalSharedQuestion extends Omit<SharedQuestionItemDto, 'userPractice'> {
  sourceQuestionId: string;
  normalizedSearchText: string;
  normalizedSubject: string;
  normalizedTopicPath: string;
  normalizedBoard: string;
  normalizedContest: string;
  normalizedPosition: string;
  richnessScore: number;
}

function normalizeForMatch(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function extractComplementaryContent(additionalInfo: unknown): string | null {
  if (!additionalInfo || typeof additionalInfo !== 'object') return null;
  const obj = additionalInfo as Record<string, unknown>;
  const val = obj.complementary_content ?? obj.complementaryContent;
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : null;
}

export class QuestionBankService {
  constructor(private readonly db: AppDatabase) {}

  /**
   * Carrega o catalogo compartilhado deduplicado globalmente, projetando ESTRITAMENTE
   * campos publicos da questao (zero dados pessoais, zero titulos privados de provas,
   * zero respostas ou tentativas de outros usuarios).
   */
  private async loadDeduplicatedCatalog(): Promise<CanonicalSharedQuestion[]> {
    const [questionRows, classificationRows, subjectRows, topicRows] = await Promise.all([
      this.db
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
        .where(
          and(
            isNull(exams.archivedAt),
            isNotNull(examQuestions.statement),
            sql`length(trim(${examQuestions.statement})) >= 10`,
            or(isNotNull(examQuestions.officialAnswer), eq(examQuestions.isVoid, true)),
          ),
        )
        .orderBy(asc(exams.examYear), asc(examQuestions.questionNumber)),

      this.db
        .select({
          examQuestionId: questionClassifications.examQuestionId,
          subjectId: questionClassifications.subjectId,
          topicNodeId: questionClassifications.topicNodeId,
        })
        .from(questionClassifications)
        .where(eq(questionClassifications.isPrimary, true)),

      this.db
        .select({
          id: subjects.id,
          name: subjects.name,
        })
        .from(subjects),

      this.db
        .select({
          id: topicNodes.id,
          parentId: topicNodes.parentId,
          name: topicNodes.name,
        })
        .from(topicNodes),
    ]);

    const subjectNameById = new Map(
      subjectRows.map((s) => [s.id, normalizeSubjectDisplayName(s.name)]),
    );
    const topicById = new Map(topicRows.map((t) => [t.id, t]));
    const classificationByQId = new Map(
      classificationRows.map((c) => [c.examQuestionId, c]),
    );

    const resolveTopicPath = (topicNodeId: string | null): string[] => {
      if (!topicNodeId) return [];
      const segments: string[] = [];
      const visited = new Set<string>();
      let cursor: string | null = topicNodeId;
      while (cursor && !visited.has(cursor) && segments.length < 20) {
        visited.add(cursor);
        const node = topicById.get(cursor);
        if (!node) break;
        segments.unshift(node.name);
        cursor = node.parentId;
      }
      return segments;
    };

    const dedupMap = new Map<string, CanonicalSharedQuestion>();

    for (const row of questionRows) {
      const statement = row.statement?.trim() ?? '';
      if (statement.length < 10) continue;

      const questionType: QuestionType =
        row.questionType === 'TRUE_FALSE' ? 'TRUE_FALSE' : 'MULTIPLE_CHOICE';

      const questionKey = computeSharedQuestionKey({
        questionType,
        statement,
        board: row.board,
        examYear: row.examYear,
        officialAnswer: row.officialAnswer,
        isVoid: row.isVoid,
      });

      const cls = classificationByQId.get(row.sourceQuestionId);
      const subjectName = cls ? (subjectNameById.get(cls.subjectId) ?? null) : null;
      const topicPath = cls ? resolveTopicPath(cls.topicNodeId) : [];
      const fullTaxonomyPath = subjectName
        ? [subjectName, ...topicPath].join(' > ')
        : null;

      const complementaryContent = extractComplementaryContent(row.additionalInfo);
      const position = extractPublicPosition(row.description);
      const options = Array.isArray(row.optionsJson) ? row.optionsJson : [];

      const richnessScore =
        (subjectName ? 4 : 0) +
        (topicPath.length > 0 ? 3 : 0) +
        (complementaryContent ? 2 : 0) +
        (row.board ? 1 : 0) +
        (row.examYear ? 1 : 0) +
        (position ? 1 : 0) +
        (options.length > 0 ? 1 : 0);

      const existing = dedupMap.get(questionKey);
      if (existing && existing.richnessScore >= richnessScore) {
        continue;
      }

      const contestOrInstitution = row.contestName?.trim() || row.institution?.trim() || null;

      dedupMap.set(questionKey, {
        questionKey,
        sourceQuestionId: row.sourceQuestionId,
        questionNumber: row.questionNumber,
        questionType,
        statement,
        complementaryContent,
        options,
        board: row.board?.trim() || null,
        examYear: row.examYear ?? null,
        contestName: row.contestName?.trim() || null,
        institution: row.institution?.trim() || null,
        position,
        subjectName,
        topicPath,
        fullTaxonomyPath,
        officialAnswer: row.officialAnswer?.trim().toUpperCase() || null,
        isVoid: row.isVoid,
        normalizedSearchText: normalizeForMatch(`${statement} ${complementaryContent ?? ''}`),
        normalizedSubject: normalizeForMatch(subjectName),
        normalizedTopicPath: normalizeForMatch(topicPath.join(' > ')),
        normalizedBoard: normalizeForMatch(row.board),
        normalizedContest: normalizeForMatch(contestOrInstitution),
        normalizedPosition: normalizeForMatch(position),
        richnessScore,
      });
    }

    return Array.from(dedupMap.values());
  }

  private async loadUserResponsesMap(
    userId: string,
  ): Promise<{
    byKey: Map<string, UserPracticeStateDto>;
    userStats: QuestionBankUserStatsDto;
  }> {
    const rows = await this.db
      .select()
      .from(userQuestionResponses)
      .where(eq(userQuestionResponses.userId, userId));

    const byKey = new Map<string, UserPracticeStateDto>();
    let resolvedCount = 0;
    let correctCount = 0;
    let incorrectCount = 0;

    for (const r of rows) {
      const outcome = r.outcome as PracticeOutcome;
      if (r.answerState === 'ANSWERED') {
        resolvedCount += 1;
        if (outcome === 'CORRECT') correctCount += 1;
        else if (outcome === 'INCORRECT') incorrectCount += 1;
      }
      byKey.set(r.questionKey, {
        attemptsCount: r.attemptsCount,
        correctCount: r.correctCount,
        incorrectCount: r.incorrectCount,
        lastAnswerState: r.answerState as 'ANSWERED' | 'BLANK',
        lastSelectedAnswer: r.selectedAnswer,
        lastOutcome: outcome,
        lastAnsweredAt: r.answeredAt.toISOString(),
      });
    }

    return {
      byKey,
      userStats: { resolvedCount, correctCount, incorrectCount },
    };
  }

  async listQuestions(
    userId: string,
    rawFilters: Partial<QuestionBankFilterInput>,
  ): Promise<QuestionBankListResultDto> {
    const filters = questionBankFilterSchema.parse(rawFilters);
    const [catalog, { byKey, userStats }] = await Promise.all([
      this.loadDeduplicatedCatalog(),
      this.loadUserResponsesMap(userId),
    ]);

    // Constroi facetas reais a partir do catalogo completo
    const subjectSet = new Set<string>();
    const topicsMap = new Map<string, Set<string>>();
    const boardSet = new Set<string>();
    const yearSet = new Set<number>();
    const contestSet = new Set<string>();
    const positionSet = new Set<string>();
    const typeSet = new Set<'TRUE_FALSE' | 'MULTIPLE_CHOICE'>();

    for (const item of catalog) {
      if (item.subjectName) {
        subjectSet.add(item.subjectName);
        if (item.topicPath.length > 0) {
          const tSet = topicsMap.get(item.subjectName) ?? new Set<string>();
          tSet.add(item.topicPath.join(' › '));
          topicsMap.set(item.subjectName, tSet);
        }
      }
      if (item.board) boardSet.add(item.board);
      if (item.examYear) yearSet.add(item.examYear);
      const contestLabel = item.contestName || item.institution;
      if (contestLabel) contestSet.add(contestLabel);
      if (item.position) positionSet.add(item.position);
      typeSet.add(item.questionType);
    }

    const qNorm = normalizeForMatch(filters.q);
    const subjectNorm = normalizeForMatch(filters.subject);
    const topicNorm = normalizeForMatch(filters.topic);
    const boardNorm = normalizeForMatch(filters.board);
    const contestNorm = normalizeForMatch(filters.contest);
    const positionNorm = normalizeForMatch(filters.position);

    const filtered = catalog.filter((item) => {
      if (qNorm && !item.normalizedSearchText.includes(qNorm)) return false;
      if (subjectNorm && item.normalizedSubject !== subjectNorm) return false;
      if (topicNorm && !item.normalizedTopicPath.includes(topicNorm)) return false;
      if (boardNorm && item.normalizedBoard !== boardNorm) return false;
      if (filters.year && item.examYear !== filters.year) return false;
      if (contestNorm && !item.normalizedContest.includes(contestNorm)) return false;
      if (positionNorm && !item.normalizedPosition.includes(positionNorm)) return false;
      if (filters.questionType && item.questionType !== filters.questionType) return false;

      const practice = byKey.get(item.questionKey) ?? null;
      if (filters.status === 'UNRESOLVED') {
        if (practice && practice.lastAnswerState === 'ANSWERED') return false;
      } else if (filters.status === 'CORRECT') {
        if (!practice || practice.lastOutcome !== 'CORRECT') return false;
      } else if (filters.status === 'INCORRECT') {
        if (!practice || practice.lastOutcome !== 'INCORRECT') return false;
      }

      return true;
    });

    const totalCount = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / filters.pageSize));
    const safePage = Math.min(filters.page, totalPages);
    const start = (safePage - 1) * filters.pageSize;
    const pageItems: SharedQuestionItemDto[] = filtered
      .slice(start, start + filters.pageSize)
      .map((item) => ({
        questionKey: item.questionKey,
        questionNumber: item.questionNumber,
        questionType: item.questionType,
        statement: item.statement,
        complementaryContent: item.complementaryContent,
        options: item.options,
        board: item.board,
        examYear: item.examYear,
        contestName: item.contestName,
        institution: item.institution,
        position: item.position,
        subjectName: item.subjectName,
        topicPath: item.topicPath,
        fullTaxonomyPath: item.fullTaxonomyPath,
        officialAnswer: item.officialAnswer,
        isVoid: item.isVoid,
        userPractice: byKey.get(item.questionKey) ?? null,
      }));

    const topicsBySubject: Record<string, string[]> = {};
    for (const [subj, tSet] of topicsMap.entries()) {
      topicsBySubject[subj] = Array.from(tSet).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    }

    return {
      items: pageItems,
      totalCount,
      page: safePage,
      pageSize: filters.pageSize,
      totalPages,
      facets: {
        subjects: Array.from(subjectSet).sort((a, b) => a.localeCompare(b, 'pt-BR')),
        topicsBySubject,
        boards: Array.from(boardSet).sort((a, b) => a.localeCompare(b, 'pt-BR')),
        years: Array.from(yearSet).sort((a, b) => b - a),
        contests: Array.from(contestSet).sort((a, b) => a.localeCompare(b, 'pt-BR')),
        positions: Array.from(positionSet).sort((a, b) => a.localeCompare(b, 'pt-BR')),
        types: Array.from(typeSet),
      },
      userStats,
    };
  }

  async submitAnswer(
    userId: string,
    rawInput: SubmitPracticeAnswerInput,
  ): Promise<SubmitPracticeAnswerResultDto> {
    const input = submitPracticeAnswerSchema.parse(rawInput);
    const catalog = await this.loadDeduplicatedCatalog();
    const target = catalog.find((item) => item.questionKey === input.questionKey);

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

    const { userStats } = await this.loadUserResponsesMap(userId);

    return {
      questionKey: target.questionKey,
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
