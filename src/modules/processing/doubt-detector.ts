import type { CompactV2ImportPayload } from '@/modules/imports/compact-v2-adapter';
import type { OmrCropReferenceJson } from '@/server/db/schema/processing';
import type { ScoringRuleProvenance } from './scoring-rules-service';

export type DoubtKind =
  | 'OUT_OF_RANGE_OFFICIAL_KEY'
  | 'OUT_OF_RANGE_USER_ANSWER'
  | 'DUPLICATE_QUESTION_NUMBER'
  | 'MISSING_QUESTION_NUMBER'
  | 'LOW_CONFIDENCE_OMR'
  | 'BROWSER_SERVER_DIVERGENCE'
  | 'UNCERTAIN_BOOKLET'
  | 'MISSING_OFFICIAL_KEY'
  | 'EMPTY_OR_TRUNCATED_STATEMENT'
  | 'UNCERTAIN_SCORING_RULE';

export interface CorrectionDoubtItem {
  id: string;
  questionNumber: number | null;
  kind: DoubtKind;
  reason: string;
  excerpt: string | null;
  suggestedValue: string | null;
  validOptions: string[];
  resolved: boolean;
  resolvedBy: 'AUTO' | 'AI_VERIFIED' | 'HUMAN' | null;
  requiresHumanReview: boolean;
  affectsScore: boolean;
}

export interface DoubtDetectionInput {
  draft: CompactV2ImportPayload;
  hasKeyFile: boolean;
  omrCrops?: OmrCropReferenceJson[];
  omrConfidencesByQuestion?: ReadonlyMap<number, number>;
  detectedBooklets?: Record<string, Array<{ n: number; answer: string }>> | null;
  selectedBooklet?: string | null;
  coverBooklet?: string | null;
  browserDivergences?: Array<{ questionNumber: number; browserValue: string; serverValue: string }>;
  scoringRuleProvenance?: ScoringRuleProvenance | null;
}

export interface AiDoubtProposal {
  doubtId: string;
  questionNumber: number | null;
  proposedValue: string | null;
  proposedStatus?: 'ANSWERED' | 'BLANK' | 'FINAL' | 'VOID' | null;
  evidenceQuote?: string | null;
  aiConfidence: 'HIGH' | 'MEDIUM' | 'LOW';
}

// Em OMR por delta de preenchimento (|fill_c - fill_e|), bolhas nitidas ficam tipicamente entre 0.55 e 0.85;
// abaixo de 0.25 (ou marcadas em omrCrops) indica baixa confianca real / rasura.
const LOW_CONFIDENCE_THRESHOLD = 0.25;

function getValidOptionsForQuestion(q: CompactV2ImportPayload['questions'][number]): string[] {
  const type = (q.t || 'TRUE_FALSE').trim().toUpperCase();
  if (type === 'TRUE_FALSE') {
    return ['TRUE', 'FALSE'];
  }
  const keys = (q.a ?? [])
    .map(([k]) => (k ?? '').trim().toUpperCase())
    .filter(Boolean);
  return keys.length > 0 ? Array.from(new Set(keys)) : ['A', 'B', 'C', 'D', 'E'];
}

function normalizeAnswerVal(val: unknown, questionType: string): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim().toUpperCase();
  if (!s) return null;
  if (questionType.toUpperCase() === 'TRUE_FALSE') {
    if (s === 'C' || s === 'CERTO' || s === 'TRUE') return 'TRUE';
    if (s === 'E' || s === 'ERRADO' || s === 'FALSE') return 'FALSE';
  }
  return s;
}

/**
 * Executa verificacoes deterministicas de duvida e risco de erro mesmo apos leitura automatica
 * bem-sucedida (Decisao 23). Provas 100% legiveis e coerentes retornam lista vazia -> zero IA!
 */
export function detectCorrectionDoubts(input: DoubtDetectionInput): CorrectionDoubtItem[] {
  const doubts: CorrectionDoubtItem[] = [];
  const { draft } = input;
  const seenNumbers = new Set<number>();
  const cropByQ = new Map((input.omrCrops ?? []).map((c) => [c.questionNumber, c]));

  const expected = Math.max(
    draft.validation?.expected_questions ?? 0,
    draft.questions.reduce((acc, q) => Math.max(acc, q.n), 0),
  );

  for (const q of draft.questions) {
    const validOptions = getValidOptionsForQuestion(q);
    const validSet = new Set(validOptions);
    const qType = (q.t || 'TRUE_FALSE').trim().toUpperCase();

    if (seenNumbers.has(q.n)) {
      doubts.push({
        id: `dup-${q.n}`,
        questionNumber: q.n,
        kind: 'DUPLICATE_QUESTION_NUMBER',
        reason: `Número da questão #${q.n} apareceu duplicado na leitura.`,
        excerpt: q.s.slice(0, 180),
        suggestedValue: null,
        validOptions,
        resolved: false,
        resolvedBy: null,
        requiresHumanReview: true,
        affectsScore: true,
      });
    }
    seenNumbers.add(q.n);

    if (!q.s || q.s.trim().length < 5) {
      doubts.push({
        id: `stmt-${q.n}`,
        questionNumber: q.n,
        kind: 'EMPTY_OR_TRUNCATED_STATEMENT',
        reason: `Enunciado da questão #${q.n} ausente ou incompleto.`,
        excerpt: q.s || null,
        suggestedValue: null,
        validOptions,
        resolved: false,
        resolvedBy: null,
        requiresHumanReview: false,
        affectsScore: false,
      });
    }

    // Gabarito oficial fora da faixa ou ausente quando arquivo de gabarito foi enviado
    const gStatus = q.g.status.trim().toUpperCase();
    if (gStatus === 'UNKNOWN' && input.hasKeyFile) {
      doubts.push({
        id: `key-missing-${q.n}`,
        questionNumber: q.n,
        kind: 'MISSING_OFFICIAL_KEY',
        reason: `Gabarito oficial da questão #${q.n} não foi encontrado no arquivo enviado.`,
        excerpt: q.s.slice(0, 180),
        suggestedValue: null,
        validOptions,
        resolved: false,
        resolvedBy: null,
        requiresHumanReview: true,
        affectsScore: true,
      });
    } else if (gStatus !== 'VOID' && gStatus !== 'UNKNOWN') {
      const gVal = normalizeAnswerVal(q.g.value, qType);
      if (!gVal || !validSet.has(gVal)) {
        doubts.push({
          id: `key-range-${q.n}`,
          questionNumber: q.n,
          kind: 'OUT_OF_RANGE_OFFICIAL_KEY',
          reason: `Gabarito "${gVal ?? 'vazio'}" fora das alternativas válidas (${validOptions.join(', ')}) na questão #${q.n}.`,
          excerpt: q.s.slice(0, 180),
          suggestedValue: null,
          validOptions,
          resolved: false,
          resolvedBy: null,
          requiresHumanReview: true,
          affectsScore: true,
        });
      }
    }

    // Resposta do usuário fora da faixa ou ilegível/baixa confiança OMR
    const uStatus = q.u.status.trim().toUpperCase();
    const crop = cropByQ.get(q.n);
    const omrConf = input.omrConfidencesByQuestion?.get(q.n) ?? crop?.confidence ?? null;

    if (uStatus === 'UNREADABLE' || uStatus === 'UNKNOWN') {
      doubts.push({
        id: `omr-unreadable-${q.n}`,
        questionNumber: q.n,
        kind: 'LOW_CONFIDENCE_OMR',
        reason: `Marcação da questão #${q.n} está ilegível ou ambígua e permanece pendente (distinta de branco).`,
        excerpt: crop?.reason ? `Sinal OMR: ${crop.reason}` : null,
        suggestedValue: null,
        validOptions,
        resolved: false,
        resolvedBy: null,
        requiresHumanReview: true,
        affectsScore: true,
      });
    } else if (uStatus === 'ANSWERED') {
      const uVal = normalizeAnswerVal(q.u.value, qType);
      if (!uVal || !validSet.has(uVal)) {
        doubts.push({
          id: `ans-range-${q.n}`,
          questionNumber: q.n,
          kind: 'OUT_OF_RANGE_USER_ANSWER',
          reason: `Resposta marcada "${uVal ?? 'vazia'}" fora das alternativas válidas (${validOptions.join(', ')}) na questão #${q.n}.`,
          excerpt: q.s.slice(0, 180),
          suggestedValue: null,
          validOptions,
          resolved: false,
          resolvedBy: null,
          requiresHumanReview: true,
          affectsScore: true,
        });
      } else if (omrConf !== null && omrConf < LOW_CONFIDENCE_THRESHOLD) {
        doubts.push({
          id: `omr-lowconf-${q.n}`,
          questionNumber: q.n,
          kind: 'LOW_CONFIDENCE_OMR',
          reason: `Marcação da questão #${q.n} lida com baixa confiança (${Math.round(omrConf * 100)}%).`,
          excerpt: `Leitura automática sugeriu "${uVal}" com baixa confiança.`,
          suggestedValue: uVal,
          validOptions,
          resolved: false,
          resolvedBy: null,
          requiresHumanReview: true,
          affectsScore: true,
        });
      }
    }
  }

  // Numeros ausentes na sequencia 1..expected
  for (let n = 1; n <= expected; n += 1) {
    if (!seenNumbers.has(n)) {
      doubts.push({
        id: `missing-${n}`,
        questionNumber: n,
        kind: 'MISSING_QUESTION_NUMBER',
        reason: `Questão #${n} ausente na numeração extraída (esperado 1..${expected}).`,
        excerpt: null,
        suggestedValue: null,
        validOptions: [],
        resolved: false,
        resolvedBy: null,
        requiresHumanReview: true,
        affectsScore: true,
      });
    }
  }

  // Divergencias entre leitura do navegador e do servidor
  for (const div of input.browserDivergences ?? []) {
    doubts.push({
      id: `div-${div.questionNumber}`,
      questionNumber: div.questionNumber,
      kind: 'BROWSER_SERVER_DIVERGENCE',
      reason: `Divergência entre leitura do navegador ("${div.browserValue}") e servidor ("${div.serverValue}") na questão #${div.questionNumber}.`,
      excerpt: `Navegador: ${div.browserValue} | Servidor: ${div.serverValue}`,
      suggestedValue: div.serverValue,
      validOptions: [],
      resolved: false,
      resolvedBy: null,
      requiresHumanReview: true,
      affectsScore: true,
    });
  }

  // Multiplos cadernos sem correspondencia clara com o caderno da capa
  if (input.detectedBooklets && Object.keys(input.detectedBooklets).length > 1) {
    const bookletNames = Object.keys(input.detectedBooklets);
    const coverNorm = (input.coverBooklet ?? '').trim().toLowerCase();
    const matched =
      coverNorm.length > 0 &&
      bookletNames.some(
        (b) => b.toLowerCase().includes(coverNorm) || coverNorm.includes(b.toLowerCase()),
      );
    if (!matched && !input.selectedBooklet) {
      doubts.push({
        id: 'booklet-uncertain',
        questionNumber: null,
        kind: 'UNCERTAIN_BOOKLET',
        reason: `Gabarito contém múltiplos cadernos (${bookletNames.join(', ')}) sem correspondência segura com a capa da prova.`,
        excerpt: `Cadernos encontrados: ${bookletNames.join(', ')}`,
        suggestedValue: bookletNames[0] ?? null,
        validOptions: bookletNames,
        resolved: false,
        resolvedBy: null,
        requiresHumanReview: true,
        affectsScore: true,
      });
    }
  }

  // Regra de pontuacao sem evidencia suficiente
  if (input.scoringRuleProvenance?.needsConfirmation) {
    doubts.push({
      id: 'scoring-rule-confirm',
      questionNumber: null,
      kind: 'UNCERTAIN_SCORING_RULE',
      reason: 'Regra de pontuação não foi comprovada com evidência suficiente na prova ou na base de bancas; confirme antes de fechar a nota.',
      excerpt: input.scoringRuleProvenance.evidence,
      suggestedValue: null,
      validOptions: [],
      resolved: false,
      resolvedBy: null,
      requiresHumanReview: true,
      affectsScore: true,
    });
  }

  return doubts;
}

/**
 * Agrupa questoes duvidosas em lotes pequenos (Decisao 24) para chamadas curtas e objetivas a IA.
 */
export function groupDoubtsIntoSmallBatches(
  doubts: CorrectionDoubtItem[],
  maxPerBatch = 5,
): CorrectionDoubtItem[][] {
  const safeMax = Math.max(1, maxPerBatch);
  const batches: CorrectionDoubtItem[][] = [];
  for (let i = 0; i < doubts.length; i += safeMax) {
    batches.push(doubts.slice(i, i + safeMax));
  }
  return batches;
}

/**
 * Conferencia independente da proposta da IA (Decisao 28):
 * a confianca declarada pela IA e apenas indicacao; exige valor dentro das alternativas validas
 * e evidencia consistente com o material de origem. Caso contrario, encaminha para conferencia humana.
 */
export function verifyAiDoubtResolution(
  doubt: CorrectionDoubtItem,
  proposal: AiDoubtProposal,
  sourceMaterialText?: string | null,
): {
  accepted: boolean;
  requiresHumanReview: boolean;
  normalizedValue: string | null;
  reason: string;
} {
  if (proposal.proposedStatus === 'VOID' && doubt.kind === 'MISSING_OFFICIAL_KEY') {
    const hasEvidence =
      Boolean(proposal.evidenceQuote && sourceMaterialText) &&
      sourceMaterialText!.toLowerCase().includes(proposal.evidenceQuote!.trim().toLowerCase().slice(0, 16));
    if (hasEvidence) {
      return {
        accepted: true,
        requiresHumanReview: false,
        normalizedValue: null,
        reason: 'Anulação confirmada com evidência no material.',
      };
    }
    return {
      accepted: false,
      requiresHumanReview: true,
      normalizedValue: null,
      reason: 'IA sugeriu anulação sem evidência independente verificável.',
    };
  }

  const val = proposal.proposedValue ? proposal.proposedValue.trim().toUpperCase() : null;
  if (!val) {
    return {
      accepted: false,
      requiresHumanReview: true,
      normalizedValue: null,
      reason: 'IA não retornou valor conclusivo; encaminhado ao usuário.',
    };
  }

  if (doubt.validOptions.length > 0 && !doubt.validOptions.includes(val)) {
    return {
      accepted: false,
      requiresHumanReview: true,
      normalizedValue: null,
      reason: `Valor "${val}" sugerido pela IA está fora das alternativas válidas (${doubt.validOptions.join(', ')}).`,
    };
  }

  // Exige evidencia independente quando o material de origem esta disponivel
  if (sourceMaterialText && sourceMaterialText.trim().length > 0) {
    const quote = (proposal.evidenceQuote ?? '').trim().toLowerCase();
    const quoteFound = quote.length >= 4 && sourceMaterialText.toLowerCase().includes(quote.slice(0, 24));
    if (!quoteFound) {
      return {
        accepted: false,
        requiresHumanReview: true,
        normalizedValue: val,
        reason: 'Sugestão da IA sem evidência verificável no trecho original; requer conferência do usuário.',
      };
    }
  } else if (proposal.aiConfidence === 'LOW') {
    return {
      accepted: false,
      requiresHumanReview: true,
      normalizedValue: val,
      reason: 'Confiança insuficiente sem evidência independente; requer conferência do usuário.',
    };
  }

  return {
    accepted: true,
    requiresHumanReview: false,
    normalizedValue: val,
    reason: 'Proposta da IA verificada contra o material.',
  };
}
