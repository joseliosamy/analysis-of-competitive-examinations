import 'server-only';
import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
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
  questionComments,
  questionCommentVotes,
  sharedQuestionAiCommentaries,
  users,
} from '@/server/db/schema';
import { parseServerEnv } from '@/server/env';
import {
  buildAuthorInitials,
  buildQuestionFingerprint,
  buildSafeAuthorDisplayName,
} from './fingerprint';

export const commentUuidSchema = z.string().uuid('Identificador UUID inválido.');

export const listCommentsSortSchema = z.enum(['top', 'recent']).default('top');
export type CommentsSortMode = z.infer<typeof listCommentsSortSchema>;

export const createQuestionCommentSchema = z.object({
  content: z
    .string()
    .trim()
    .min(5, 'O comentário deve ter pelo menos 5 caracteres.')
    .max(4000, 'O comentário deve ter no máximo 4.000 caracteres.'),
});

export const updateQuestionCommentSchema = z.object({
  content: z
    .string()
    .trim()
    .min(5, 'O comentário deve ter pelo menos 5 caracteres.')
    .max(4000, 'O comentário deve ter no máximo 4.000 caracteres.'),
});

export const voteQuestionCommentSchema = z.object({
  vote: z.union([z.literal(1), z.literal(-1)]),
});

export class CommunityDomainError extends Error {
  constructor(
    public readonly code:
      | 'NOT_FOUND'
      | 'FORBIDDEN'
      | 'INVALID_INPUT'
      | 'RATE_LIMITED'
      | 'SERVICE_UNAVAILABLE',
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = 'CommunityDomainError';
  }
}

export interface CommunityViewer {
  userId: string;
  role?: 'USER' | 'ADMIN' | string;
}

export interface PublicQuestionCommentDto {
  id: string;
  questionId: string;
  authorDisplayName: string;
  authorInitials: string;
  content: string;
  upvotesCount: number;
  downvotesCount: number;
  score: number;
  userVote: -1 | 0 | 1;
  canEdit: boolean;
  canDelete: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VoteCommentResultDto {
  commentId: string;
  upvotesCount: number;
  downvotesCount: number;
  score: number;
  userVote: -1 | 0 | 1;
}

export interface SharedAiCommentaryDto {
  commentary: string;
  cached: boolean;
  modelUsed: string | null;
  generatedAt: string | null;
}

export interface SharedAiGenerationDeps {
  fetchFn?: typeof fetch;
  apiKey?: string | null;
  model?: string;
}

function normalizeOptionsForPrompt(raw: unknown, questionType: string): string {
  const out: string[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (Array.isArray(item) && item.length >= 2) {
        const key = String(item[0] ?? '').trim().toUpperCase();
        const text = item[1] == null ? '' : String(item[1]).trim();
        if (key) out.push(`${key}) ${text}`);
      } else if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const rawKey = rec.key ?? rec.label ?? rec.letter;
        const rawText = rec.text ?? rec.value ?? rec.content ?? '';
        const key = rawKey ? String(rawKey).trim().toUpperCase() : '';
        if (key) out.push(`${key}) ${String(rawText ?? '').trim()}`);
      }
    }
  } else if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      const key = k.trim().toUpperCase();
      if (key) out.push(`${key}) ${v == null ? '' : String(v).trim()}`);
    }
  }
  if (out.length === 0 && questionType === 'TRUE_FALSE') {
    return 'C) Certo\nE) Errado';
  }
  return out.join('\n');
}

function extractOfficialValue(raw: unknown): string | null {
  if (raw == null) return null;
  if (typeof raw === 'string') return raw.trim() || null;
  if (typeof raw === 'object') {
    const rec = raw as Record<string, unknown>;
    if (typeof rec.value === 'string' && rec.value.trim()) return rec.value.trim();
    if (typeof rec.answer === 'string' && rec.answer.trim()) return rec.answer.trim();
  }
  return null;
}

export class QuestionCommunityService {
  constructor(private readonly db: AppDatabase) {}

  async resolveQuestionMeta(questionId: string) {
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
      throw new CommunityDomainError('NOT_FOUND', 'Questão não encontrada.', 404);
    }

    const questionFingerprint = buildQuestionFingerprint({
      stem: q.statement,
      board: q.board,
      year: q.examYear,
    });

    return { ...q, questionFingerprint };
  }

  async countActiveComments(questionId: string, questionFingerprint: string): Promise<number> {
    const rows = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(questionComments)
      .where(
        and(
          isNull(questionComments.deletedAt),
          or(
            eq(questionComments.questionId, questionId),
            eq(questionComments.questionFingerprint, questionFingerprint),
          ),
        ),
      );
    return Number(rows[0]?.count ?? 0);
  }

  async listComments(
    viewer: CommunityViewer,
    questionId: string,
    options?: { sort?: CommentsSortMode },
  ): Promise<PublicQuestionCommentDto[]> {
    const sort = options?.sort ?? 'top';
    const meta = await this.resolveQuestionMeta(questionId);

    const orderByClause =
      sort === 'recent'
        ? [desc(questionComments.createdAt)]
        : [
            desc(questionComments.score),
            desc(questionComments.upvotesCount),
            desc(questionComments.createdAt),
          ];

    const rows = await this.db
      .select({
        id: questionComments.id,
        questionId: questionComments.questionId,
        authorUserId: questionComments.authorUserId,
        authorDisplayName: questionComments.authorDisplayName,
        content: questionComments.content,
        upvotesCount: questionComments.upvotesCount,
        downvotesCount: questionComments.downvotesCount,
        score: questionComments.score,
        createdAt: questionComments.createdAt,
        updatedAt: questionComments.updatedAt,
      })
      .from(questionComments)
      .where(
        and(
          isNull(questionComments.deletedAt),
          or(
            eq(questionComments.questionId, meta.id),
            eq(questionComments.questionFingerprint, meta.questionFingerprint),
          ),
        ),
      )
      .orderBy(...orderByClause)
      .limit(200);

    if (rows.length === 0) return [];

    const commentIds = rows.map((r) => r.id);
    const voteRows = await this.db
      .select({
        commentId: questionCommentVotes.commentId,
        vote: questionCommentVotes.vote,
      })
      .from(questionCommentVotes)
      .where(
        and(
          eq(questionCommentVotes.userId, viewer.userId),
          inArray(questionCommentVotes.commentId, commentIds),
        ),
      );

    const voteMap = new Map<string, -1 | 1>();
    for (const v of voteRows) {
      voteMap.set(v.commentId, v.vote === -1 ? -1 : 1);
    }

    const isAdmin = viewer.role === 'ADMIN';

    // Privacidade estrita: NUNCA retorna authorUserId, email ou tenantId.
    return rows.map((row) => {
      const safeName = buildSafeAuthorDisplayName(row.authorDisplayName);
      const isAuthor = row.authorUserId === viewer.userId;
      return {
        id: row.id,
        questionId: row.questionId,
        authorDisplayName: safeName,
        authorInitials: buildAuthorInitials(safeName),
        content: row.content,
        upvotesCount: row.upvotesCount,
        downvotesCount: row.downvotesCount,
        score: row.score,
        userVote: voteMap.get(row.id) ?? 0,
        canEdit: isAuthor,
        canDelete: isAuthor || isAdmin,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });
  }

  async createComment(
    viewer: CommunityViewer,
    questionId: string,
    rawContent: string,
  ): Promise<PublicQuestionCommentDto> {
    const parsed = createQuestionCommentSchema.parse({ content: rawContent });
    const [meta, userRows] = await Promise.all([
      this.resolveQuestionMeta(questionId),
      this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, viewer.userId))
        .limit(1),
    ]);

    const authorDisplayName = buildSafeAuthorDisplayName(userRows[0]?.name);
    const now = new Date();

    const [created] = await this.db
      .insert(questionComments)
      .values({
        questionId: meta.id,
        questionFingerprint: meta.questionFingerprint,
        authorUserId: viewer.userId,
        authorDisplayName,
        content: parsed.content,
        upvotesCount: 0,
        downvotesCount: 0,
        score: 0,
        createdAt: now,
        updatedAt: now,
      })
      .returning({
        id: questionComments.id,
        questionId: questionComments.questionId,
        authorDisplayName: questionComments.authorDisplayName,
        content: questionComments.content,
        upvotesCount: questionComments.upvotesCount,
        downvotesCount: questionComments.downvotesCount,
        score: questionComments.score,
        createdAt: questionComments.createdAt,
        updatedAt: questionComments.updatedAt,
      });

    const row = created!;
    return {
      id: row.id,
      questionId: row.questionId,
      authorDisplayName: row.authorDisplayName,
      authorInitials: buildAuthorInitials(row.authorDisplayName),
      content: row.content,
      upvotesCount: row.upvotesCount,
      downvotesCount: row.downvotesCount,
      score: row.score,
      userVote: 0,
      canEdit: true,
      canDelete: true,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async updateComment(
    viewer: CommunityViewer,
    questionId: string,
    commentId: string,
    rawContent: string,
  ): Promise<PublicQuestionCommentDto> {
    const parsed = updateQuestionCommentSchema.parse({ content: rawContent });
    const rows = await this.db
      .select({
        id: questionComments.id,
        questionId: questionComments.questionId,
        authorUserId: questionComments.authorUserId,
        deletedAt: questionComments.deletedAt,
      })
      .from(questionComments)
      .where(and(eq(questionComments.id, commentId), isNull(questionComments.deletedAt)))
      .limit(1);

    const existing = rows[0];
    if (!existing) {
      throw new CommunityDomainError('NOT_FOUND', 'Comentário não encontrado.', 404);
    }
    if (existing.authorUserId !== viewer.userId) {
      throw new CommunityDomainError(
        'FORBIDDEN',
        'Apenas o autor pode editar este comentário.',
        403,
      );
    }

    const now = new Date();
    const [updated] = await this.db
      .update(questionComments)
      .set({ content: parsed.content, updatedAt: now })
      .where(eq(questionComments.id, commentId))
      .returning({
        id: questionComments.id,
        questionId: questionComments.questionId,
        authorDisplayName: questionComments.authorDisplayName,
        content: questionComments.content,
        upvotesCount: questionComments.upvotesCount,
        downvotesCount: questionComments.downvotesCount,
        score: questionComments.score,
        createdAt: questionComments.createdAt,
        updatedAt: questionComments.updatedAt,
      });

    const voteRows = await this.db
      .select({ vote: questionCommentVotes.vote })
      .from(questionCommentVotes)
      .where(
        and(
          eq(questionCommentVotes.commentId, commentId),
          eq(questionCommentVotes.userId, viewer.userId),
        ),
      )
      .limit(1);

    const row = updated!;
    const safeName = buildSafeAuthorDisplayName(row.authorDisplayName);
    const v = voteRows[0]?.vote;
    return {
      id: row.id,
      questionId: questionId || row.questionId,
      authorDisplayName: safeName,
      authorInitials: buildAuthorInitials(safeName),
      content: row.content,
      upvotesCount: row.upvotesCount,
      downvotesCount: row.downvotesCount,
      score: row.score,
      userVote: v === 1 ? 1 : v === -1 ? -1 : 0,
      canEdit: true,
      canDelete: true,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async deleteComment(
    viewer: CommunityViewer,
    _questionId: string,
    commentId: string,
  ): Promise<{ deleted: true; commentId: string }> {
    const rows = await this.db
      .select({
        id: questionComments.id,
        authorUserId: questionComments.authorUserId,
      })
      .from(questionComments)
      .where(and(eq(questionComments.id, commentId), isNull(questionComments.deletedAt)))
      .limit(1);

    const existing = rows[0];
    if (!existing) {
      throw new CommunityDomainError('NOT_FOUND', 'Comentário não encontrado.', 404);
    }

    const isAuthor = existing.authorUserId === viewer.userId;
    const isAdmin = viewer.role === 'ADMIN';
    if (!isAuthor && !isAdmin) {
      throw new CommunityDomainError(
        'FORBIDDEN',
        'Você não tem permissão para excluir este comentário.',
        403,
      );
    }

    await this.db
      .update(questionComments)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(eq(questionComments.id, commentId));

    return { deleted: true, commentId };
  }

  /**
   * Toggle atomico de voto em transacao SQL:
   * - Sem voto anterior -> insere voto e incrementa contador.
   * - Mesmo voto -> remove voto e decrementa contador.
   * - Voto oposto -> troca 1 <-> -1 e ajusta ambos os contadores.
   */
  async voteComment(
    viewer: CommunityViewer,
    commentId: string,
    vote: -1 | 1,
  ): Promise<VoteCommentResultDto> {
    const parsed = voteQuestionCommentSchema.parse({ vote });

    return withTransaction(this.db, async (tx) => {
      const commentRows = await tx
        .select({
          id: questionComments.id,
          upvotesCount: questionComments.upvotesCount,
          downvotesCount: questionComments.downvotesCount,
        })
        .from(questionComments)
        .where(and(eq(questionComments.id, commentId), isNull(questionComments.deletedAt)))
        .limit(1);

      const comment = commentRows[0];
      if (!comment) {
        throw new CommunityDomainError('NOT_FOUND', 'Comentário não encontrado.', 404);
      }

      const existingVoteRows = await tx
        .select({
          id: questionCommentVotes.id,
          vote: questionCommentVotes.vote,
        })
        .from(questionCommentVotes)
        .where(
          and(
            eq(questionCommentVotes.commentId, commentId),
            eq(questionCommentVotes.userId, viewer.userId),
          ),
        )
        .limit(1);

      const existingVote = existingVoteRows[0];
      let upDelta = 0;
      let downDelta = 0;
      let nextUserVote: -1 | 0 | 1 = 0;
      const now = new Date();

      if (!existingVote) {
        await tx.insert(questionCommentVotes).values({
          commentId,
          userId: viewer.userId,
          vote: parsed.vote,
          createdAt: now,
          updatedAt: now,
        });
        if (parsed.vote === 1) upDelta = 1;
        else downDelta = 1;
        nextUserVote = parsed.vote;
      } else if (existingVote.vote === parsed.vote) {
        await tx
          .delete(questionCommentVotes)
          .where(eq(questionCommentVotes.id, existingVote.id));
        if (parsed.vote === 1) upDelta = -1;
        else downDelta = -1;
        nextUserVote = 0;
      } else {
        await tx
          .update(questionCommentVotes)
          .set({ vote: parsed.vote, updatedAt: now })
          .where(eq(questionCommentVotes.id, existingVote.id));
        if (parsed.vote === 1) {
          upDelta = 1;
          downDelta = -1;
        } else {
          upDelta = -1;
          downDelta = 1;
        }
        nextUserVote = parsed.vote;
      }

      const nextUp = Math.max(0, comment.upvotesCount + upDelta);
      const nextDown = Math.max(0, comment.downvotesCount + downDelta);
      const nextScore = nextUp - nextDown;

      await tx
        .update(questionComments)
        .set({
          upvotesCount: nextUp,
          downvotesCount: nextDown,
          score: nextScore,
        })
        .where(eq(questionComments.id, commentId));

      return {
        commentId,
        upvotesCount: nextUp,
        downvotesCount: nextDown,
        score: nextScore,
        userVote: nextUserVote,
      };
    });
  }

  // ===========================================================================
  // COMENTARIO POR IA COMPARTILHADO GLOBALMENTE
  // ===========================================================================

  async getSharedAiCommentary(
    questionId: string,
    questionFingerprint: string,
  ): Promise<{ content: string; modelUsed: string | null; generatedAt: string | null } | null> {
    const sharedRows = await this.db
      .select({
        content: sharedQuestionAiCommentaries.content,
        modelUsed: sharedQuestionAiCommentaries.modelUsed,
        generatedAt: sharedQuestionAiCommentaries.generatedAt,
      })
      .from(sharedQuestionAiCommentaries)
      .where(
        or(
          eq(sharedQuestionAiCommentaries.questionFingerprint, questionFingerprint),
          eq(sharedQuestionAiCommentaries.questionId, questionId),
        ),
      )
      .limit(1);

    const found = sharedRows[0];
    if (found && found.content.trim().length > 0) {
      return {
        content: found.content.trim(),
        modelUsed: found.modelUsed,
        generatedAt: found.generatedAt.toISOString(),
      };
    }

    // Fallback para registros legados em qb_questions.ai_commentary
    const legacyRows = await this.db
      .select({ aiCommentary: qbQuestions.aiCommentary })
      .from(qbQuestions)
      .where(eq(qbQuestions.id, questionId))
      .limit(1);

    const legacy = legacyRows[0]?.aiCommentary?.trim();
    if (legacy) {
      return { content: legacy, modelUsed: null, generatedAt: null };
    }

    return null;
  }

  async getOrGenerateSharedAiCommentary(
    questionId: string,
    deps?: SharedAiGenerationDeps,
  ): Promise<SharedAiCommentaryDto> {
    const meta = await this.resolveQuestionMeta(questionId);

    // 1. Checa cache global compartilhado ANTES de qualquer chamada ao Gemini
    const existing = await this.getSharedAiCommentary(meta.id, meta.questionFingerprint);
    if (existing) {
      // Sincroniza qb_questions.ai_commentary se esta copia ainda nao tiver o texto
      if (!meta.aiCommentary?.trim()) {
        await this.db
          .update(qbQuestions)
          .set({ aiCommentary: existing.content, updatedAt: new Date() })
          .where(eq(qbQuestions.id, meta.id));
      }
      return {
        commentary: existing.content,
        cached: true,
        modelUsed: existing.modelUsed,
        generatedAt: existing.generatedAt,
      };
    }

    // 2. Respeita circuit breaker diario do Gemini
    const usageService = new UsageTelemetryService(this.db);
    const quota = await usageService.checkGeminiQuota();
    if (!quota.allowed) {
      await usageService.recordEvent({
        provider: 'GEMINI',
        operation: 'AI_COMMENTARY',
        status: 'BLOCKED_BY_LIMIT',
        requestsCount: 1,
        metadata: {
          questionId: meta.id,
          questionFingerprint: meta.questionFingerprint,
          requestsToday: quota.requestsToday,
          tokensToday: quota.tokensToday,
        },
      });
      throw new CommunityDomainError(
        'RATE_LIMITED',
        quota.reason ?? 'Cota diária do Gemini atingida (trava de segurança ativa).',
        429,
      );
    }

    const env = parseServerEnv();
    const apiKey = deps?.apiKey !== undefined ? deps.apiKey : (env.GEMINI_API_KEY ?? null);
    if (!apiKey) {
      throw new CommunityDomainError(
        'SERVICE_UNAVAILABLE',
        'A geração de comentário por IA não está configurada neste ambiente (GEMINI_API_KEY ausente).',
        503,
      );
    }

    // 3. Busca gabarito e material associado para contexto didatico preciso
    const [qbKeyRows, legacyKeyRows, materialRows] = await Promise.all([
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
            eq(qbAnswerKeyItems.questionId, meta.id),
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
        .where(eq(qbQuestionOccurrences.questionId, meta.id))
        .orderBy(desc(qbQuestionOccurrences.createdAt))
        .limit(1),
      this.db
        .select({ content: qbMaterials.content })
        .from(qbQuestionMaterials)
        .innerJoin(qbMaterials, eq(qbQuestionMaterials.materialId, qbMaterials.id))
        .where(eq(qbQuestionMaterials.questionId, meta.id))
        .orderBy(asc(qbQuestionMaterials.sortOrder))
        .limit(2),
    ]);

    const qbKey = qbKeyRows[0];
    const legKey = legacyKeyRows[0];
    const isVoid = qbKey ? qbKey.isVoid : Boolean(legKey?.isVoid);
    const rawAns = qbKey
      ? extractOfficialValue(qbKey.acceptedAnswerJson)
      : (legKey?.officialAnswer ?? null);
    const officialLabel = isVoid
      ? 'ANULADA pela banca'
      : rawAns
        ? meta.questionType === 'TRUE_FALSE'
          ? ['TRUE', 'C', 'CERTO'].includes(rawAns.toUpperCase())
            ? 'Certo'
            : 'Errado'
          : rawAns.toUpperCase()
        : 'Não informado';

    const optionsText = normalizeOptionsForPrompt(meta.optionsJson, meta.questionType);
    const associatedText = materialRows
      .map((m) => m.content.trim())
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 2500);

    const promptLines = [
      'Você é um professor especialista em concursos públicos no Brasil.',
      'Escreva um comentário didático, direto e objetivo (máximo ~220 palavras) em português para a questão abaixo:',
      '- Indique o gabarito oficial e o conceito central cobrado.',
      '- Explique claramente por que a resposta correta está correta.',
      meta.questionType === 'SINGLE_CHOICE'
        ? '- Resuma brevemente o erro das demais alternativas.'
        : '- Explique por que a assertiva é certa ou errada segundo a doutrina, lei ou interpretação exigida.',
      'Não use Markdown complexo nem tabelas; use apenas parágrafos curtos e marcadores simples.',
      '',
      `Metadados: ${[meta.board, meta.institution, meta.examYear].filter(Boolean).join(' • ') || 'Não informados'}`,
      `Gabarito oficial: ${officialLabel}`,
      associatedText ? `Texto associado (resumo):\n${associatedText}\n` : '',
      `Enunciado:\n${meta.statement}`,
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
        contents: [{ role: 'user', parts: [{ text: promptLines.join('\n') }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 550 },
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
        questionId: meta.id,
        questionFingerprint: meta.questionFingerprint,
        modelUsed: result.modelUsed,
        retriesCount: result.retriesCount,
        fallbackModelUsed: result.fallbackModelUsed,
      },
    });

    if (!result.ok || !result.body) {
      throw new CommunityDomainError(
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
      throw new CommunityDomainError(
        'SERVICE_UNAVAILABLE',
        'A IA retornou um comentário vazio. Tente novamente em instantes.',
        503,
      );
    }

    const now = new Date();
    // Protecao contra corrida: onConflictDoNothing na question_fingerprint
    await this.db
      .insert(sharedQuestionAiCommentaries)
      .values({
        questionFingerprint: meta.questionFingerprint,
        questionId: meta.id,
        content: commentary,
        modelUsed: result.modelUsed,
        generatedAt: now,
      })
      .onConflictDoNothing({ target: sharedQuestionAiCommentaries.questionFingerprint });

    // Relê registro consolidado para garantir consistencia em caso de corrida
    const finalShared = await this.getSharedAiCommentary(meta.id, meta.questionFingerprint);
    const savedContent = finalShared?.content ?? commentary;

    await this.db
      .update(qbQuestions)
      .set({ aiCommentary: savedContent, updatedAt: now })
      .where(eq(qbQuestions.id, meta.id));

    return {
      commentary: savedContent,
      cached: false,
      modelUsed: finalShared?.modelUsed ?? result.modelUsed,
      generatedAt: finalShared?.generatedAt ?? now.toISOString(),
    };
  }
}
