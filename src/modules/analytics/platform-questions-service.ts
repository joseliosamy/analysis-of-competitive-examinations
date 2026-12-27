import 'server-only';
import { and, asc, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import type { AppDatabase } from '@/server/db';
import {
  qbQuestionOccurrences,
  qbQuestions,
  questionClassifications,
  studyFolders,
  studyNotebookItems,
  studyNotebooks,
  subjects,
  topicNodes,
  userQuestionStates,
} from '@/server/db/schema';
import {
  type PlatformPeriodValue,
  type PlatformQuestionsFilterInput,
  platformQuestionsFilterSchema,
} from './schemas';

export interface PlatformTopicBreakdownItem {
  topicName: string;
  resolvedCount: number;
  correctCount: number;
  incorrectCount: number;
  accuracyPct: number | null;
}

export interface PlatformSubjectBreakdownItem {
  subjectName: string;
  resolvedCount: number;
  correctCount: number;
  incorrectCount: number;
  accuracyPct: number | null;
  topics: PlatformTopicBreakdownItem[];
}

export interface PlatformDailyVolumePoint {
  date: string;
  resolved: number;
  correct: number;
  incorrect: number;
}

export interface PlatformQuestionsAnalyticsDto {
  generatedAt: string;
  activeFilters: {
    period: PlatformPeriodValue;
    folderId: string | null;
    notebookId: string | null;
  };
  availableFilters: {
    folders: Array<{ id: string; name: string }>;
    notebooks: Array<{ id: string; folderId: string; name: string; totalQuestions: number }>;
  };
  overview: {
    totalResolved: number;
    totalAttempts: number;
    correctCount: number;
    incorrectCount: number;
    accuracyPct: number | null;
    favoritesCount: number;
  };
  dailyVolume: PlatformDailyVolumePoint[];
  subjects: PlatformSubjectBreakdownItem[];
}

function resolveCutoffDate(period: PlatformPeriodValue, now: Date = new Date()): Date | null {
  if (period === 'all') return null;
  const days = period === '7d' ? 7 : period === '30d' ? 30 : 90;
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

function extractComplementaryTaxonomy(raw: unknown): {
  subjectName: string | null;
  topicName: string | null;
} {
  if (!raw || typeof raw !== 'object') {
    return { subjectName: null, topicName: null };
  }
  const rec = raw as Record<string, unknown>;
  const subjectName =
    typeof rec.subjectName === 'string' && rec.subjectName.trim()
      ? rec.subjectName.trim()
      : typeof rec.subject === 'string' && rec.subject.trim()
        ? rec.subject.trim()
        : null;
  const topicName =
    typeof rec.topicPath === 'string' && rec.topicPath.trim()
      ? rec.topicPath.trim()
      : Array.isArray(rec.topicPath) && rec.topicPath.length > 0
        ? rec.topicPath
            .map((v) => String(v).trim())
            .filter(Boolean)
            .join(' › ')
        : null;
  return { subjectName, topicName };
}

function calcAccuracy(correct: number, resolved: number): number | null {
  if (resolved <= 0) return null;
  return Number(((correct / resolved) * 100).toFixed(1));
}

/**
 * Estatisticas exclusivas das Questoes da Plataforma (Cadernos / Banco de Questoes).
 * Totalmente isolado por `tenantId` / `userId` e NUNCA mistura `exam_questions` (Provas Corrigidas).
 */
export class PlatformQuestionsAnalyticsService {
  constructor(private readonly db: AppDatabase) {}

  async getAnalytics(
    userId: string,
    rawFilters?: Partial<PlatformQuestionsFilterInput>,
  ): Promise<PlatformQuestionsAnalyticsDto> {
    const filters = platformQuestionsFilterSchema.parse(rawFilters ?? {});
    const cutoff = resolveCutoffDate(filters.period);

    const [folders, notebooks] = await Promise.all([
      this.db
        .select({ id: studyFolders.id, name: studyFolders.name })
        .from(studyFolders)
        .where(
          and(
            eq(studyFolders.tenantId, userId),
            eq(studyFolders.userId, userId),
            isNull(studyFolders.deletedAt),
          ),
        )
        .orderBy(asc(studyFolders.name)),
      this.db
        .select({
          id: studyNotebooks.id,
          folderId: studyNotebooks.folderId,
          name: studyNotebooks.name,
          totalQuestions: studyNotebooks.totalQuestions,
        })
        .from(studyNotebooks)
        .where(
          and(
            eq(studyNotebooks.tenantId, userId),
            eq(studyNotebooks.userId, userId),
            isNull(studyNotebooks.deletedAt),
          ),
        )
        .orderBy(asc(studyNotebooks.name)),
    ]);

    // Resolve escopo opcional de questionIds por pasta/caderno do proprio tenant
    let scopedQuestionIds: string[] | null = null;
    if (filters.notebookId || filters.folderId) {
      const targetNotebookIds = filters.notebookId
        ? notebooks.filter((n) => n.id === filters.notebookId).map((n) => n.id)
        : notebooks.filter((n) => n.folderId === filters.folderId).map((n) => n.id);

      if (targetNotebookIds.length === 0) {
        scopedQuestionIds = [];
      } else {
        const nbItems = await this.db
          .select({ questionId: studyNotebookItems.questionId })
          .from(studyNotebookItems)
          .where(inArray(studyNotebookItems.notebookId, targetNotebookIds));
        scopedQuestionIds = Array.from(new Set(nbItems.map((i) => i.questionId)));
      }
    }

    const baseWhere = [
      eq(userQuestionStates.tenantId, userId),
      eq(userQuestionStates.userId, userId),
      sql`${userQuestionStates.attemptsCount} > 0`,
    ];
    if (cutoff) baseWhere.push(gte(userQuestionStates.updatedAt, cutoff));
    if (scopedQuestionIds !== null) {
      if (scopedQuestionIds.length === 0) {
        return {
          generatedAt: new Date().toISOString(),
          activeFilters: {
            period: filters.period,
            folderId: filters.folderId ?? null,
            notebookId: filters.notebookId ?? null,
          },
          availableFilters: { folders, notebooks },
          overview: {
            totalResolved: 0,
            totalAttempts: 0,
            correctCount: 0,
            incorrectCount: 0,
            accuracyPct: null,
            favoritesCount: 0,
          },
          dailyVolume: [],
          subjects: [],
        };
      }
      baseWhere.push(inArray(userQuestionStates.questionId, scopedQuestionIds));
    }

    const [stateRows, favoritesRows] = await Promise.all([
      this.db
        .select({
          questionId: userQuestionStates.questionId,
          attemptsCount: userQuestionStates.attemptsCount,
          lastIsCorrect: userQuestionStates.lastIsCorrect,
          isFavorite: userQuestionStates.isFavorite,
          updatedAt: userQuestionStates.updatedAt,
          complementaryJson: qbQuestions.complementaryJson,
        })
        .from(userQuestionStates)
        .innerJoin(qbQuestions, eq(userQuestionStates.questionId, qbQuestions.id))
        .where(and(...baseWhere))
        .orderBy(desc(userQuestionStates.updatedAt)),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(userQuestionStates)
        .where(
          and(
            eq(userQuestionStates.tenantId, userId),
            eq(userQuestionStates.userId, userId),
            eq(userQuestionStates.isFavorite, true),
          ),
        ),
    ]);

    const questionIds = stateRows.map((r) => r.questionId);
    const taxonomyByQid = new Map<string, { subjectName: string; topicName: string | null }>();

    if (questionIds.length > 0) {
      const taxRows = await this.db
        .select({
          questionId: qbQuestionOccurrences.questionId,
          subjectName: subjects.name,
          topicName: topicNodes.name,
        })
        .from(qbQuestionOccurrences)
        .innerJoin(
          questionClassifications,
          and(
            eq(qbQuestionOccurrences.legacyExamQuestionId, questionClassifications.examQuestionId),
            eq(questionClassifications.isPrimary, true),
          ),
        )
        .innerJoin(subjects, eq(questionClassifications.subjectId, subjects.id))
        .leftJoin(topicNodes, eq(questionClassifications.topicNodeId, topicNodes.id))
        .where(inArray(qbQuestionOccurrences.questionId, questionIds));

      for (const row of taxRows) {
        if (!taxonomyByQid.has(row.questionId)) {
          taxonomyByQid.set(row.questionId, {
            subjectName: row.subjectName,
            topicName: row.topicName,
          });
        }
      }
    }

    let totalResolved = 0;
    let totalAttempts = 0;
    let correctCount = 0;
    let incorrectCount = 0;

    const dailyMap = new Map<string, { resolved: number; correct: number; incorrect: number }>();
    const subjectMap = new Map<
      string,
      {
        resolved: number;
        correct: number;
        incorrect: number;
        topics: Map<string, { resolved: number; correct: number; incorrect: number }>;
      }
    >();

    for (const row of stateRows) {
      if (row.lastIsCorrect === null) continue; // ignora anuladas sem resultado valido
      totalResolved += 1;
      totalAttempts += Number(row.attemptsCount);
      const isRight = row.lastIsCorrect === true;
      if (isRight) correctCount += 1;
      else incorrectCount += 1;

      const dayKey = row.updatedAt.toISOString().slice(0, 10);
      const dayBucket = dailyMap.get(dayKey) ?? { resolved: 0, correct: 0, incorrect: 0 };
      dayBucket.resolved += 1;
      if (isRight) dayBucket.correct += 1;
      else dayBucket.incorrect += 1;
      dailyMap.set(dayKey, dayBucket);

      const linkedTax = taxonomyByQid.get(row.questionId);
      const fallbackTax = extractComplementaryTaxonomy(row.complementaryJson);
      const subjectName = linkedTax?.subjectName ?? fallbackTax.subjectName ?? 'Sem matéria';
      const topicName = linkedTax?.topicName ?? fallbackTax.topicName ?? 'Geral';

      const subBucket = subjectMap.get(subjectName) ?? {
        resolved: 0,
        correct: 0,
        incorrect: 0,
        topics: new Map(),
      };
      subBucket.resolved += 1;
      if (isRight) subBucket.correct += 1;
      else subBucket.incorrect += 1;

      const topicBucket = subBucket.topics.get(topicName) ?? {
        resolved: 0,
        correct: 0,
        incorrect: 0,
      };
      topicBucket.resolved += 1;
      if (isRight) topicBucket.correct += 1;
      else topicBucket.incorrect += 1;
      subBucket.topics.set(topicName, topicBucket);
      subjectMap.set(subjectName, subBucket);
    }

    const dailyVolume: PlatformDailyVolumePoint[] = Array.from(dailyMap.entries())
      .map(([date, val]) => ({ date, ...val }))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-14);

    const subjectList: PlatformSubjectBreakdownItem[] = Array.from(subjectMap.entries())
      .map(([subjectName, s]) => ({
        subjectName,
        resolvedCount: s.resolved,
        correctCount: s.correct,
        incorrectCount: s.incorrect,
        accuracyPct: calcAccuracy(s.correct, s.resolved),
        topics: Array.from(s.topics.entries())
          .map(([topicName, t]) => ({
            topicName,
            resolvedCount: t.resolved,
            correctCount: t.correct,
            incorrectCount: t.incorrect,
            accuracyPct: calcAccuracy(t.correct, t.resolved),
          }))
          .sort((a, b) => b.resolvedCount - a.resolvedCount),
      }))
      .sort((a, b) => b.resolvedCount - a.resolvedCount);

    return {
      generatedAt: new Date().toISOString(),
      activeFilters: {
        period: filters.period,
        folderId: filters.folderId ?? null,
        notebookId: filters.notebookId ?? null,
      },
      availableFilters: { folders, notebooks },
      overview: {
        totalResolved,
        totalAttempts,
        correctCount,
        incorrectCount,
        accuracyPct: calcAccuracy(correctCount, totalResolved),
        favoritesCount: Number(favoritesRows[0]?.count ?? 0),
      },
      dailyVolume,
      subjects: subjectList,
    };
  }
}
