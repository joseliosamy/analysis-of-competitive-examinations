import 'server-only';
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { invalidateTenantNotebooksCache } from '@/lib/cache/tags';
import { withTransaction, type AppDatabase } from '@/server/db';
import {
  examQuestions,
  qbQuestionOccurrences,
  savedFilterPresets,
  studyFolders,
  studyNotebookItems,
  studyNotebooks,
  userQuestionResponses,
  userQuestionStates,
} from '@/server/db/schema';
import { selectFilteredQuestionIds, type NotebookTenantContext } from './filter-engine';
import {
  NotebookFiltersSchema,
  NotebookGenerationOptionsSchema,
  type NotebookFiltersInput,
  type NotebookGenerationOptionsInput,
} from './schemas';

export class NotebookDomainError extends Error {
  constructor(
    public readonly code:
      | 'NOT_FOUND'
      | 'INVALID_INPUT'
      | 'CONFLICT'
      | 'RATE_LIMITED'
      | 'SERVICE_UNAVAILABLE',
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = 'NotebookDomainError';
  }
}

export interface StudyFolderSummaryDto {
  id: string;
  name: string;
  icon: string | null;
  deletedAt: Date | null;
  notebooksCount: number;
  totalQuestions: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface FolderPerformanceDto {
  folderId: string;
  notebooksCount: number;
  totalQuestions: number;
  solvedCount: number;
  correctCount: number;
  incorrectCount: number;
  accuracyPct: number | null;
}

export interface StudyNotebookSummaryDto {
  id: string;
  folderId: string;
  name: string;
  filtersJson: Record<string, unknown>;
  totalQuestions: number;
  currentIndex: number;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

function sqlNormalizedAnswerExpr(expr: ReturnType<typeof sql>) {
  return sql`CASE
    WHEN upper(trim(coalesce(${expr}, ''))) IN ('TRUE', 'C', 'CERTO') THEN 'C'
    WHEN upper(trim(coalesce(${expr}, ''))) IN ('FALSE', 'E', 'ERRADO') THEN 'E'
    ELSE upper(trim(coalesce(${expr}, '')))
  END`;
}

export class StudyNotebooksService {
  constructor(private readonly db: AppDatabase) {}

  // ===========================================================================
  // PASTAS (study_folders)
  // ===========================================================================

  async listFolders(
    ctx: NotebookTenantContext,
    options?: { includeDeleted?: boolean },
  ): Promise<StudyFolderSummaryDto[]> {
    const includeDeleted = Boolean(options?.includeDeleted);
    const folderWhere = includeDeleted
      ? and(eq(studyFolders.tenantId, ctx.tenantId), eq(studyFolders.userId, ctx.userId))
      : and(
          eq(studyFolders.tenantId, ctx.tenantId),
          eq(studyFolders.userId, ctx.userId),
          isNull(studyFolders.deletedAt),
        );

    const [folders, counts] = await Promise.all([
      this.db
        .select({
          id: studyFolders.id,
          name: studyFolders.name,
          icon: studyFolders.icon,
          deletedAt: studyFolders.deletedAt,
          createdAt: studyFolders.createdAt,
          updatedAt: studyFolders.updatedAt,
        })
        .from(studyFolders)
        .where(folderWhere)
        .orderBy(asc(studyFolders.name)),
      this.db
        .select({
          folderId: studyNotebooks.folderId,
          notebooksCount: sql<number>`count(*)::int`,
          totalQuestions: sql<number>`coalesce(sum(${studyNotebooks.totalQuestions}), 0)::int`,
        })
        .from(studyNotebooks)
        .where(
          and(
            eq(studyNotebooks.tenantId, ctx.tenantId),
            eq(studyNotebooks.userId, ctx.userId),
            isNull(studyNotebooks.deletedAt),
          ),
        )
        .groupBy(studyNotebooks.folderId),
    ]);

    const countByFolder = new Map(counts.map((c) => [c.folderId, c]));
    return folders.map((f) => ({
      ...f,
      notebooksCount: Number(countByFolder.get(f.id)?.notebooksCount ?? 0),
      totalQuestions: Number(countByFolder.get(f.id)?.totalQuestions ?? 0),
    }));
  }

  async createFolder(
    ctx: NotebookTenantContext,
    input: { name: string; icon?: string | null },
  ): Promise<StudyFolderSummaryDto> {
    const [created] = await this.db
      .insert(studyFolders)
      .values({
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        name: input.name.trim(),
        icon: input.icon ?? null,
      })
      .returning({
        id: studyFolders.id,
        name: studyFolders.name,
        icon: studyFolders.icon,
        deletedAt: studyFolders.deletedAt,
        createdAt: studyFolders.createdAt,
        updatedAt: studyFolders.updatedAt,
      });

    invalidateTenantNotebooksCache(ctx.tenantId);
    return {
      ...created!,
      notebooksCount: 0,
      totalQuestions: 0,
    };
  }

  async updateFolder(
    ctx: NotebookTenantContext,
    folderId: string,
    patch: { name?: string; icon?: string | null },
  ) {
    const [updated] = await this.db
      .update(studyFolders)
      .set({
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
        ...(patch.icon !== undefined ? { icon: patch.icon } : {}),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(studyFolders.id, folderId),
          eq(studyFolders.tenantId, ctx.tenantId),
          eq(studyFolders.userId, ctx.userId),
        ),
      )
      .returning({
        id: studyFolders.id,
        name: studyFolders.name,
        icon: studyFolders.icon,
        deletedAt: studyFolders.deletedAt,
        createdAt: studyFolders.createdAt,
        updatedAt: studyFolders.updatedAt,
      });

    if (!updated) {
      throw new NotebookDomainError('NOT_FOUND', 'Pasta não encontrada.', 404);
    }

    invalidateTenantNotebooksCache(ctx.tenantId);
    return updated;
  }

  async softDeleteFolder(ctx: NotebookTenantContext, folderId: string) {
    const now = new Date();
    const deleted = await withTransaction(this.db, async (tx) => {
      const [folder] = await tx
        .update(studyFolders)
        .set({ deletedAt: now, updatedAt: now })
        .where(
          and(
            eq(studyFolders.id, folderId),
            eq(studyFolders.tenantId, ctx.tenantId),
            eq(studyFolders.userId, ctx.userId),
            isNull(studyFolders.deletedAt),
          ),
        )
        .returning({ id: studyFolders.id, deletedAt: studyFolders.deletedAt });

      if (!folder) {
        return null;
      }

      await tx
        .update(studyNotebooks)
        .set({ deletedAt: now, updatedAt: now })
        .where(
          and(
            eq(studyNotebooks.folderId, folderId),
            eq(studyNotebooks.tenantId, ctx.tenantId),
            eq(studyNotebooks.userId, ctx.userId),
            isNull(studyNotebooks.deletedAt),
          ),
        );

      return folder;
    });

    if (!deleted) {
      throw new NotebookDomainError('NOT_FOUND', 'Pasta não encontrada.', 404);
    }

    invalidateTenantNotebooksCache(ctx.tenantId);
    return deleted;
  }

  async restoreFolder(ctx: NotebookTenantContext, folderId: string) {
    const now = new Date();
    const restored = await withTransaction(this.db, async (tx) => {
      const [folder] = await tx
        .update(studyFolders)
        .set({ deletedAt: null, updatedAt: now })
        .where(
          and(
            eq(studyFolders.id, folderId),
            eq(studyFolders.tenantId, ctx.tenantId),
            eq(studyFolders.userId, ctx.userId),
          ),
        )
        .returning({
          id: studyFolders.id,
          name: studyFolders.name,
          icon: studyFolders.icon,
          deletedAt: studyFolders.deletedAt,
          createdAt: studyFolders.createdAt,
          updatedAt: studyFolders.updatedAt,
        });

      if (!folder) return null;

      await tx
        .update(studyNotebooks)
        .set({ deletedAt: null, updatedAt: now })
        .where(
          and(
            eq(studyNotebooks.folderId, folderId),
            eq(studyNotebooks.tenantId, ctx.tenantId),
            eq(studyNotebooks.userId, ctx.userId),
            isNotNull(studyNotebooks.deletedAt),
          ),
        );

      return folder;
    });

    if (!restored) {
      throw new NotebookDomainError('NOT_FOUND', 'Pasta não encontrada.', 404);
    }

    invalidateTenantNotebooksCache(ctx.tenantId);
    return restored;
  }

  async permanentlyDeleteFolder(ctx: NotebookTenantContext, folderId: string) {
    const [deleted] = await this.db
      .delete(studyFolders)
      .where(
        and(
          eq(studyFolders.id, folderId),
          eq(studyFolders.tenantId, ctx.tenantId),
          eq(studyFolders.userId, ctx.userId),
        ),
      )
      .returning({ id: studyFolders.id });

    if (!deleted) {
      throw new NotebookDomainError('NOT_FOUND', 'Pasta não encontrada.', 404);
    }

    invalidateTenantNotebooksCache(ctx.tenantId);
    return { id: deleted.id, deletedPermanently: true };
  }

  async getFolderById(ctx: NotebookTenantContext, folderId: string) {
    const [folder] = await this.db
      .select({
        id: studyFolders.id,
        name: studyFolders.name,
        icon: studyFolders.icon,
        deletedAt: studyFolders.deletedAt,
        createdAt: studyFolders.createdAt,
        updatedAt: studyFolders.updatedAt,
      })
      .from(studyFolders)
      .where(
        and(
          eq(studyFolders.id, folderId),
          eq(studyFolders.tenantId, ctx.tenantId),
          eq(studyFolders.userId, ctx.userId),
          isNull(studyFolders.deletedAt),
        ),
      )
      .limit(1);

    if (!folder) {
      throw new NotebookDomainError('NOT_FOUND', 'Pasta não encontrada.', 404);
    }
    return folder;
  }

  async getTrashCount(ctx: NotebookTenantContext): Promise<number> {
    const [folderCountRows, nbCountRows] = await Promise.all([
      this.db
        .select({ total: sql<number>`count(*)::int` })
        .from(studyFolders)
        .where(
          and(
            eq(studyFolders.tenantId, ctx.tenantId),
            eq(studyFolders.userId, ctx.userId),
            isNotNull(studyFolders.deletedAt),
          ),
        ),
      this.db
        .select({ total: sql<number>`count(*)::int` })
        .from(studyNotebooks)
        .where(
          and(
            eq(studyNotebooks.tenantId, ctx.tenantId),
            eq(studyNotebooks.userId, ctx.userId),
            isNotNull(studyNotebooks.deletedAt),
          ),
        ),
    ]);

    return Number(folderCountRows[0]?.total ?? 0) + Number(nbCountRows[0]?.total ?? 0);
  }

  async listTrashSummary(ctx: NotebookTenantContext) {
    const [deletedFolders, deletedNotebooks, allFolders] = await Promise.all([
      this.db
        .select({
          id: studyFolders.id,
          name: studyFolders.name,
          icon: studyFolders.icon,
          deletedAt: studyFolders.deletedAt,
          createdAt: studyFolders.createdAt,
          updatedAt: studyFolders.updatedAt,
        })
        .from(studyFolders)
        .where(
          and(
            eq(studyFolders.tenantId, ctx.tenantId),
            eq(studyFolders.userId, ctx.userId),
            isNotNull(studyFolders.deletedAt),
          ),
        )
        .orderBy(desc(studyFolders.deletedAt)),
      this.db
        .select({
          id: studyNotebooks.id,
          folderId: studyNotebooks.folderId,
          name: studyNotebooks.name,
          filtersJson: studyNotebooks.filtersJson,
          totalQuestions: studyNotebooks.totalQuestions,
          currentIndex: studyNotebooks.currentIndex,
          deletedAt: studyNotebooks.deletedAt,
          createdAt: studyNotebooks.createdAt,
          updatedAt: studyNotebooks.updatedAt,
        })
        .from(studyNotebooks)
        .where(
          and(
            eq(studyNotebooks.tenantId, ctx.tenantId),
            eq(studyNotebooks.userId, ctx.userId),
            isNotNull(studyNotebooks.deletedAt),
          ),
        )
        .orderBy(desc(studyNotebooks.deletedAt)),
      this.db
        .select({
          id: studyFolders.id,
          name: studyFolders.name,
          deletedAt: studyFolders.deletedAt,
        })
        .from(studyFolders)
        .where(and(eq(studyFolders.tenantId, ctx.tenantId), eq(studyFolders.userId, ctx.userId))),
    ]);

    const folderNameById = new Map(allFolders.map((f) => [f.id, f.name]));
    const folderNbCounts = new Map<string, { count: number; totalQuestions: number }>();
    for (const nb of deletedNotebooks) {
      const cur = folderNbCounts.get(nb.folderId) ?? { count: 0, totalQuestions: 0 };
      cur.count += 1;
      cur.totalQuestions += nb.totalQuestions;
      folderNbCounts.set(nb.folderId, cur);
    }

    return {
      folders: deletedFolders.map((f) => ({
        ...f,
        notebooksCount: folderNbCounts.get(f.id)?.count ?? 0,
        totalQuestions: folderNbCounts.get(f.id)?.totalQuestions ?? 0,
      })),
      notebooks: deletedNotebooks.map((nb) => ({
        ...nb,
        folderName: folderNameById.get(nb.folderId) ?? 'Pasta removida',
      })),
      totalCount: deletedFolders.length + deletedNotebooks.length,
    };
  }

  async listNotebooksWithProgress(
    ctx: NotebookTenantContext,
    options?: { folderId?: string },
  ) {
    const notebooks = await this.listNotebooks(ctx, { folderId: options?.folderId });
    if (notebooks.length === 0) return [];

    const notebookIds = notebooks.map((n) => n.id);
    const notebookUuidList = sql.join(
      notebookIds.map((id) => sql`${id}::uuid`),
      sql`, `,
    );

    const hasUqs = sql`EXISTS (
      SELECT 1 FROM ${userQuestionStates} uqs
      WHERE uqs.tenant_id = ${ctx.tenantId}::uuid
        AND uqs.user_id = ${ctx.userId}::uuid
        AND uqs.question_id = sni.question_id
        AND uqs.attempts_count > 0
        AND uqs.last_is_correct IS NOT NULL
    )`;
    const hasUqr = sql`EXISTS (
      SELECT 1 FROM ${qbQuestionOccurrences} occ
      INNER JOIN ${userQuestionResponses} uqr
        ON uqr.source_question_id = occ.legacy_exam_question_id
      WHERE occ.question_id = sni.question_id
        AND uqr.user_id = ${ctx.userId}::uuid
        AND uqr.answer_state = 'ANSWERED'
    )`;
    const hasExam = sql`EXISTS (
      SELECT 1 FROM ${qbQuestionOccurrences} occ
      INNER JOIN ${examQuestions} eq ON eq.id = occ.legacy_exam_question_id
      WHERE occ.question_id = sni.question_id
        AND eq.user_id = ${ctx.userId}::uuid
        AND eq.answer_state = 'ANSWERED'
        AND eq.is_void = false
        AND eq.official_answer IS NOT NULL
    )`;

    const execResult = (await this.db.execute(sql`
      SELECT
        sni.notebook_id,
        count(*) FILTER (WHERE ${hasUqs} OR ${hasUqr} OR ${hasExam})::int AS solved_count
      FROM ${studyNotebookItems} sni
      WHERE sni.notebook_id IN (${notebookUuidList})
      GROUP BY sni.notebook_id
    `)) as {
      rows?: Array<{ notebook_id: string; solved_count: number }>;
    };

    const solvedByNb = new Map<string, number>();
    for (const r of execResult.rows ?? []) {
      solvedByNb.set(r.notebook_id, Number(r.solved_count ?? 0));
    }

    return notebooks.map((nb) => ({
      ...nb,
      solvedCount: solvedByNb.get(nb.id) ?? 0,
    }));
  }

  /**
   * Desempenho sob demanda de uma pasta ("Carregar desempenho"), retornando `accuracyPct: null`
   * quando o denominador for zero (BR-008).
   */
  async getFolderPerformance(
    ctx: NotebookTenantContext,
    folderId: string,
  ): Promise<FolderPerformanceDto> {
    const [folder] = await this.db
      .select({ id: studyFolders.id })
      .from(studyFolders)
      .where(
        and(
          eq(studyFolders.id, folderId),
          eq(studyFolders.tenantId, ctx.tenantId),
          eq(studyFolders.userId, ctx.userId),
          isNull(studyFolders.deletedAt),
        ),
      )
      .limit(1);

    if (!folder) {
      throw new NotebookDomainError('NOT_FOUND', 'Pasta não encontrada.', 404);
    }

    const activeNotebooks = await this.db
      .select({ id: studyNotebooks.id })
      .from(studyNotebooks)
      .where(
        and(
          eq(studyNotebooks.folderId, folderId),
          eq(studyNotebooks.tenantId, ctx.tenantId),
          eq(studyNotebooks.userId, ctx.userId),
          isNull(studyNotebooks.deletedAt),
        ),
      );

    if (activeNotebooks.length === 0) {
      return {
        folderId,
        notebooksCount: 0,
        totalQuestions: 0,
        solvedCount: 0,
        correctCount: 0,
        incorrectCount: 0,
        accuracyPct: null,
      };
    }

    const notebookIds = activeNotebooks.map((n) => n.id);
    const hasUqs = sql`EXISTS (
      SELECT 1 FROM ${userQuestionStates} uqs
      WHERE uqs.tenant_id = ${ctx.tenantId}::uuid
        AND uqs.user_id = ${ctx.userId}::uuid
        AND uqs.question_id = sni.question_id
        AND uqs.attempts_count > 0
        AND uqs.last_is_correct IS NOT NULL
    )`;
    const hasUqr = sql`EXISTS (
      SELECT 1 FROM ${qbQuestionOccurrences} occ
      INNER JOIN ${userQuestionResponses} uqr
        ON uqr.source_question_id = occ.legacy_exam_question_id
      WHERE occ.question_id = sni.question_id
        AND uqr.user_id = ${ctx.userId}::uuid
        AND uqr.answer_state = 'ANSWERED'
    )`;
    const hasExam = sql`EXISTS (
      SELECT 1 FROM ${qbQuestionOccurrences} occ
      INNER JOIN ${examQuestions} eq ON eq.id = occ.legacy_exam_question_id
      WHERE occ.question_id = sni.question_id
        AND eq.user_id = ${ctx.userId}::uuid
        AND eq.answer_state = 'ANSWERED'
        AND eq.is_void = false
        AND eq.official_answer IS NOT NULL
    )`;

    const isCorrect = sql`(
      (
        ${hasUqs}
        AND EXISTS (
          SELECT 1 FROM ${userQuestionStates} uqs
          WHERE uqs.tenant_id = ${ctx.tenantId}::uuid
            AND uqs.user_id = ${ctx.userId}::uuid
            AND uqs.question_id = sni.question_id
            AND uqs.attempts_count > 0
            AND uqs.last_is_correct = true
        )
      )
      OR (
        NOT ${hasUqs} AND ${hasUqr}
        AND EXISTS (
          SELECT 1 FROM ${qbQuestionOccurrences} occ
          INNER JOIN ${userQuestionResponses} uqr
            ON uqr.source_question_id = occ.legacy_exam_question_id
          WHERE occ.question_id = sni.question_id
            AND uqr.user_id = ${ctx.userId}::uuid
            AND uqr.answer_state = 'ANSWERED'
            AND uqr.outcome = 'CORRECT'
        )
      )
      OR (
        NOT ${hasUqs} AND NOT ${hasUqr}
        AND EXISTS (
          SELECT 1 FROM ${qbQuestionOccurrences} occ
          INNER JOIN ${examQuestions} eq ON eq.id = occ.legacy_exam_question_id
          WHERE occ.question_id = sni.question_id
            AND eq.user_id = ${ctx.userId}::uuid
            AND eq.answer_state = 'ANSWERED'
            AND eq.is_void = false
            AND eq.official_answer IS NOT NULL
            AND ${sqlNormalizedAnswerExpr(sql`eq.selected_answer`)} = ${sqlNormalizedAnswerExpr(sql`eq.official_answer`)}
        )
      )
    )`;

    const notebookUuidList = sql.join(
      notebookIds.map((id) => sql`${id}::uuid`),
      sql`, `,
    );

    const execResult = (await this.db.execute(sql`
      WITH distinct_questions AS (
        SELECT DISTINCT sni.question_id
        FROM ${studyNotebookItems} sni
        WHERE sni.notebook_id IN (${notebookUuidList})
      )
      SELECT
        count(*)::int AS total_questions,
        count(*) FILTER (WHERE ${hasUqs} OR ${hasUqr} OR ${hasExam})::int AS solved_count,
        count(*) FILTER (WHERE ${isCorrect})::int AS correct_count
      FROM distinct_questions sni
    `)) as {
      rows?: Array<{
        total_questions?: number;
        solved_count?: number;
        correct_count?: number;
      }>;
    };

    const row = execResult.rows?.[0] ?? {};
    const totalQuestions = Number(row.total_questions ?? 0);
    const solvedCount = Number(row.solved_count ?? 0);
    const correctCount = Number(row.correct_count ?? 0);
    const incorrectCount = Math.max(0, solvedCount - correctCount);
    const accuracyPct =
      solvedCount > 0 ? Math.round((correctCount / solvedCount) * 10000) / 100 : null;

    return {
      folderId,
      notebooksCount: activeNotebooks.length,
      totalQuestions,
      solvedCount,
      correctCount,
      incorrectCount,
      accuracyPct,
    };
  }

  // ===========================================================================
  // CADERNOS (study_notebooks + study_notebook_items)
  // ===========================================================================

  async listNotebooks(
    ctx: NotebookTenantContext,
    options?: { folderId?: string; includeDeleted?: boolean; onlyDeleted?: boolean },
  ): Promise<StudyNotebookSummaryDto[]> {
    const conds = [
      eq(studyNotebooks.tenantId, ctx.tenantId),
      eq(studyNotebooks.userId, ctx.userId),
    ];
    if (options?.folderId) {
      conds.push(eq(studyNotebooks.folderId, options.folderId));
    }
    if (options?.onlyDeleted) {
      conds.push(isNotNull(studyNotebooks.deletedAt));
    } else if (!options?.includeDeleted) {
      conds.push(isNull(studyNotebooks.deletedAt));
    }

    return this.db
      .select({
        id: studyNotebooks.id,
        folderId: studyNotebooks.folderId,
        name: studyNotebooks.name,
        filtersJson: studyNotebooks.filtersJson,
        totalQuestions: studyNotebooks.totalQuestions,
        currentIndex: studyNotebooks.currentIndex,
        deletedAt: studyNotebooks.deletedAt,
        createdAt: studyNotebooks.createdAt,
        updatedAt: studyNotebooks.updatedAt,
      })
      .from(studyNotebooks)
      .where(and(...conds))
      .orderBy(desc(studyNotebooks.updatedAt), asc(studyNotebooks.name));
  }

  async createNotebooksFromFilters(
    ctx: NotebookTenantContext,
    input: {
      folderId: string;
      name: string;
      filters: NotebookFiltersInput;
      generation?: NotebookGenerationOptionsInput;
    },
  ): Promise<{ notebooks: StudyNotebookSummaryDto[]; totalQuestionsMatched: number }> {
    const [folder] = await this.db
      .select({ id: studyFolders.id })
      .from(studyFolders)
      .where(
        and(
          eq(studyFolders.id, input.folderId),
          eq(studyFolders.tenantId, ctx.tenantId),
          eq(studyFolders.userId, ctx.userId),
          isNull(studyFolders.deletedAt),
        ),
      )
      .limit(1);

    if (!folder) {
      throw new NotebookDomainError('NOT_FOUND', 'Pasta de destino não encontrada.', 404);
    }

    const parsedFilters = NotebookFiltersSchema.parse(input.filters ?? {});
    const parsedGen = NotebookGenerationOptionsSchema.parse(input.generation ?? {});
    const questionIds = await selectFilteredQuestionIds(this.db, ctx, parsedFilters, parsedGen);

    const chunkSize = parsedGen.seriesChunkSize;
    const chunks: string[][] = [];
    if (chunkSize && chunkSize > 0 && questionIds.length > chunkSize) {
      for (let i = 0; i < questionIds.length; i += chunkSize) {
        chunks.push(questionIds.slice(i, i + chunkSize));
      }
    } else {
      chunks.push(questionIds);
    }

    const baseName = input.name.trim();
    const isSeries = chunks.length > 1;

    const createdNotebooks = await withTransaction(this.db, async (tx) => {
      const results: StudyNotebookSummaryDto[] = [];

      for (let cIdx = 0; cIdx < chunks.length; cIdx += 1) {
        const chunk = chunks[cIdx]!;
        const notebookName = isSeries ? `${baseName} — Parte ${cIdx + 1}` : baseName;

        const [nb] = await tx
          .insert(studyNotebooks)
          .values({
            tenantId: ctx.tenantId,
            userId: ctx.userId,
            folderId: folder.id,
            name: notebookName,
            filtersJson: parsedFilters as unknown as Record<string, unknown>,
            totalQuestions: chunk.length,
            currentIndex: 0,
          })
          .returning({
            id: studyNotebooks.id,
            folderId: studyNotebooks.folderId,
            name: studyNotebooks.name,
            filtersJson: studyNotebooks.filtersJson,
            totalQuestions: studyNotebooks.totalQuestions,
            currentIndex: studyNotebooks.currentIndex,
            deletedAt: studyNotebooks.deletedAt,
            createdAt: studyNotebooks.createdAt,
            updatedAt: studyNotebooks.updatedAt,
          });

        if (chunk.length > 0) {
          const itemRows = chunk.map((questionId, pos) => ({
            notebookId: nb!.id,
            questionId,
            position: pos,
          }));
          // Bulk insert em lotes para manter performance mesmo em cadernos grandes
          const BATCH = 500;
          for (let i = 0; i < itemRows.length; i += BATCH) {
            await tx.insert(studyNotebookItems).values(itemRows.slice(i, i + BATCH));
          }
        }

        results.push(nb!);
      }

      return results;
    });

    invalidateTenantNotebooksCache(ctx.tenantId);
    return {
      notebooks: createdNotebooks,
      totalQuestionsMatched: questionIds.length,
    };
  }

  async getNotebookById(ctx: NotebookTenantContext, notebookId: string) {
    const [notebook] = await this.db
      .select({
        id: studyNotebooks.id,
        folderId: studyNotebooks.folderId,
        name: studyNotebooks.name,
        filtersJson: studyNotebooks.filtersJson,
        totalQuestions: studyNotebooks.totalQuestions,
        currentIndex: studyNotebooks.currentIndex,
        deletedAt: studyNotebooks.deletedAt,
        createdAt: studyNotebooks.createdAt,
        updatedAt: studyNotebooks.updatedAt,
      })
      .from(studyNotebooks)
      .where(
        and(
          eq(studyNotebooks.id, notebookId),
          eq(studyNotebooks.tenantId, ctx.tenantId),
          eq(studyNotebooks.userId, ctx.userId),
        ),
      )
      .limit(1);

    if (!notebook) {
      throw new NotebookDomainError('NOT_FOUND', 'Caderno não encontrado.', 404);
    }

    const items = await this.db
      .select({
        id: studyNotebookItems.id,
        questionId: studyNotebookItems.questionId,
        position: studyNotebookItems.position,
      })
      .from(studyNotebookItems)
      .where(eq(studyNotebookItems.notebookId, notebookId))
      .orderBy(asc(studyNotebookItems.position));

    return { ...notebook, items };
  }

  async updateNotebook(
    ctx: NotebookTenantContext,
    notebookId: string,
    patch: { name?: string; folderId?: string; currentIndex?: number },
  ) {
    if (patch.folderId) {
      const [targetFolder] = await this.db
        .select({ id: studyFolders.id })
        .from(studyFolders)
        .where(
          and(
            eq(studyFolders.id, patch.folderId),
            eq(studyFolders.tenantId, ctx.tenantId),
            eq(studyFolders.userId, ctx.userId),
            isNull(studyFolders.deletedAt),
          ),
        )
        .limit(1);
      if (!targetFolder) {
        throw new NotebookDomainError('NOT_FOUND', 'Pasta de destino não encontrada.', 404);
      }
    }

    const [updated] = await this.db
      .update(studyNotebooks)
      .set({
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
        ...(patch.folderId !== undefined ? { folderId: patch.folderId } : {}),
        ...(patch.currentIndex !== undefined ? { currentIndex: patch.currentIndex } : {}),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(studyNotebooks.id, notebookId),
          eq(studyNotebooks.tenantId, ctx.tenantId),
          eq(studyNotebooks.userId, ctx.userId),
        ),
      )
      .returning({
        id: studyNotebooks.id,
        folderId: studyNotebooks.folderId,
        name: studyNotebooks.name,
        filtersJson: studyNotebooks.filtersJson,
        totalQuestions: studyNotebooks.totalQuestions,
        currentIndex: studyNotebooks.currentIndex,
        deletedAt: studyNotebooks.deletedAt,
        createdAt: studyNotebooks.createdAt,
        updatedAt: studyNotebooks.updatedAt,
      });

    if (!updated) {
      throw new NotebookDomainError('NOT_FOUND', 'Caderno não encontrado.', 404);
    }

    invalidateTenantNotebooksCache(ctx.tenantId);
    return updated;
  }

  async softDeleteNotebook(ctx: NotebookTenantContext, notebookId: string) {
    const [deleted] = await this.db
      .update(studyNotebooks)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(studyNotebooks.id, notebookId),
          eq(studyNotebooks.tenantId, ctx.tenantId),
          eq(studyNotebooks.userId, ctx.userId),
          isNull(studyNotebooks.deletedAt),
        ),
      )
      .returning({ id: studyNotebooks.id, deletedAt: studyNotebooks.deletedAt });

    if (!deleted) {
      throw new NotebookDomainError('NOT_FOUND', 'Caderno não encontrado.', 404);
    }

    invalidateTenantNotebooksCache(ctx.tenantId);
    return deleted;
  }

  async permanentlyDeleteNotebook(ctx: NotebookTenantContext, notebookId: string) {
    const [deleted] = await this.db
      .delete(studyNotebooks)
      .where(
        and(
          eq(studyNotebooks.id, notebookId),
          eq(studyNotebooks.tenantId, ctx.tenantId),
          eq(studyNotebooks.userId, ctx.userId),
        ),
      )
      .returning({ id: studyNotebooks.id });

    if (!deleted) {
      throw new NotebookDomainError('NOT_FOUND', 'Caderno não encontrado.', 404);
    }

    invalidateTenantNotebooksCache(ctx.tenantId);
    return { id: deleted.id, deletedPermanently: true };
  }

  async restoreNotebook(
    ctx: NotebookTenantContext,
    notebookId: string,
    targetFolderId?: string,
  ) {
    const restored = await withTransaction(this.db, async (tx) => {
      const [existing] = await tx
        .select({
          id: studyNotebooks.id,
          folderId: studyNotebooks.folderId,
        })
        .from(studyNotebooks)
        .where(
          and(
            eq(studyNotebooks.id, notebookId),
            eq(studyNotebooks.tenantId, ctx.tenantId),
            eq(studyNotebooks.userId, ctx.userId),
          ),
        )
        .limit(1);

      if (!existing) return null;

      let resolvedFolderId = existing.folderId;
      if (targetFolderId) {
        const [target] = await tx
          .select({ id: studyFolders.id })
          .from(studyFolders)
          .where(
            and(
              eq(studyFolders.id, targetFolderId),
              eq(studyFolders.tenantId, ctx.tenantId),
              eq(studyFolders.userId, ctx.userId),
              isNull(studyFolders.deletedAt),
            ),
          )
          .limit(1);
        if (!target) {
          throw new NotebookDomainError('NOT_FOUND', 'Pasta de destino não encontrada.', 404);
        }
        resolvedFolderId = target.id;
      } else {
        // Restaura a pasta pai caso ela tambem esteja na lixeira
        await tx
          .update(studyFolders)
          .set({ deletedAt: null, updatedAt: new Date() })
          .where(
            and(
              eq(studyFolders.id, existing.folderId),
              eq(studyFolders.tenantId, ctx.tenantId),
              eq(studyFolders.userId, ctx.userId),
              isNotNull(studyFolders.deletedAt),
            ),
          );
      }

      const [updated] = await tx
        .update(studyNotebooks)
        .set({
          folderId: resolvedFolderId,
          deletedAt: null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(studyNotebooks.id, notebookId),
            eq(studyNotebooks.tenantId, ctx.tenantId),
            eq(studyNotebooks.userId, ctx.userId),
          ),
        )
        .returning({
          id: studyNotebooks.id,
          folderId: studyNotebooks.folderId,
          name: studyNotebooks.name,
          filtersJson: studyNotebooks.filtersJson,
          totalQuestions: studyNotebooks.totalQuestions,
          currentIndex: studyNotebooks.currentIndex,
          deletedAt: studyNotebooks.deletedAt,
          createdAt: studyNotebooks.createdAt,
          updatedAt: studyNotebooks.updatedAt,
        });

      return updated ?? null;
    });

    if (!restored) {
      throw new NotebookDomainError('NOT_FOUND', 'Caderno não encontrado.', 404);
    }

    invalidateTenantNotebooksCache(ctx.tenantId);
    return restored;
  }

  // ===========================================================================
  // PRESETS DE FILTRO (saved_filter_presets)
  // ===========================================================================

  async listPresets(ctx: NotebookTenantContext) {
    return this.db
      .select({
        id: savedFilterPresets.id,
        name: savedFilterPresets.name,
        filtersJson: savedFilterPresets.filtersJson,
        createdAt: savedFilterPresets.createdAt,
        updatedAt: savedFilterPresets.updatedAt,
      })
      .from(savedFilterPresets)
      .where(
        and(
          eq(savedFilterPresets.tenantId, ctx.tenantId),
          eq(savedFilterPresets.userId, ctx.userId),
        ),
      )
      .orderBy(desc(savedFilterPresets.createdAt));
  }

  async createPreset(
    ctx: NotebookTenantContext,
    input: { name: string; filters: NotebookFiltersInput },
  ) {
    const parsedFilters = NotebookFiltersSchema.parse(input.filters ?? {});
    const [created] = await this.db
      .insert(savedFilterPresets)
      .values({
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        name: input.name.trim(),
        filtersJson: parsedFilters as unknown as Record<string, unknown>,
      })
      .returning({
        id: savedFilterPresets.id,
        name: savedFilterPresets.name,
        filtersJson: savedFilterPresets.filtersJson,
        createdAt: savedFilterPresets.createdAt,
        updatedAt: savedFilterPresets.updatedAt,
      });

    return created!;
  }

  async deletePreset(ctx: NotebookTenantContext, presetId: string) {
    const [deleted] = await this.db
      .delete(savedFilterPresets)
      .where(
        and(
          eq(savedFilterPresets.id, presetId),
          eq(savedFilterPresets.tenantId, ctx.tenantId),
          eq(savedFilterPresets.userId, ctx.userId),
        ),
      )
      .returning({ id: savedFilterPresets.id });

    if (!deleted) {
      throw new NotebookDomainError('NOT_FOUND', 'Preset de filtro não encontrado.', 404);
    }

    return deleted;
  }

  // ===========================================================================
  // ESTADO DO USUARIO POR QUESTAO (user_question_states)
  // ===========================================================================

  async upsertUserQuestionState(
    ctx: NotebookTenantContext,
    questionId: string,
    patch: {
      isFavorite?: boolean;
      attemptsCount?: number;
      correctCount?: number;
      lastAnswer?: string | null;
      lastIsCorrect?: boolean | null;
      personalNote?: string | null;
    },
  ) {
    const now = new Date();
    const [row] = await this.db
      .insert(userQuestionStates)
      .values({
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        questionId,
        isFavorite: patch.isFavorite ?? false,
        attemptsCount: patch.attemptsCount ?? 0,
        correctCount: patch.correctCount ?? 0,
        lastAnswer: patch.lastAnswer ?? null,
        lastIsCorrect: patch.lastIsCorrect ?? null,
        personalNote: patch.personalNote ?? null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          userQuestionStates.tenantId,
          userQuestionStates.userId,
          userQuestionStates.questionId,
        ],
        set: {
          ...(patch.isFavorite !== undefined ? { isFavorite: patch.isFavorite } : {}),
          ...(patch.attemptsCount !== undefined ? { attemptsCount: patch.attemptsCount } : {}),
          ...(patch.correctCount !== undefined ? { correctCount: patch.correctCount } : {}),
          ...(patch.lastAnswer !== undefined ? { lastAnswer: patch.lastAnswer } : {}),
          ...(patch.lastIsCorrect !== undefined ? { lastIsCorrect: patch.lastIsCorrect } : {}),
          ...(patch.personalNote !== undefined ? { personalNote: patch.personalNote } : {}),
          updatedAt: now,
        },
      })
      .returning();

    return row!;
  }

  async deleteNotebookItemsByIds(notebookId: string, questionIds: string[]) {
    if (questionIds.length === 0) return;
    await this.db
      .delete(studyNotebookItems)
      .where(
        and(
          eq(studyNotebookItems.notebookId, notebookId),
          inArray(studyNotebookItems.questionId, questionIds),
        ),
      );
  }
}
