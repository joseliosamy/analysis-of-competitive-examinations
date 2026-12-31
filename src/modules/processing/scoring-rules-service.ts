import 'server-only';
import { and, desc, eq } from 'drizzle-orm';
import type { AppDatabase } from '@/server/db';
import { boardScoringRules, type BoardScoringRuleRecord } from '@/server/db/schema';
import {
  computeContentHash,
  computeContextHash,
  lookupVerifiedAnalysis,
  storeAiAnalysis,
} from './verified-ai-cache';

export interface ResolvedScoringConfig {
  correct: number;
  wrong: number;
  blank: number;
  void_policy: 'AWARD_TO_ALL' | 'EXCLUDE_FROM_TOTAL' | 'CUSTOM_POINTS';
  allow_negative: boolean;
  weight_rules?: Array<{ from: number; to: number; weight: number; label?: string }>;
}

export interface ScoringRuleProvenance {
  source: 'EXAM_INSTRUCTIONS' | 'BOARD_DB' | 'AI_INFERRED' | 'DEFAULT_FALLBACK';
  scope: string;
  version: number;
  evidence: string | null;
  verified: boolean;
  needsConfirmation: boolean;
}

export interface CoverScoringRuleInput {
  correct?: number | null;
  wrong?: number | null;
  blank?: number | null;
  void_policy?: string | null;
  allow_negative?: boolean | null;
  evidence?: string | null;
}

export interface AiScoringRuleProposal {
  correct: number;
  wrong: number;
  blank: number;
  void_policy: 'AWARD_TO_ALL' | 'EXCLUDE_FROM_TOTAL' | 'CUSTOM_POINTS';
  allow_negative: boolean;
  evidence: string | null;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  modelUsed: string;
  inputTokens?: number;
  outputTokens?: number;
}

export interface AiScoringRuleProvider {
  inferRule(input: {
    board: string;
    evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE';
    coverSnippet: string;
  }): Promise<AiScoringRuleProposal | null>;
}

const CANONICAL_BOARD_DEFAULTS: Array<{
  boardKey: string;
  evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE';
  pointsCorrect: string;
  pointsWrong: string;
  pointsBlank: string;
  voidPolicy: 'AWARD_ALL' | 'EXCLUDE_FROM_TOTAL';
  allowNegative: boolean;
  evidence: string;
}> = [
  {
    boardKey: 'CEBRASPE',
    evaluationMode: 'TRUE_FALSE',
    pointsCorrect: '1.0000',
    pointsWrong: '-1.0000',
    pointsBlank: '0.0000',
    voidPolicy: 'AWARD_ALL',
    allowNegative: true,
    evidence: 'Regra padrão Cebraspe Certo/Errado (+1 acerto, -1 erro, 0 branco, anulada atribuída a todos).',
  },
  {
    boardKey: 'CEBRASPE',
    evaluationMode: 'SINGLE_CHOICE',
    pointsCorrect: '1.0000',
    pointsWrong: '0.0000',
    pointsBlank: '0.0000',
    voidPolicy: 'AWARD_ALL',
    allowNegative: false,
    evidence: 'Regra padrão Cebraspe múltipla escolha (+1 acerto, 0 erro, 0 branco, anulada atribuída a todos).',
  },
  {
    boardKey: 'FGV',
    evaluationMode: 'SINGLE_CHOICE',
    pointsCorrect: '1.0000',
    pointsWrong: '0.0000',
    pointsBlank: '0.0000',
    voidPolicy: 'AWARD_ALL',
    allowNegative: false,
    evidence: 'Regra padrão FGV múltipla escolha (+1 acerto, sem penalidade por erro).',
  },
  {
    boardKey: 'FCC',
    evaluationMode: 'SINGLE_CHOICE',
    pointsCorrect: '1.0000',
    pointsWrong: '0.0000',
    pointsBlank: '0.0000',
    voidPolicy: 'AWARD_ALL',
    allowNegative: false,
    evidence: 'Regra padrão FCC múltipla escolha (+1 acerto, sem penalidade por erro).',
  },
  {
    boardKey: 'VUNESP',
    evaluationMode: 'SINGLE_CHOICE',
    pointsCorrect: '1.0000',
    pointsWrong: '0.0000',
    pointsBlank: '0.0000',
    voidPolicy: 'AWARD_ALL',
    allowNegative: false,
    evidence: 'Regra padrão Vunesp múltipla escolha (+1 acerto, sem penalidade por erro).',
  },
  {
    boardKey: 'CESGRANRIO',
    evaluationMode: 'SINGLE_CHOICE',
    pointsCorrect: '1.0000',
    pointsWrong: '0.0000',
    pointsBlank: '0.0000',
    voidPolicy: 'AWARD_ALL',
    allowNegative: false,
    evidence: 'Regra padrão Cesgranrio múltipla escolha (+1 acerto, sem penalidade por erro).',
  },
];

export function normalizeBoardKey(raw: string | null | undefined): string {
  const upper = (raw ?? '').trim().toUpperCase();
  if (!upper) return 'UNKNOWN';
  if (upper.includes('CEBRASPE') || upper.includes('CESPE')) return 'CEBRASPE';
  if (upper.includes('FGV') || upper.includes('GETULIO') || upper.includes('GETÚLIO')) return 'FGV';
  if (upper.includes('FCC') || upper.includes('CARLOS CHAGAS')) return 'FCC';
  if (upper.includes('VUNESP')) return 'VUNESP';
  if (upper.includes('CESGRANRIO')) return 'CESGRANRIO';
  return upper.replace(/[^A-Z0-9_]/g, '_').slice(0, 40) || 'UNKNOWN';
}

function toDraftVoidPolicy(raw: string | null | undefined): 'AWARD_TO_ALL' | 'EXCLUDE_FROM_TOTAL' | 'CUSTOM_POINTS' {
  const u = (raw ?? '').trim().toUpperCase();
  if (u === 'EXCLUDE_FROM_TOTAL') return 'EXCLUDE_FROM_TOTAL';
  if (u === 'CUSTOM_POINTS') return 'CUSTOM_POINTS';
  return 'AWARD_TO_ALL';
}

function toDbVoidPolicy(raw: string | null | undefined): 'AWARD_ALL' | 'EXCLUDE_FROM_TOTAL' | 'CUSTOM_POINTS' {
  const u = (raw ?? '').trim().toUpperCase();
  if (u === 'EXCLUDE_FROM_TOTAL') return 'EXCLUDE_FROM_TOTAL';
  if (u === 'CUSTOM_POINTS') return 'CUSTOM_POINTS';
  return 'AWARD_ALL';
}

export async function ensureDefaultBoardScoringRules(db: AppDatabase): Promise<void> {
  try {
    await db
      .insert(boardScoringRules)
      .values(
        CANONICAL_BOARD_DEFAULTS.map((d) => ({
          boardKey: d.boardKey,
          evaluationMode: d.evaluationMode,
          scope: 'BOARD_DEFAULT',
          version: 1,
          pointsCorrect: d.pointsCorrect,
          pointsWrong: d.pointsWrong,
          pointsBlank: d.pointsBlank,
          voidPolicy: d.voidPolicy,
          allowNegative: d.allowNegative,
          source: 'SYSTEM_CANONICAL',
          evidence: d.evidence,
          verified: true,
        })),
      )
      .onConflictDoNothing();
  } catch {
    // Tolerancia em rolling deploy antes da migration 0026: segue com fallback canonico em memoria
  }
}

export async function findBoardScoringRule(
  db: AppDatabase,
  boardRaw: string | null | undefined,
  evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE',
): Promise<BoardScoringRuleRecord | null> {
  const boardKey = normalizeBoardKey(boardRaw);
  if (boardKey === 'UNKNOWN' || boardKey === 'GENERIC_MC') return null;

  try {
    await ensureDefaultBoardScoringRules(db);

    const rows = await db
      .select()
      .from(boardScoringRules)
      .where(
        and(
          eq(boardScoringRules.boardKey, boardKey),
          eq(boardScoringRules.evaluationMode, evaluationMode),
        ),
      )
      .orderBy(desc(boardScoringRules.verified), desc(boardScoringRules.version))
      .limit(1);

    if (rows[0]) return rows[0];
  } catch {
    // Fallback em memoria caso a tabela ainda nao tenha sido migrada no ambiente
  }

  const canonical = CANONICAL_BOARD_DEFAULTS.find(
    (d) => d.boardKey === boardKey && d.evaluationMode === evaluationMode,
  );
  if (!canonical) return null;
  const now = new Date();
  return {
    id: `canonical-${canonical.boardKey}-${canonical.evaluationMode}`,
    boardKey: canonical.boardKey,
    evaluationMode: canonical.evaluationMode,
    scope: 'BOARD_DEFAULT',
    version: 1,
    pointsCorrect: canonical.pointsCorrect,
    pointsWrong: canonical.pointsWrong,
    pointsBlank: canonical.pointsBlank,
    voidPolicy: canonical.voidPolicy,
    allowNegative: canonical.allowNegative,
    source: 'SYSTEM_CANONICAL',
    evidence: canonical.evidence,
    verified: true,
    createdAt: now,
    updatedAt: now,
  };
}

export async function resolveExamScoringRule(
  db: AppDatabase,
  input: {
    board: string | null | undefined;
    evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE';
    coverRule?: CoverScoringRuleInput | null;
    coverTextSnippet?: string | null;
    weightRules?: Array<{ from: number; to: number; weight: number; label?: string }> | null;
    aiProvider?: AiScoringRuleProvider | null;
    onAiQuotaCheck?: () => Promise<{ allowed: boolean; errorCode?: string | null; reason?: string | null }>;
    onAiUsed?: (meta: { modelUsed: string; inputTokens?: number; outputTokens?: number }) => Promise<void> | void;
  },
): Promise<{
  scoring: ResolvedScoringConfig;
  provenance: ScoringRuleProvenance;
  aiQuotaBlocked?: { errorCode: string; reason: string } | null;
}> {
  const weightRules =
    input.weightRules && input.weightRules.length > 0 ? input.weightRules : undefined;

  // 1. Precedência 1 (Decisão 12): Regra explícita escrita na própria prova/instruções
  if (input.coverRule && input.coverRule.evidence && input.coverRule.evidence.trim().length > 0) {
    const correct =
      typeof input.coverRule.correct === 'number' && input.coverRule.correct > 0
        ? input.coverRule.correct
        : 1;
    const wrong =
      typeof input.coverRule.wrong === 'number' && Number.isFinite(input.coverRule.wrong)
        ? input.coverRule.wrong
        : 0;
    const blank =
      typeof input.coverRule.blank === 'number' && Number.isFinite(input.coverRule.blank)
        ? input.coverRule.blank
        : 0;
    const allowNegative =
      typeof input.coverRule.allow_negative === 'boolean'
        ? input.coverRule.allow_negative
        : wrong < 0;

    return {
      scoring: {
        correct,
        wrong,
        blank,
        void_policy: toDraftVoidPolicy(input.coverRule.void_policy),
        allow_negative: allowNegative,
        ...(weightRules ? { weight_rules: weightRules } : {}),
      },
      provenance: {
        source: 'EXAM_INSTRUCTIONS',
        scope: 'EXAM_SPECIFIC',
        version: 1,
        evidence: input.coverRule.evidence.trim(),
        verified: true,
        needsConfirmation: false,
      },
    };
  }

  // 2. Precedência 2 (Decisão 11): Regra salva no banco para a banca + modo
  const boardKey = normalizeBoardKey(input.board);
  const dbRule = await findBoardScoringRule(db, boardKey, input.evaluationMode);
  if (dbRule) {
    return {
      scoring: {
        correct: Number(dbRule.pointsCorrect) || 1,
        wrong: Number(dbRule.pointsWrong) || 0,
        blank: Number(dbRule.pointsBlank) || 0,
        void_policy: toDraftVoidPolicy(dbRule.voidPolicy),
        allow_negative: dbRule.allowNegative,
        ...(weightRules ? { weight_rules: weightRules } : {}),
      },
      provenance: {
        source: 'BOARD_DB',
        scope: `${dbRule.boardKey}:${dbRule.evaluationMode}:${dbRule.scope}`,
        version: dbRule.version,
        evidence: dbRule.evidence ?? null,
        verified: dbRule.verified,
        needsConfirmation: !dbRule.verified,
      },
    };
  }

  // 3. Precedência 3 (Decisão 11 + 26-28): Regra ausente no banco -> checa cache verificado e consulta IA
  const snippet = (input.coverTextSnippet ?? '').trim().slice(0, 2000);
  if (boardKey !== 'UNKNOWN' && snippet.length >= 20) {
    const contentHash = computeContentHash(snippet);
    const contextHash = computeContextHash({
      boardKey,
      evaluationMode: input.evaluationMode,
    });

    const cached = await lookupVerifiedAnalysis(db, 'SCORING_RULE', contentHash, contextHash);
    if (cached && typeof cached.resultJson.correct === 'number') {
      const r = cached.resultJson;
      return {
        scoring: {
          correct: Number(r.correct) || 1,
          wrong: Number(r.wrong) || 0,
          blank: Number(r.blank) || 0,
          void_policy: toDraftVoidPolicy(String(r.void_policy ?? 'AWARD_TO_ALL')),
          allow_negative: Boolean(r.allow_negative),
          ...(weightRules ? { weight_rules: weightRules } : {}),
        },
        provenance: {
          source: 'AI_INFERRED',
          scope: `${boardKey}:${input.evaluationMode}:VERIFIED_CACHE`,
          version: 1,
          evidence: typeof r.evidence === 'string' ? r.evidence : null,
          verified: true,
          needsConfirmation: false,
        },
      };
    }

    if (input.aiProvider) {
      if (input.onAiQuotaCheck) {
        const quotaRes = await input.onAiQuotaCheck();
        if (!quotaRes.allowed) {
          return {
            scoring: defaultFallbackScoring(input.evaluationMode, weightRules),
            provenance: {
              source: 'DEFAULT_FALLBACK',
              scope: `${boardKey}:${input.evaluationMode}`,
              version: 1,
              evidence: null,
              verified: false,
              needsConfirmation: true,
            },
            aiQuotaBlocked: {
              errorCode: quotaRes.errorCode ?? 'AI_DAILY_QUOTA_EXHAUSTED',
              reason:
                quotaRes.reason ??
                'A correção está temporariamente indisponível porque a cota diária de IA foi atingida. Tente novamente no próximo dia.',
            },
          };
        }
      }

      const proposal = await input.aiProvider.inferRule({
        board: boardKey,
        evaluationMode: input.evaluationMode,
        coverSnippet: snippet,
      });

      if (proposal) {
        await input.onAiUsed?.({
          modelUsed: proposal.modelUsed,
          inputTokens: proposal.inputTokens,
          outputTokens: proposal.outputTokens,
        });

        // Verificação independente contra o material: exige evidência textual real contida no trecho
        const evidencePresentInSnippet =
          Boolean(proposal.evidence && proposal.evidence.trim().length >= 8) &&
          snippet.toLowerCase().includes(proposal.evidence!.trim().toLowerCase().slice(0, 24));
        const validBounds =
          proposal.correct > 0 &&
          proposal.correct <= 100 &&
          proposal.wrong >= -100 &&
          proposal.wrong <= 0 &&
          proposal.blank >= -100 &&
          proposal.blank <= 10;
        const autoVerified = validBounds && evidencePresentInSnippet;

        await storeAiAnalysis(db, {
          analysisType: 'SCORING_RULE',
          contentHash,
          contextHash,
          resultJson: {
            correct: proposal.correct,
            wrong: proposal.wrong,
            blank: proposal.blank,
            void_policy: proposal.void_policy,
            allow_negative: proposal.allow_negative,
            evidence: proposal.evidence,
          },
          aiConfidence: proposal.confidence,
          verificationStatus: autoVerified ? 'AUTO_VERIFIED' : 'UNVERIFIED',
          evidenceJson: {
            evidencePresentInSnippet,
            validBounds,
          },
          modelUsed: proposal.modelUsed,
        });

        await db
          .insert(boardScoringRules)
          .values({
            boardKey,
            evaluationMode: input.evaluationMode,
            scope: 'BOARD_DEFAULT',
            version: 1,
            pointsCorrect: proposal.correct.toFixed(4),
            pointsWrong: proposal.wrong.toFixed(4),
            pointsBlank: proposal.blank.toFixed(4),
            voidPolicy: toDbVoidPolicy(proposal.void_policy),
            allowNegative: proposal.allow_negative,
            source: 'AI_INFERRED',
            evidence: proposal.evidence,
            verified: autoVerified,
          })
          .onConflictDoNothing();

        return {
          scoring: {
            correct: proposal.correct,
            wrong: proposal.wrong,
            blank: proposal.blank,
            void_policy: proposal.void_policy,
            allow_negative: proposal.allow_negative,
            ...(weightRules ? { weight_rules: weightRules } : {}),
          },
          provenance: {
            source: 'AI_INFERRED',
            scope: `${boardKey}:${input.evaluationMode}`,
            version: 1,
            evidence: proposal.evidence,
            verified: autoVerified,
            needsConfirmation: !autoVerified,
          },
        };
      }
    }
  }

  return {
    scoring: defaultFallbackScoring(input.evaluationMode, weightRules),
    provenance: {
      source: 'DEFAULT_FALLBACK',
      scope: `${boardKey}:${input.evaluationMode}`,
      version: 1,
      evidence: null,
      verified: false,
      needsConfirmation: boardKey !== 'GENERIC_MC' && boardKey !== 'UNKNOWN',
    },
  };
}

function defaultFallbackScoring(
  evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE',
  weightRules?: Array<{ from: number; to: number; weight: number; label?: string }>,
): ResolvedScoringConfig {
  return evaluationMode === 'SINGLE_CHOICE'
    ? {
        correct: 1,
        wrong: 0,
        blank: 0,
        void_policy: 'AWARD_TO_ALL',
        allow_negative: false,
        ...(weightRules ? { weight_rules: weightRules } : {}),
      }
    : {
        correct: 1,
        wrong: -1,
        blank: 0,
        void_policy: 'AWARD_TO_ALL',
        allow_negative: true,
        ...(weightRules ? { weight_rules: weightRules } : {}),
      };
}
