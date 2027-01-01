import type { ScoringRuleConfig } from '@/modules/assessment/engine';
import { resolveLocalRule } from './parallel-rules';
import type { LocalReading } from './parallel-score';

export interface PublicRuleSource {
  url: string;
  section: string;
  evidence?: string;
  isRectification?: boolean;
  publishedAt?: string;
}

export interface PublicEditalRuleCandidate {
  contestId: string;
  cargoCode: string | null;
  questionCount: number;
  pointsPerCorrect: number;
  pointsPerWrong: number;
  pointsPerBlank: number;
  allowNegativeScore: boolean;
  voidPolicy: 'EXCLUDE_FROM_TOTAL' | 'AWARD_ALL' | 'CUSTOM_POINTS';
  weightRules?: Array<{ from: number; to: number; weight: number }>;
  divisor?: number;
  source: PublicRuleSource;
}

export interface PublicEditalLookupContext {
  contestId: string;
  cargoCode: string | null;
  questionCount: number;
  mode: LocalReading['mode'];
}

export interface PublicEditalLookupProvider {
  /** Busca apenas dados públicos do concurso (nunca recebe respostas individuais do candidato). */
  lookupOfficialRules(ctx: PublicEditalLookupContext): Promise<PublicEditalRuleCandidate[]>;
}

export type RuleResolutionStatus =
  | 'RESOLVED_CATALOG'
  | 'RESOLVED_COVER'
  | 'RESOLVED_EDITAL'
  | 'RESOLVED_RECTIFICATION'
  | 'PENDING_RULE';

export type PendingRuleReason =
  'EDITAL_MISSING' | 'SITE_UNAVAILABLE' | 'CARGO_MISMATCH' | 'CONFLICTING_SOURCES' | null;

export interface ResolvedRuleOutcome {
  status: RuleResolutionStatus;
  rule: (ScoringRuleConfig & { divisor?: number }) | null;
  sources: PublicRuleSource[];
  note?: string;
  pendingReason: PendingRuleReason;
  /** Decisão 22: nunca pede ao usuário que envie edital, escolha pesos ou confirme regras. */
  requiresUserAction: false;
}

function rulesEquivalent(a: PublicEditalRuleCandidate, b: PublicEditalRuleCandidate): boolean {
  return (
    a.pointsPerCorrect === b.pointsPerCorrect &&
    a.pointsPerWrong === b.pointsPerWrong &&
    a.pointsPerBlank === b.pointsPerBlank &&
    a.allowNegativeScore === b.allowNegativeScore &&
    a.voidPolicy === b.voidPolicy &&
    (a.divisor ?? 1) === (b.divisor ?? 1) &&
    JSON.stringify(a.weightRules ?? []) === JSON.stringify(b.weightRules ?? [])
  );
}

/**
 * Decisões 8, 13 e 22 — Resolve automaticamente regras de pontuação com proveniência:
 * 1. Catálogo verificado por SHA-256 (quando disponível e consistente).
 * 2. Instruções explícitas da capa (pesos completos e sem ambiguidade).
 * 3. Consulta pública a editais e retificações (somente metadados públicos do concurso).
 * 4. Na ausência de evidência ou conflito não resolvido: aplica Decisão 13 (nota oficial pendente,
 *    sem pedir ação ao usuário).
 */
export async function resolveScoringRuleWithEditalFallback(input: {
  reading: LocalReading;
  cargoCode?: string | null;
  coverRuleEvidence?: {
    pointsPerCorrect: number;
    pointsPerWrong: number;
    pointsPerBlank: number;
    allowNegativeScore: boolean;
    voidPolicy: 'EXCLUDE_FROM_TOTAL' | 'AWARD_ALL' | 'CUSTOM_POINTS';
    evidenceText: string;
  } | null;
  editalProvider?: PublicEditalLookupProvider | null;
}): Promise<ResolvedRuleOutcome> {
  const { reading } = input;

  // 1. Precedência 1: Regra explícita escrita na capa do caderno
  if (input.coverRuleEvidence && input.coverRuleEvidence.evidenceText.trim().length > 0) {
    const weightsOk =
      reading.weights.length === 0 || reading.weights.length === reading.answers.length;
    if (weightsOk) {
      return {
        status: 'RESOLVED_COVER',
        rule: {
          pointsPerCorrect: input.coverRuleEvidence.pointsPerCorrect,
          pointsPerWrong: input.coverRuleEvidence.pointsPerWrong,
          pointsPerBlank: input.coverRuleEvidence.pointsPerBlank,
          allowNegativeScore: input.coverRuleEvidence.allowNegativeScore,
          voidPolicy: input.coverRuleEvidence.voidPolicy,
        },
        sources: [
          {
            url: 'local://exam-cover',
            section: 'Instruções da capa',
            evidence: input.coverRuleEvidence.evidenceText.trim(),
          },
        ],
        pendingReason: null,
        requiresUserAction: false,
      };
    }
  }

  // 2. Precedência 2: Perfil oficial verificado no catálogo local
  const local = resolveLocalRule(reading);
  if (local) {
    return {
      status: 'RESOLVED_CATALOG',
      rule: local.rule,
      sources: local.sources,
      note: local.note,
      pendingReason: null,
      requiresUserAction: false,
    };
  }

  // 3. Precedência 3: Busca pública de edital e retificações (somente dados públicos)
  if (!input.editalProvider) {
    return {
      status: 'PENDING_RULE',
      rule: null,
      sources: [],
      pendingReason: 'EDITAL_MISSING',
      requiresUserAction: false,
    };
  }

  let candidates: PublicEditalRuleCandidate[];
  try {
    candidates = await input.editalProvider.lookupOfficialRules({
      contestId: reading.id ?? 'unknown',
      cargoCode: input.cargoCode ?? null,
      questionCount: reading.answers.length,
      mode: reading.mode,
    });
  } catch {
    // Site da banca/órgão indisponível: preserva contagens e mantém nota pendente sem pedir ação
    return {
      status: 'PENDING_RULE',
      rule: null,
      sources: [],
      pendingReason: 'SITE_UNAVAILABLE',
      requiresUserAction: false,
    };
  }

  if (candidates.length === 0) {
    return {
      status: 'PENDING_RULE',
      rule: null,
      sources: [],
      pendingReason: 'EDITAL_MISSING',
      requiresUserAction: false,
    };
  }

  // Filtra estritamente por quantidade e cargo compatível (recusa regra de outro cargo)
  const expectedCargo = (input.cargoCode ?? '').trim().toUpperCase();
  const matching = candidates.filter((c) => {
    if (c.questionCount !== reading.answers.length) return false;
    if (expectedCargo && c.cargoCode && c.cargoCode.trim().toUpperCase() !== expectedCargo) {
      return false;
    }
    if (expectedCargo && !c.cargoCode) {
      return false;
    }
    return true;
  });

  if (matching.length === 0) {
    return {
      status: 'PENDING_RULE',
      rule: null,
      sources: [],
      pendingReason: 'CARGO_MISMATCH',
      requiresUserAction: false,
    };
  }

  // Retificações oficiais têm precedência sobre o edital original
  const rectifications = matching
    .filter((c) => c.source.isRectification)
    .sort((a, b) => (b.source.publishedAt ?? '').localeCompare(a.source.publishedAt ?? ''));

  const authoritativePool = rectifications.length > 0 ? [rectifications[0]!] : matching;
  const first = authoritativePool[0]!;
  const hasConflict = authoritativePool.some((c) => !rulesEquivalent(first, c));
  if (hasConflict) {
    return {
      status: 'PENDING_RULE',
      rule: null,
      sources: authoritativePool.map((c) => c.source),
      pendingReason: 'CONFLICTING_SOURCES',
      requiresUserAction: false,
    };
  }

  const allSources =
    rectifications.length > 0
      ? [...matching.filter((c) => !c.source.isRectification).map((c) => c.source), first.source]
      : authoritativePool.map((c) => c.source);

  return {
    status: rectifications.length > 0 ? 'RESOLVED_RECTIFICATION' : 'RESOLVED_EDITAL',
    rule: {
      pointsPerCorrect: first.pointsPerCorrect,
      pointsPerWrong: first.pointsPerWrong,
      pointsPerBlank: first.pointsPerBlank,
      allowNegativeScore: first.allowNegativeScore,
      voidPolicy: first.voidPolicy,
      weightRules: first.weightRules,
      divisor: first.divisor,
    },
    sources: allSources,
    pendingReason: null,
    requiresUserAction: false,
  };
}
