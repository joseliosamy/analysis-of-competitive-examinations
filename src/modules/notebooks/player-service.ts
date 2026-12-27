import 'server-only';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type {
  AiCommentaryResponseDto,
  NotebookPlayerBootstrapDto,
  NotebookSummaryDto,
  NotebookSummarySubjectDto,
  PlayerFolderOptionDto,
  PlayerIndexItemDto,
  PlayerQuestionDto,
  PlayerQuestionMaterialDto,
  PlayerQuestionOptionDto,
  PlayerQuestionStatus,
  PlayerQuestionUserStateDto,
  SubmitAnswerResponseDto,
} from '@/components/questoes/notebooks/player/player-types';
import { invalidateTenantNotebooksCache } from '@/lib/cache/tags';
import {
  callGeminiWithRetry,
  resolveGeminiFallbackModels,
} from '@/modules/processing/gemini-client';
import { UsageTelemetryService } from '@/modules/usage/service';
import { withTransaction, type AppDatabase } from '@/server/db';
import {
  examQuestions,
  qbAnswerKeyItems,
  qbAnswerKeyVersions,
  qbMaterials,
  qbQuestionMaterials,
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
import { parseServerEnv } from '@/server/env';
import type { NotebookTenantContext } from './filter-engine';
import type {
  CreateWrongQuestionsNotebookInput,
  SubmitNotebookAnswerInput,
  UpdateNotebookQuestionStateInput,
} from './schemas';
import { NotebookDomainError } from './service';

export interface AiCommentaryDeps {
  fetchFn?: typeof fetch;
  apiKey?: string | null;
  model?: string;
}

/**
 * Normaliza respostas de Certo/Errado e Multipla Escolha para formato canonico.
 */
export function normalizeStudyAnswer(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const upper = raw.trim().toUpperCase();
  if (!upper) return null;
  if (upper === 'TRUE' || upper === 'C' || upper === 'CERTO') return 'C';
  if (upper === 'FALSE' || upper === 'E' || upper === 'ERRADO') return 'E';
  return upper;
}

/**
 * Normaliza `qb_questions.options_json` (pode vir como tuplas `[key, text]`,
 * objetos `{ key, text }` ou mapa `{ A: "...", B: "..." }`).
 */
export function normalizeQuestionOptions(
  raw: unknown,
  questionType: string,
): PlayerQuestionOptionDto[] {
  const out: PlayerQuestionOptionDto[] = [];

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (Array.isArray(item) && item.length >= 2) {
        const key = String(item[0] ?? '').trim().toUpperCase();
        const text = item[1] === null || item[1] === undefined ? '' : String(item[1]).trim();
        if (key) out.push({ key, text });
      } else if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const rawKey = rec.key ?? rec.label ?? rec.letter;
        const rawText = rec.text ?? rec.value ?? rec.content ?? '';
        const key = rawKey ? String(rawKey).trim().toUpperCase() : '';
        const text = rawText === null || rawText === undefined ? '' : String(rawText).trim();
        if (key) out.push({ key, text });
      }
    }
  } else if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      const key = k.trim().toUpperCase();
      if (!key) continue;
      out.push({ key, text: v === null || v === undefined ? '' : String(v).trim() });
    }
  }

  if (out.length === 0 && questionType === 'TRUE_FALSE') {
    return [
      { key: 'C', text: 'Certo' },
      { key: 'E', text: 'Errado' },
    ];
  }

  return out;
}

function extractComplementaryText(complementaryJson: unknown): string | null {
  if (!complementaryJson || typeof complementaryJson !== 'object') return null;
  const rec = complementaryJson as Record<string, unknown>;
  const candidates = [rec.associatedText, rec.sharedText, rec.contextText, rec.text];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim().length > 0) {
      return candidate.trim();
    }
  }
  return null;
}

function extractComplementaryTaxonomy(complementaryJson: unknown): {
  subjectName: string | null;
  topicPath: string | null;
} {
  if (!complementaryJson || typeof complementaryJson !== 'object') {
    return { subjectName: null, topicPath: null };
  }
  const rec = complementaryJson as Record<string, unknown>;
  const subjectName =
    typeof rec.subjectName === 'string' && rec.subjectName.trim()
      ? rec.subjectName.trim()
      : typeof rec.subject === 'string' && rec.subject.trim()
        ? rec.subject.trim()
        : null;
  const topicPath =
    typeof rec.topicPath === 'string' && rec.topicPath.trim()
      ? rec.topicPath.trim()
      : Array.isArray(rec.topicPath) && rec.topicPath.length > 0
        ? rec.topicPath.map((v) => String(v).trim()).filter(Boolean).join(' > ')
        : null;
  return { subjectName, topicPath };
}

function extractAcceptedAnswerValue(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string') return raw.trim() || null;
  if (typeof raw === 'object') {
    const rec = raw as Record<string, unknown>;
    if (typeof rec.value === 'string' && rec.value.trim()) return rec.value.trim();
    if (typeof rec.answer === 'string' && rec.answer.trim()) return rec.answer.trim();
  }
  return null;
}

function clampIndex(index: number, totalQuestions: number): number {
  if (totalQuestions <= 0) return 0;
  return Math.min(Math.max(0, index), totalQuestions - 1);
}

function computeStatusFromState(
  isVoid: boolean,
  attemptsCount: number,
  lastIsCorrect: boolean | null,
): PlayerQuestionStatus {
  if (isVoid) return 'VOID';
  if (attemptsCount > 0 && lastIsCorrect === true) return 'CORRECT';
  if (attemptsCount > 0 && lastIsCorrect === false) return 'INCORRECT';
  return 'UNSOLVED';
}

export class NotebookPlayerService {
  constructor(private readonly db: AppDatabase) {}

  private async requireOwnedNotebook(ctx: NotebookTenantContext, notebookId: string) {
    const rows = await this.db
      .select({
        id: studyNotebooks.id,
        folderId: studyNotebooks.folderId,
        folderName: studyFolders.name,
        name: studyNotebooks.name,
        totalQuestions: studyNotebooks.totalQuestions,
        currentIndex: studyNotebooks.currentIndex,
      })
      .from(studyNotebooks)
      .innerJoin(studyFolders, eq(studyNotebooks.folderId, studyFolders.id))
      .where(
        and(
          eq(studyNotebooks.id, notebookId),
          eq(studyNotebooks.tenantId, ctx.tenantId),
          eq(studyNotebooks.userId, ctx.userId),
          isNull(studyNotebooks.deletedAt),
        ),
      )
      .limit(1);

    const notebook = rows[0];
    if (!notebook) {
      throw new NotebookDomainError('NOT_FOUND', 'Caderno não encontrado.', 404);
    }
    return notebook;
  }

  private async assertQuestionInNotebook(notebookId: string, questionId: string) {
    const rows = await this.db
      .select({ position: studyNotebookItems.position })
      .from(studyNotebookItems)
      .where(
        and(
          eq(studyNotebookItems.notebookId, notebookId),
          eq(studyNotebookItems.questionId, questionId),
        ),
      )
      .limit(1);

    if (!rows[0]) {
      throw new NotebookDomainError(
        'NOT_FOUND',
        'Questão não pertence a este caderno.',
        404,
      );
    }
    return rows[0];
  }

  private async resolveOfficialKey(questionId: string): Promise<{
    officialAnswer: string | null;
    isVoid: boolean;
  }> {
    const [qbKeyRows, legacyKeyRows] = await Promise.all([
      this.db
        .select({
          isVoid: qbAnswerKeyItems.isVoid,
          acceptedAnswerJson: qbAnswerKeyItems.acceptedAnswerJson,
        })
        .from(qbAnswerKeyItems)
        .innerJoin(
          qbAnswerKeyVersions,
          eq(qbAnswerKeyItems.answerKeyVersionId, qbAnswerKeyVersions.id),
        )
        .where(
          and(
            eq(qbAnswerKeyItems.questionId, questionId),
            eq(qbAnswerKeyVersions.isCurrent, true),
          ),
        )
        .orderBy(desc(qbAnswerKeyVersions.createdAt))
        .limit(1),
      this.db
        .select({
          isVoid: examQuestions.isVoid,
          officialAnswer: examQuestions.officialAnswer,
        })
        .from(qbQuestionOccurrences)
        .innerJoin(examQuestions, eq(qbQuestionOccurrences.legacyExamQuestionId, examQuestions.id))
        .where(eq(qbQuestionOccurrences.questionId, questionId))
        .orderBy(desc(qbQuestionOccurrences.createdAt))
        .limit(1),
    ]);

    const qbKey = qbKeyRows[0];
    if (qbKey) {
      const value = extractAcceptedAnswerValue(qbKey.acceptedAnswerJson);
      if (qbKey.isVoid || value !== null) {
        return {
          isVoid: qbKey.isVoid,
          officialAnswer: qbKey.isVoid ? null : normalizeStudyAnswer(value),
        };
      }
    }

    const legacy = legacyKeyRows[0];
    if (legacy) {
      return {
        isVoid: legacy.isVoid,
        officialAnswer: legacy.isVoid ? null : normalizeStudyAnswer(legacy.officialAnswer),
      };
    }

    return { isVoid: false, officialAnswer: null };
  }

  private async loadFullQuestion(
    ctx: NotebookTenantContext,
    position: number,
    questionId: string,
  ): Promise<PlayerQuestionDto> {
    const [questionRows, materialRows, keyInfo, taxonomyRows, stateRows] = await Promise.all([
      this.db
        .select({
          id: qbQuestions.id,
          questionType: qbQuestions.questionType,
          statement: qbQuestions.statement,
          optionsJson: qbQuestions.optionsJson,
          complementaryJson: qbQuestions.complementaryJson,
          board: qbQuestions.board,
          institution: qbQuestions.institution,
          contestName: qbQuestions.contestName,
          positionName: qbQuestions.positionName,
          examYear: qbQuestions.examYear,
          isOutdated: qbQuestions.isOutdated,
          difficultyLevel: qbQuestions.difficultyLevel,
          aiCommentary: qbQuestions.aiCommentary,
        })
        .from(qbQuestions)
        .where(eq(qbQuestions.id, questionId))
        .limit(1),
      this.db
        .select({
          id: qbMaterials.id,
          title: qbMaterials.title,
          materialType: qbMaterials.materialType,
          content: qbMaterials.content,
        })
        .from(qbQuestionMaterials)
        .innerJoin(qbMaterials, eq(qbQuestionMaterials.materialId, qbMaterials.id))
        .where(eq(qbQuestionMaterials.questionId, questionId))
        .orderBy(asc(qbQuestionMaterials.sortOrder)),
      this.resolveOfficialKey(questionId),
      this.db
        .select({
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
        .where(eq(qbQuestionOccurrences.questionId, questionId))
        .orderBy(desc(qbQuestionOccurrences.createdAt))
        .limit(1),
      this.db
        .select({
          isFavorite: userQuestionStates.isFavorite,
          attemptsCount: userQuestionStates.attemptsCount,
          correctCount: userQuestionStates.correctCount,
          lastAnswer: userQuestionStates.lastAnswer,
          lastIsCorrect: userQuestionStates.lastIsCorrect,
          personalNote: userQuestionStates.personalNote,
        })
        .from(userQuestionStates)
        .where(
          and(
            eq(userQuestionStates.tenantId, ctx.tenantId),
            eq(userQuestionStates.userId, ctx.userId),
            eq(userQuestionStates.questionId, questionId),
          ),
        )
        .limit(1),
    ]);

    const q = questionRows[0];
    if (!q) {
      throw new NotebookDomainError('NOT_FOUND', 'Questão não encontrada.', 404);
    }

    const materials: PlayerQuestionMaterialDto[] = materialRows.map((m) => ({
      id: m.id,
      title: m.title,
      materialType: m.materialType,
      content: m.content,
    }));

    const compText = extractComplementaryText(q.complementaryJson);
    if (compText && !materials.some((m) => m.content.trim() === compText)) {
      materials.push({
        id: `comp-${q.id}`,
        title: 'Texto de apoio',
        materialType: 'TEXT',
        content: compText,
      });
    }

    const fallbackTax = extractComplementaryTaxonomy(q.complementaryJson);
    const taxRow = taxonomyRows[0];
    const subjectName = taxRow?.subjectName ?? fallbackTax.subjectName;
    const topicPath = taxRow?.topicName ?? fallbackTax.topicPath;

    const rawState = stateRows[0];
    const userState: PlayerQuestionUserStateDto = {
      isFavorite: rawState?.isFavorite ?? false,
      attemptsCount: rawState?.attemptsCount ?? 0,
      correctCount: rawState?.correctCount ?? 0,
      lastAnswer: rawState?.lastAnswer ?? null,
      lastIsCorrect: rawState?.lastIsCorrect ?? null,
      personalNote: rawState?.personalNote ?? null,
    };

    // Ocultar o gabarito oficial ate o usuario responder (evita vazar no Network tab).
    const revealAnswer = userState.attemptsCount > 0 || keyInfo.isVoid;

    return {
      position,
      questionId: q.id,
      questionType: q.questionType,
      statement: q.statement,
      options: normalizeQuestionOptions(q.optionsJson, q.questionType),
      materials,
      board: q.board,
      institution: q.institution,
      contestName: q.contestName,
      positionName: q.positionName,
      examYear: q.examYear,
      subjectName,
      topicPath,
      isOutdated: q.isOutdated,
      isVoid: keyInfo.isVoid,
      difficultyLevel: q.difficultyLevel,
      officialAnswer: revealAnswer ? keyInfo.officialAnswer : null,
      aiCommentary: q.aiCommentary,
      userState,
    };
  }

  /**
   * Bootstrap enxuto para SSR em `/questoes/cadernos/[notebookId]`:
   * carrega metadados + indice leve de TODOS os itens (sem enunciados) +
   * conteudo completo APENAS da questao atual (`current_index`).
   */
  async getNotebookPlayerBootstrap(
    ctx: NotebookTenantContext,
    notebookId: string,
  ): Promise<NotebookPlayerBootstrapDto> {
    const [notebook, indexRows, folderRows] = await Promise.all([
      this.requireOwnedNotebook(ctx, notebookId),
      this.db
        .select({
          position: studyNotebookItems.position,
          questionId: studyNotebookItems.questionId,
          isFavorite: sql<boolean>`coalesce(${userQuestionStates.isFavorite}, false)`,
          attemptsCount: sql<number>`coalesce(${userQuestionStates.attemptsCount}, 0)::int`,
          lastIsCorrect: userQuestionStates.lastIsCorrect,
          isVoidQb: sql<boolean>`EXISTS (
            SELECT 1
            FROM qb_answer_key_items aki
            INNER JOIN qb_answer_key_versions akv ON akv.id = aki.answer_key_version_id
            WHERE aki.question_id = ${studyNotebookItems.questionId}
              AND akv.is_current = true
              AND aki.is_void = true
          )`,
          isVoidLegacy: sql<boolean>`EXISTS (
            SELECT 1
            FROM qb_question_occurrences occ
            INNER JOIN exam_questions eq_leg ON eq_leg.id = occ.legacy_exam_question_id
            WHERE occ.question_id = ${studyNotebookItems.questionId}
              AND eq_leg.is_void = true
          )`,
        })
        .from(studyNotebookItems)
        .leftJoin(
          userQuestionStates,
          and(
            eq(userQuestionStates.questionId, studyNotebookItems.questionId),
            eq(userQuestionStates.tenantId, ctx.tenantId),
            eq(userQuestionStates.userId, ctx.userId),
          ),
        )
        .where(eq(studyNotebookItems.notebookId, notebookId))
        .orderBy(asc(studyNotebookItems.position)),
      this.db
        .select({
          id: studyFolders.id,
          name: studyFolders.name,
        })
        .from(studyFolders)
        .where(
          and(
            eq(studyFolders.tenantId, ctx.tenantId),
            eq(studyFolders.userId, ctx.userId),
            isNull(studyFolders.deletedAt),
          ),
        )
        .orderBy(asc(studyFolders.name)),
    ]);

    const items: PlayerIndexItemDto[] = indexRows.map((row) => ({
      position: row.position,
      questionId: row.questionId,
      isFavorite: Boolean(row.isFavorite),
      status: computeStatusFromState(
        Boolean(row.isVoidQb || row.isVoidLegacy),
        Number(row.attemptsCount),
        row.lastIsCorrect,
      ),
    }));

    const safeIndex = clampIndex(notebook.currentIndex, items.length);
    const currentItem = items[safeIndex];
    const initialQuestion = currentItem
      ? await this.loadFullQuestion(ctx, currentItem.position, currentItem.questionId)
      : null;

    const folders: PlayerFolderOptionDto[] = folderRows.map((f) => ({
      id: f.id,
      name: f.name,
    }));

    return {
      notebook: {
        id: notebook.id,
        folderId: notebook.folderId,
        folderName: notebook.folderName,
        name: notebook.name,
        totalQuestions: items.length,
        currentIndex: safeIndex,
      },
      items,
      currentIndex: safeIndex,
      initialQuestion,
      folders,
    };
  }

  async getQuestionAtPosition(
    ctx: NotebookTenantContext,
    notebookId: string,
    position: number,
  ): Promise<PlayerQuestionDto> {
    await this.requireOwnedNotebook(ctx, notebookId);

    if (!Number.isInteger(position) || position < 0) {
      throw new NotebookDomainError('INVALID_INPUT', 'Posição inválida.', 400);
    }

    const itemRows = await this.db
      .select({
        position: studyNotebookItems.position,
        questionId: studyNotebookItems.questionId,
      })
      .from(studyNotebookItems)
      .where(
        and(
          eq(studyNotebookItems.notebookId, notebookId),
          eq(studyNotebookItems.position, position),
        ),
      )
      .limit(1);

    const item = itemRows[0];
    if (!item) {
      throw new NotebookDomainError(
        'NOT_FOUND',
        'Questão não encontrada nesta posição do caderno.',
        404,
      );
    }

    return this.loadFullQuestion(ctx, item.position, item.questionId);
  }

  async submitAnswer(
    ctx: NotebookTenantContext,
    notebookId: string,
    input: SubmitNotebookAnswerInput,
  ): Promise<SubmitAnswerResponseDto> {
    const notebook = await this.requireOwnedNotebook(ctx, notebookId);
    await this.assertQuestionInNotebook(notebookId, input.questionId);

    const keyInfo = await this.resolveOfficialKey(input.questionId);
    const selectedAnswer = normalizeStudyAnswer(input.selectedAnswer);
    if (!selectedAnswer) {
      throw new NotebookDomainError('INVALID_INPUT', 'Alternativa selecionada inválida.', 400);
    }

    const isAnnulled = keyInfo.isVoid;
    if (!isAnnulled && keyInfo.officialAnswer === null) {
      throw new NotebookDomainError(
        'INVALID_INPUT',
        'Esta questão ainda não possui gabarito oficial cadastrado.',
        422,
      );
    }

    const isCorrect = isAnnulled ? false : selectedAnswer === keyInfo.officialAnswer;
    const status: PlayerQuestionStatus = isAnnulled
      ? 'VOID'
      : isCorrect
        ? 'CORRECT'
        : 'INCORRECT';

    const clampedPos = clampIndex(input.position, notebook.totalQuestions);
    const now = new Date();

    const updatedState = await withTransaction(this.db, async (tx) => {
      const upserted = await tx
        .insert(userQuestionStates)
        .values({
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          questionId: input.questionId,
          isFavorite: false,
          attemptsCount: isAnnulled ? 0 : 1,
          correctCount: isAnnulled ? 0 : isCorrect ? 1 : 0,
          lastAnswer: selectedAnswer,
          lastIsCorrect: isAnnulled ? null : isCorrect,
          personalNote: null,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [
            userQuestionStates.tenantId,
            userQuestionStates.userId,
            userQuestionStates.questionId,
          ],
          set: isAnnulled
            ? {
                lastAnswer: selectedAnswer,
                lastIsCorrect: null,
                updatedAt: now,
              }
            : {
                attemptsCount: sql`${userQuestionStates.attemptsCount} + 1`,
                correctCount: sql`${userQuestionStates.correctCount} + ${isCorrect ? 1 : 0}`,
                lastAnswer: selectedAnswer,
                lastIsCorrect: isCorrect,
                updatedAt: now,
              },
        })
        .returning({
          isFavorite: userQuestionStates.isFavorite,
          attemptsCount: userQuestionStates.attemptsCount,
          correctCount: userQuestionStates.correctCount,
          lastAnswer: userQuestionStates.lastAnswer,
          lastIsCorrect: userQuestionStates.lastIsCorrect,
          personalNote: userQuestionStates.personalNote,
        });

      await tx
        .update(studyNotebooks)
        .set({ currentIndex: clampedPos, updatedAt: now })
        .where(
          and(
            eq(studyNotebooks.id, notebookId),
            eq(studyNotebooks.tenantId, ctx.tenantId),
            eq(studyNotebooks.userId, ctx.userId),
          ),
        );

      return upserted[0]!;
    });

    invalidateTenantNotebooksCache(ctx.tenantId);

    return {
      questionId: input.questionId,
      position: clampedPos,
      status,
      isCorrect,
      isAnnulled,
      officialAnswer: keyInfo.officialAnswer,
      selectedAnswer,
      userState: {
        isFavorite: updatedState.isFavorite,
        attemptsCount: updatedState.attemptsCount,
        correctCount: updatedState.correctCount,
        lastAnswer: updatedState.lastAnswer,
        lastIsCorrect: updatedState.lastIsCorrect,
        personalNote: updatedState.personalNote,
      },
    };
  }

  async updateProgress(
    ctx: NotebookTenantContext,
    notebookId: string,
    currentIndex: number,
  ): Promise<{ notebookId: string; currentIndex: number }> {
    const notebook = await this.requireOwnedNotebook(ctx, notebookId);
    const clamped = clampIndex(currentIndex, notebook.totalQuestions);

    await this.db
      .update(studyNotebooks)
      .set({ currentIndex: clamped, updatedAt: new Date() })
      .where(
        and(
          eq(studyNotebooks.id, notebookId),
          eq(studyNotebooks.tenantId, ctx.tenantId),
          eq(studyNotebooks.userId, ctx.userId),
        ),
      );

    return { notebookId, currentIndex: clamped };
  }

  async updateQuestionState(
    ctx: NotebookTenantContext,
    notebookId: string,
    input: UpdateNotebookQuestionStateInput,
  ): Promise<{ questionId: string; isFavorite: boolean; personalNote: string | null }> {
    await this.requireOwnedNotebook(ctx, notebookId);
    await this.assertQuestionInNotebook(notebookId, input.questionId);

    const now = new Date();
    const updateSet: Record<string, unknown> = { updatedAt: now };
    if (input.isFavorite !== undefined) updateSet.isFavorite = input.isFavorite;
    if (input.personalNote !== undefined) updateSet.personalNote = input.personalNote;

    const rows = await this.db
      .insert(userQuestionStates)
      .values({
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        questionId: input.questionId,
        isFavorite: input.isFavorite ?? false,
        attemptsCount: 0,
        correctCount: 0,
        lastAnswer: null,
        lastIsCorrect: null,
        personalNote: input.personalNote ?? null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          userQuestionStates.tenantId,
          userQuestionStates.userId,
          userQuestionStates.questionId,
        ],
        set: updateSet,
      })
      .returning({
        questionId: userQuestionStates.questionId,
        isFavorite: userQuestionStates.isFavorite,
        personalNote: userQuestionStates.personalNote,
      });

    invalidateTenantNotebooksCache(ctx.tenantId);

    const saved = rows[0]!;
    return {
      questionId: saved.questionId,
      isFavorite: saved.isFavorite,
      personalNote: saved.personalNote,
    };
  }

  async getOrGenerateAiCommentary(
    ctx: NotebookTenantContext,
    notebookId: string,
    questionId: string,
    deps?: AiCommentaryDeps,
  ): Promise<AiCommentaryResponseDto> {
    await this.requireOwnedNotebook(ctx, notebookId);
    await this.assertQuestionInNotebook(notebookId, questionId);

    const rows = await this.db
      .select({
        id: qbQuestions.id,
        questionType: qbQuestions.questionType,
        statement: qbQuestions.statement,
        optionsJson: qbQuestions.optionsJson,
        board: qbQuestions.board,
        institution: qbQuestions.institution,
        examYear: qbQuestions.examYear,
        aiCommentary: qbQuestions.aiCommentary,
      })
      .from(qbQuestions)
      .where(eq(qbQuestions.id, questionId))
      .limit(1);

    const q = rows[0];
    if (!q) {
      throw new NotebookDomainError('NOT_FOUND', 'Questão não encontrada.', 404);
    }

    // Reutilizacao zero-custo quando ja existe comentario persistido
    if (q.aiCommentary && q.aiCommentary.trim().length > 0) {
      return {
        commentary: q.aiCommentary.trim(),
        cached: true,
        modelUsed: null,
      };
    }

    const usageService = new UsageTelemetryService(this.db);
    const quota = await usageService.checkGeminiQuota();
    if (!quota.allowed) {
      await usageService.recordEvent({
        provider: 'GEMINI',
        operation: 'AI_COMMENTARY',
        status: 'BLOCKED_BY_LIMIT',
        requestsCount: 1,
        metadata: {
          questionId,
          requestsToday: quota.requestsToday,
          tokensToday: quota.tokensToday,
        },
      });
      throw new NotebookDomainError(
        'RATE_LIMITED',
        quota.reason ?? 'Cota diária do Gemini atingida (trava de segurança ativa).',
        429,
      );
    }

    const env = parseServerEnv();
    const apiKey = deps?.apiKey !== undefined ? deps.apiKey : (env.GEMINI_API_KEY ?? null);
    if (!apiKey) {
      throw new NotebookDomainError(
        'SERVICE_UNAVAILABLE',
        'A geração de comentário por IA não está configurada neste ambiente (GEMINI_API_KEY ausente).',
        503,
      );
    }

    const [keyInfo, materialRows] = await Promise.all([
      this.resolveOfficialKey(questionId),
      this.db
        .select({ content: qbMaterials.content })
        .from(qbQuestionMaterials)
        .innerJoin(qbMaterials, eq(qbQuestionMaterials.materialId, qbMaterials.id))
        .where(eq(qbQuestionMaterials.questionId, questionId))
        .orderBy(asc(qbQuestionMaterials.sortOrder))
        .limit(2),
    ]);

    const options = normalizeQuestionOptions(q.optionsJson, q.questionType);
    const optionsText = options.map((opt) => `${opt.key}) ${opt.text}`).join('\n');
    const associatedText = materialRows
      .map((m) => m.content.trim())
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 2500);

    const officialLabel = keyInfo.isVoid
      ? 'ANULADA pela banca'
      : keyInfo.officialAnswer
        ? q.questionType === 'TRUE_FALSE'
          ? keyInfo.officialAnswer === 'C'
            ? 'Certo'
            : 'Errado'
          : keyInfo.officialAnswer
        : 'Não informado';

    const promptParts = [
      'Você é um professor especialista em concursos públicos no Brasil.',
      'Escreva um comentário didático, direto e objetivo (máximo ~220 palavras) em português para a questão abaixo:',
      '- Indique o gabarito oficial e o conceito central cobrado.',
      '- Explique claramente por que a resposta correta está correta.',
      q.questionType === 'SINGLE_CHOICE'
        ? '- Resuma brevemente o erro das demais alternativas.'
        : '- Explique por que a assertiva é certa ou errada segundo a doutrina, lei ou interpretação exigida.',
      'Não use Markdown complexo nem tabelas; use apenas parágrafos curtos e marcadores simples.',
      '',
      `Metadados: ${[q.board, q.institution, q.examYear].filter(Boolean).join(' • ') || 'Não informados'}`,
      `Gabarito oficial: ${officialLabel}`,
      associatedText ? `Texto associado (resumo):\n${associatedText}\n` : '',
      `Enunciado:\n${q.statement}`,
      optionsText ? `\nAlternativas:\n${optionsText}` : '',
    ];

    const primaryModel = deps?.model ?? env.GEMINI_CLASSIFIER_MODEL ?? 'gemini-2.5-flash-lite';
    const startMs = Date.now();
    const result = await callGeminiWithRetry({
      apiKey,
      model: primaryModel,
      fallbackModels: resolveGeminiFallbackModels(primaryModel),
      operation: 'AI_COMMENTARY',
      fetchFn: deps?.fetchFn,
      payload: {
        contents: [
          {
            role: 'user',
            parts: [{ text: promptParts.filter((line) => line !== undefined).join('\n') }],
          },
        ],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 550,
        },
      },
    });
    const durationMs = Date.now() - startMs;

    await usageService.recordEvent({
      provider: 'GEMINI',
      operation: 'AI_COMMENTARY',
      status: result.ok ? 'SUCCESS' : result.errorStatus,
      requestsCount: 1,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      durationMs,
      metadata: {
        questionId,
        modelUsed: result.modelUsed,
        retriesCount: result.retriesCount,
        fallbackModelUsed: result.fallbackModelUsed,
      },
    });

    if (!result.ok || !result.body) {
      throw new NotebookDomainError(
        result.errorStatus === 'RATE_LIMITED' ? 'RATE_LIMITED' : 'SERVICE_UNAVAILABLE',
        result.error ?? 'Não foi possível gerar o comentário com IA no momento.',
        result.errorStatus === 'RATE_LIMITED' ? 429 : 503,
      );
    }

    const parts = result.body.candidates?.[0]?.content?.parts ?? [];
    const commentary = parts
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text!.trim())
      .filter(Boolean)
      .join('\n')
      .trim();

    if (!commentary) {
      throw new NotebookDomainError(
        'SERVICE_UNAVAILABLE',
        'A IA retornou um comentário vazio. Tente novamente em instantes.',
        503,
      );
    }

    await this.db
      .update(qbQuestions)
      .set({ aiCommentary: commentary, updatedAt: new Date() })
      .where(eq(qbQuestions.id, questionId));

    return {
      commentary,
      cached: false,
      modelUsed: result.modelUsed,
    };
  }

  async createWrongQuestionsNotebook(
    ctx: NotebookTenantContext,
    notebookId: string,
    input: CreateWrongQuestionsNotebookInput,
  ): Promise<{ notebook: { id: string; folderId: string; name: string; totalQuestions: number } }> {
    const source = await this.requireOwnedNotebook(ctx, notebookId);
    const targetFolderId = input.folderId ?? source.folderId;

    if (targetFolderId !== source.folderId) {
      const folderRows = await this.db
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
      if (!folderRows[0]) {
        throw new NotebookDomainError('NOT_FOUND', 'Pasta de destino não encontrada.', 404);
      }
    }

    const wrongRows = await this.db
      .select({ questionId: studyNotebookItems.questionId })
      .from(studyNotebookItems)
      .innerJoin(
        userQuestionStates,
        and(
          eq(userQuestionStates.questionId, studyNotebookItems.questionId),
          eq(userQuestionStates.tenantId, ctx.tenantId),
          eq(userQuestionStates.userId, ctx.userId),
        ),
      )
      .where(
        and(
          eq(studyNotebookItems.notebookId, notebookId),
          eq(userQuestionStates.lastIsCorrect, false),
          sql`${userQuestionStates.attemptsCount} > 0`,
        ),
      )
      .orderBy(asc(studyNotebookItems.position));

    if (wrongRows.length === 0) {
      throw new NotebookDomainError(
        'INVALID_INPUT',
        'Nenhuma questão errada encontrada neste caderno.',
        422,
      );
    }

    const rawName = input.name?.trim() || `Erradas — ${source.name}`;
    const name = rawName.slice(0, 160);

    const created = await withTransaction(this.db, async (tx) => {
      const inserted = await tx
        .insert(studyNotebooks)
        .values({
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          folderId: targetFolderId,
          name,
          filtersJson: {
            sourceNotebookId: source.id,
            onlyWrongFromSource: true,
          },
          totalQuestions: wrongRows.length,
          currentIndex: 0,
        })
        .returning({
          id: studyNotebooks.id,
          folderId: studyNotebooks.folderId,
          name: studyNotebooks.name,
          totalQuestions: studyNotebooks.totalQuestions,
        });

      const nb = inserted[0]!;
      await tx.insert(studyNotebookItems).values(
        wrongRows.map((row, idx) => ({
          notebookId: nb.id,
          questionId: row.questionId,
          position: idx,
        })),
      );
      return nb;
    });

    invalidateTenantNotebooksCache(ctx.tenantId);

    return { notebook: created };
  }

  async getNotebookSummary(
    ctx: NotebookTenantContext,
    notebookId: string,
  ): Promise<NotebookSummaryDto> {
    const notebook = await this.requireOwnedNotebook(ctx, notebookId);

    const itemRows = await this.db
      .select({
        questionId: studyNotebookItems.questionId,
        complementaryJson: qbQuestions.complementaryJson,
        isFavorite: sql<boolean>`coalesce(${userQuestionStates.isFavorite}, false)`,
        attemptsCount: sql<number>`coalesce(${userQuestionStates.attemptsCount}, 0)::int`,
        lastIsCorrect: userQuestionStates.lastIsCorrect,
        isVoidQb: sql<boolean>`EXISTS (
          SELECT 1
          FROM qb_answer_key_items aki
          INNER JOIN qb_answer_key_versions akv ON akv.id = aki.answer_key_version_id
          WHERE aki.question_id = ${studyNotebookItems.questionId}
            AND akv.is_current = true
            AND aki.is_void = true
        )`,
        isVoidLegacy: sql<boolean>`EXISTS (
          SELECT 1
          FROM qb_question_occurrences occ
          INNER JOIN exam_questions eq_leg ON eq_leg.id = occ.legacy_exam_question_id
          WHERE occ.question_id = ${studyNotebookItems.questionId}
            AND eq_leg.is_void = true
        )`,
      })
      .from(studyNotebookItems)
      .innerJoin(qbQuestions, eq(studyNotebookItems.questionId, qbQuestions.id))
      .leftJoin(
        userQuestionStates,
        and(
          eq(userQuestionStates.questionId, studyNotebookItems.questionId),
          eq(userQuestionStates.tenantId, ctx.tenantId),
          eq(userQuestionStates.userId, ctx.userId),
        ),
      )
      .where(eq(studyNotebookItems.notebookId, notebookId));

    const questionIds = itemRows.map((r) => r.questionId);
    const subjectByQuestionId = new Map<string, string>();

    if (questionIds.length > 0) {
      const taxRows = await this.db
        .select({
          questionId: qbQuestionOccurrences.questionId,
          subjectName: subjects.name,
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
        .where(inArray(qbQuestionOccurrences.questionId, questionIds));

      for (const row of taxRows) {
        if (!subjectByQuestionId.has(row.questionId)) {
          subjectByQuestionId.set(row.questionId, row.subjectName);
        }
      }
    }

    let correctCount = 0;
    let incorrectCount = 0;
    let voidCount = 0;
    let unsolvedCount = 0;
    let favoritesCount = 0;

    const subjectAgg = new Map<
      string,
      { total: number; solved: number; correct: number; incorrect: number }
    >();

    for (const row of itemRows) {
      if (row.isFavorite) favoritesCount += 1;
      const status = computeStatusFromState(
        Boolean(row.isVoidQb || row.isVoidLegacy),
        Number(row.attemptsCount),
        row.lastIsCorrect,
      );

      if (status === 'CORRECT') correctCount += 1;
      else if (status === 'INCORRECT') incorrectCount += 1;
      else if (status === 'VOID') voidCount += 1;
      else unsolvedCount += 1;

      const fallbackSubject = extractComplementaryTaxonomy(row.complementaryJson).subjectName;
      const subjectName = subjectByQuestionId.get(row.questionId) ?? fallbackSubject ?? 'Sem matéria';
      const bucket = subjectAgg.get(subjectName) ?? {
        total: 0,
        solved: 0,
        correct: 0,
        incorrect: 0,
      };
      bucket.total += 1;
      if (status === 'CORRECT') {
        bucket.solved += 1;
        bucket.correct += 1;
      } else if (status === 'INCORRECT') {
        bucket.solved += 1;
        bucket.incorrect += 1;
      }
      subjectAgg.set(subjectName, bucket);
    }

    const solvedCount = correctCount + incorrectCount;
    const accuracyPct =
      solvedCount > 0 ? Number(((correctCount / solvedCount) * 100).toFixed(1)) : null;

    const subjectList: NotebookSummarySubjectDto[] = Array.from(subjectAgg.entries())
      .map(([subjectName, s]) => ({
        subjectName,
        total: s.total,
        solved: s.solved,
        correct: s.correct,
        incorrect: s.incorrect,
        accuracyPct: s.solved > 0 ? Number(((s.correct / s.solved) * 100).toFixed(1)) : null,
      }))
      .sort((a, b) => b.total - a.total || a.subjectName.localeCompare(b.subjectName, 'pt-BR'));

    return {
      notebookId: notebook.id,
      notebookName: notebook.name,
      totalQuestions: itemRows.length,
      solvedCount,
      correctCount,
      incorrectCount,
      voidCount,
      unsolvedCount,
      favoritesCount,
      accuracyPct,
      subjects: subjectList,
    };
  }
}
