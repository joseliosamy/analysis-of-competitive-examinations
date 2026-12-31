import 'server-only';
import { createHash } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { AppDatabase } from '@/server/db';
import {
  verifiedAiAnalyses,
  type AiAnalysisType,
  type AiVerificationStatus,
  type VerifiedAiAnalysisRecord,
} from '@/server/db/schema';
import { runAfterResponse } from '@/server/runtime/after';

function normalizeForHash(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function computeContentHash(snippet: string): string {
  return createHash('sha256').update(normalizeForHash(snippet)).digest('hex');
}

export function computeContextHash(context: Record<string, unknown>): string {
  const sortedKeys = Object.keys(context).sort();
  const canonical: Record<string, unknown> = {};
  for (const key of sortedKeys) {
    // Nunca inclui campos individuais de usuario ou gabarito especifico no contexto compartilhado
    if (
      key === 'userId' ||
      key === 'userAnswers' ||
      key === 'officialAnswerKey' ||
      key === 'examId'
    ) {
      continue;
    }
    const v = context[key];
    canonical[key] = typeof v === 'string' ? normalizeForHash(v) : v;
  }
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

/**
 * Busca analise previa da IA reutilizavel entre provas.
 * Regra estrita (Decisoes 26 e 27): retorna SOMENTE registros com status AUTO_VERIFIED ou HUMAN_VERIFIED.
 */
export async function lookupVerifiedAnalysis(
  db: AppDatabase,
  analysisType: AiAnalysisType,
  contentHash: string,
  contextHash: string,
): Promise<VerifiedAiAnalysisRecord | null> {
  let rows: VerifiedAiAnalysisRecord[];
  try {
    rows = await db
      .select()
      .from(verifiedAiAnalyses)
      .where(
        and(
          eq(verifiedAiAnalyses.analysisType, analysisType),
          eq(verifiedAiAnalyses.contentHash, contentHash),
          eq(verifiedAiAnalyses.contextHash, contextHash),
          inArray(verifiedAiAnalyses.verificationStatus, ['AUTO_VERIFIED', 'HUMAN_VERIFIED']),
        ),
      )
      .limit(1);
  } catch {
    return null;
  }

  const hit = rows[0] ?? null;
  if (hit) {
    await runAfterResponse(async () => {
      try {
        await db
          .update(verifiedAiAnalyses)
          .set({
            hitCount: sql`${verifiedAiAnalyses.hitCount} + 1`,
            updatedAt: new Date(),
          })
          .where(eq(verifiedAiAnalyses.id, hit.id));
      } catch {
        // Telemetria nao bloqueia fluxo principal
      }
    });
  }
  return hit;
}

export async function storeAiAnalysis(
  db: AppDatabase,
  input: {
    analysisType: AiAnalysisType;
    contentHash: string;
    contextHash: string;
    resultJson: Record<string, unknown>;
    aiConfidence: 'HIGH' | 'MEDIUM' | 'LOW';
    verificationStatus: AiVerificationStatus;
    evidenceJson?: Record<string, unknown> | null;
    modelUsed?: string | null;
  },
): Promise<VerifiedAiAnalysisRecord> {
  const now = new Date();
  const isVerified =
    input.verificationStatus === 'AUTO_VERIFIED' ||
    input.verificationStatus === 'HUMAN_VERIFIED';

  const existing = await db
    .select()
    .from(verifiedAiAnalyses)
    .where(
      and(
        eq(verifiedAiAnalyses.analysisType, input.analysisType),
        eq(verifiedAiAnalyses.contentHash, input.contentHash),
        eq(verifiedAiAnalyses.contextHash, input.contextHash),
      ),
    )
    .limit(1);

  if (existing[0]) {
    // Nunca rebaixa um registro HUMAN_VERIFIED para UNVERIFIED
    const nextStatus =
      existing[0].verificationStatus === 'HUMAN_VERIFIED' && !isVerified
        ? existing[0].verificationStatus
        : input.verificationStatus;

    const [updated] = await db
      .update(verifiedAiAnalyses)
      .set({
        resultJson: input.resultJson,
        aiConfidence: input.aiConfidence,
        verificationStatus: nextStatus,
        evidenceJson: input.evidenceJson ?? existing[0].evidenceJson,
        modelUsed: input.modelUsed ?? existing[0].modelUsed,
        verifiedAt: isVerified ? now : existing[0].verifiedAt,
        updatedAt: now,
      })
      .where(eq(verifiedAiAnalyses.id, existing[0].id))
      .returning();
    return updated!;
  }

  const [created] = await db
    .insert(verifiedAiAnalyses)
    .values({
      analysisType: input.analysisType,
      contentHash: input.contentHash,
      contextHash: input.contextHash,
      resultJson: input.resultJson,
      aiConfidence: input.aiConfidence,
      verificationStatus: input.verificationStatus,
      evidenceJson: input.evidenceJson ?? null,
      modelUsed: input.modelUsed ?? null,
      verifiedAt: isVerified ? now : null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return created!;
}

export async function promoteAiAnalysisVerification(
  db: AppDatabase,
  id: string,
  status: 'AUTO_VERIFIED' | 'HUMAN_VERIFIED' | 'REJECTED',
  evidenceJson?: Record<string, unknown> | null,
): Promise<VerifiedAiAnalysisRecord | null> {
  const now = new Date();
  const [updated] = await db
    .update(verifiedAiAnalyses)
    .set({
      verificationStatus: status,
      evidenceJson: evidenceJson ?? undefined,
      verifiedAt: status === 'REJECTED' ? null : now,
      updatedAt: now,
    })
    .where(eq(verifiedAiAnalyses.id, id))
    .returning();
  return updated ?? null;
}
