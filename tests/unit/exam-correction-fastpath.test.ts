import { describe, expect, it } from 'vitest';
import type { CompactV2ImportPayload } from '@/modules/imports/compact-v2-adapter';
import { validateBrowserExtractionForServerAcceptance } from '@/modules/processing/browser-extraction-contract';
import {
  detectCorrectionDoubts,
  groupDoubtsIntoSmallBatches,
  verifyAiDoubtResolution,
} from '@/modules/processing/doubt-detector';
import { evaluateDraftWithAssessmentEngine } from '@/modules/processing/score-evaluator';

function makeDraft(overrides?: Partial<CompactV2ImportPayload>): CompactV2ImportPayload {
  return {
    schema_version: '2.0',
    prompt_version: '2.0.1',
    exam: {
      title: 'Prova Referência FGV',
      board: 'FGV',
      year: 2025,
      evaluation_mode: 'SINGLE_CHOICE',
      scoring: {
        correct: 1,
        wrong: 0,
        blank: 0,
        void_policy: 'AWARD_TO_ALL',
        allow_negative: false,
      },
    },
    booklets: [{ id: 'B1', code: 'BRANCA', version: null, expected_questions: 3 }],
    documents: [],
    materials: [],
    taxonomies: [],
    questions: [
      {
        n: 1,
        booklet: 'B1',
        t: 'SINGLE_CHOICE',
        s: 'Enunciado da questão 1 completo.',
        a: [
          ['A', 'Opção A'],
          ['B', 'Opção B'],
          ['C', 'Opção C'],
          ['D', 'Opção D'],
        ],
        m: [],
        p: [1],
        c: [],
        g: { status: 'FINAL', value: 'A' },
        u: { status: 'ANSWERED', value: 'A' },
      },
      {
        n: 2,
        booklet: 'B1',
        t: 'SINGLE_CHOICE',
        s: 'Enunciado da questão 2 completo.',
        a: [
          ['A', 'Opção A'],
          ['B', 'Opção B'],
          ['C', 'Opção C'],
          ['D', 'Opção D'],
        ],
        m: [],
        p: [1],
        c: [],
        g: { status: 'VOID', value: null },
        u: { status: 'ANSWERED', value: 'B' },
      },
      {
        n: 3,
        booklet: 'B1',
        t: 'SINGLE_CHOICE',
        s: 'Enunciado da questão 3 completo.',
        a: [
          ['A', 'Opção A'],
          ['B', 'Opção B'],
          ['C', 'Opção C'],
          ['D', 'Opção D'],
        ],
        m: [],
        p: [1],
        c: [],
        g: { status: 'FINAL', value: 'C' },
        u: { status: 'BLANK', value: null },
      },
    ],
    validation: {
      expected_questions: 3,
      extracted_questions: 3,
      missing_numbers: [],
      duplicated_numbers: [],
      unresolved_answers: [],
      unresolved_classifications: [],
      review_required: [],
    },
    ...overrides,
  };
}

describe('Caminho rápido de correção — Dúvidas, Verificação IA, Motor e Navegador', () => {
  it('retorna zero dúvidas para prova legível coerente (zero chamadas à IA)', () => {
    const draft = makeDraft();
    const doubts = detectCorrectionDoubts({
      draft,
      hasKeyFile: true,
      scoringRuleProvenance: {
        source: 'BOARD_DB',
        scope: 'FGV:SINGLE_CHOICE:BOARD_DEFAULT',
        version: 1,
        evidence: 'Regra padrão',
        verified: true,
        needsConfirmation: false,
      },
    });
    expect(doubts).toEqual([]);

    const score = evaluateDraftWithAssessmentEngine(draft, doubts);
    expect(score.isPartial).toBe(false);
    expect(score.pendingReviewCount).toBe(0);
    expect(score.correctCount).toBe(1);
    expect(score.voidCount).toBe(1);
    expect(score.blankCount).toBe(1);
    expect(score.netScore).toBe(2); // 1 acerto + 1 anulada AWARD_ALL
  });

  it('detecta alternativa fora da faixa, OMR de baixa confiança, caderno incerto e marca nota como parcial', () => {
    const draft = makeDraft();
    draft.questions[0]!.g = { status: 'FINAL', value: 'E' }; // fora de A-D
    draft.questions[2]!.u = { status: 'UNREADABLE', value: null }; // pendente, nunca BLANK!

    const doubts = detectCorrectionDoubts({
      draft,
      hasKeyFile: true,
      omrConfidencesByQuestion: new Map([[1, 0.98]]),
      detectedBooklets: { AZUL: [], AMARELA: [] },
      selectedBooklet: null,
      coverBooklet: null,
    });

    expect(doubts.some((d) => d.kind === 'OUT_OF_RANGE_OFFICIAL_KEY' && d.questionNumber === 1)).toBe(true);
    expect(doubts.some((d) => d.kind === 'LOW_CONFIDENCE_OMR' && d.questionNumber === 3)).toBe(true);
    expect(doubts.some((d) => d.kind === 'UNCERTAIN_BOOKLET')).toBe(true);

    const score = evaluateDraftWithAssessmentEngine(draft, doubts);
    expect(score.isPartial).toBe(true);
    expect(score.pendingReviewCount).toBeGreaterThanOrEqual(2);
    expect(score.blankCount).toBe(0); // UNREADABLE nunca e convertido em BLANK!
  });

  it('agrupa dúvidas em lotes pequenos e exige evidência independente para aceitar proposta da IA', () => {
    const fakeDoubts = Array.from({ length: 12 }, (_, idx) => ({
      id: `d-${idx + 1}`,
      questionNumber: idx + 1,
      kind: 'OUT_OF_RANGE_OFFICIAL_KEY' as const,
      reason: 'Fora da faixa',
      excerpt: 'Questão 1 gabarito oficial: letra B',
      suggestedValue: null,
      validOptions: ['A', 'B', 'C', 'D'],
      resolved: false,
      resolvedBy: null,
      requiresHumanReview: true,
      affectsScore: true,
    }));

    const batches = groupDoubtsIntoSmallBatches(fakeDoubts, 5);
    expect(batches.map((b) => b.length)).toEqual([5, 5, 2]);

    // IA declara HIGH mas valor esta fora da faixa -> rejeitado e vai para usuario
    const rejectedOutOfRange = verifyAiDoubtResolution(
      fakeDoubts[0]!,
      {
        doubtId: 'd-1',
        questionNumber: 1,
        proposedValue: 'E',
        evidenceQuote: 'letra E',
        aiConfidence: 'HIGH',
      },
      'Questão 1 gabarito oficial: letra B',
    );
    expect(rejectedOutOfRange.accepted).toBe(false);
    expect(rejectedOutOfRange.requiresHumanReview).toBe(true);

    // IA declara HIGH sem evidencia no texto -> encaminhado para conferencia humana
    const rejectedNoEvidence = verifyAiDoubtResolution(
      fakeDoubts[0]!,
      {
        doubtId: 'd-1',
        questionNumber: 1,
        proposedValue: 'B',
        evidenceQuote: 'trecho inventado que nao existe',
        aiConfidence: 'HIGH',
      },
      'Questão 1 gabarito oficial: letra B',
    );
    expect(rejectedNoEvidence.accepted).toBe(false);
    expect(rejectedNoEvidence.requiresHumanReview).toBe(true);

    // IA com evidencia presente no trecho e dentro da faixa -> aceito!
    const accepted = verifyAiDoubtResolution(
      fakeDoubts[0]!,
      {
        doubtId: 'd-1',
        questionNumber: 1,
        proposedValue: 'B',
        evidenceQuote: 'gabarito oficial: letra B',
        aiConfidence: 'MEDIUM',
      },
      'Questão 1 gabarito oficial: letra B',
    );
    expect(accepted.accepted).toBe(true);
    expect(accepted.requiresHumanReview).toBe(false);
    expect(accepted.normalizedValue).toBe('B');
  });

  it('valida payload extraído no navegador e dispara handoff ao servidor se incompleto', () => {
    const complete = validateBrowserExtractionForServerAcceptance({
      evaluationMode: 'TRUE_FALSE',
      metadata: { expected_questions_from_cover: 2 },
      questions: [
        { n: 1, s: 'Item 1 válido completo.', p: [1], m: [] },
        { n: 2, s: 'Item 2 válido completo.', p: [1], m: [] },
      ],
    });
    expect(complete.accepted).toBe(true);

    const incomplete = validateBrowserExtractionForServerAcceptance({
      evaluationMode: 'TRUE_FALSE',
      metadata: { expected_questions_from_cover: 5 },
      questions: [{ n: 1, s: 'Apenas item 1 extraído.', p: [1], m: [] }],
    });
    expect(incomplete.accepted).toBe(false);
    expect(incomplete.reason).toContain('transferido ao servidor');
  });
});
