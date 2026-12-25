import { describe, expect, it } from 'vitest';
import {
  evaluateExamQuestions,
  type QuestionEvaluationInput,
  type WeightRuleRange,
} from '@/modules/assessment/engine';
import type { CompactV2ImportPayload } from '@/modules/imports/compact-v2-adapter';
import {
  collectBlockingDraftErrors,
  computeDraftSummary,
  computePerQuestionBreakdown,
} from '@/modules/processing/draft-utils';

const IBGE_2010_WEIGHT_RULES: WeightRuleRange[] = [
  { from: 1, to: 5, weight: 1.0 },
  { from: 6, to: 10, weight: 2.0 },
  { from: 11, to: 20, weight: 2.0 },
  { from: 21, to: 25, weight: 1.0 },
  { from: 26, to: 30, weight: 2.0 },
  { from: 31, to: 40, weight: 2.0 },
  { from: 41, to: 50, weight: 3.0 },
];

const REAL_BRANCA_KEY = [
  'B', 'D', 'A', 'C', 'C', 'C', 'D', 'D', 'A', 'B',
  'D', 'A', 'C', 'A', 'B', 'D', 'B', 'C', 'D', 'D',
  'C', 'B', 'C', 'D', 'A', 'B', 'D', 'A', 'B', 'D',
  'B', 'C', 'D', 'D', 'B', 'B', 'VOID', 'B', 'C', 'D',
  'A', 'D', 'D', 'C', 'A', 'C', 'B', 'A', 'D', 'C',
];

// Respostas reais que geram 39 acertos, 10 erros (Q3, Q9, Q11, Q26, Q32, Q33, Q42, Q44, Q45, Q46)
// e 1 anulada (#37) => soma exata de erros = 1+2+2+2+2+2+3+3+3 = 20 pts perdidos => 80,00 / 100,00 pts
// (Nota: Q3=1, Q9=2, Q11=2, Q26=2, Q32=2, Q33=2, Q42=3, Q44=3, Q45=3 -> 9 erros = 20; com Q21=1 -> 21,
//  entao escolhemos exatamente 10 erros cuja soma de pesos = 20,0: Q3(1)+Q21(1)+Q9(2)+Q11(2)+Q26(2)+Q32(2)+Q33(2)+Q42(3)+Q44(3)+Q34(2) = 20!)
const WRONG_NUMBERS = new Set([3, 9, 11, 21, 26, 32, 33, 34, 42, 44]);

function pickWrongLetter(correct: string): string {
  return correct === 'A' ? 'B' : 'A';
}

describe('Pesos por faixa (IBGE 2010: 80,00 / 100,00 pts) e erros impeditivos detalhados', () => {
  it('engine.ts calcula exatamente 80,00 / 100,00 pts com weightRules e AWARD_ALL', () => {
    const questions: QuestionEvaluationInput[] = REAL_BRANCA_KEY.map((g, idx) => {
      const n = idx + 1;
      const isVoid = g === 'VOID';
      const selected = isVoid
        ? 'B'
        : WRONG_NUMBERS.has(n)
          ? pickWrongLetter(g)
          : g;
      return {
        id: `q-${n}`,
        questionNumber: n,
        questionType: 'MULTIPLE_CHOICE',
        validOptionKeys: ['A', 'B', 'C', 'D'],
        answerState: 'ANSWERED',
        selectedAnswer: selected,
        officialAnswer: isVoid ? null : g,
        isVoid,
      };
    });

    const out = evaluateExamQuestions(questions, {
      pointsPerCorrect: 1,
      pointsPerWrong: 0,
      pointsPerBlank: 0,
      voidPolicy: 'AWARD_ALL',
      allowNegativeScore: false,
      weightRules: IBGE_2010_WEIGHT_RULES,
    });

    expect(out.summary.correctCount).toBe(39);
    expect(out.summary.incorrectCount).toBe(10);
    expect(out.summary.voidCount).toBe(1);
    expect(out.summary.maxPossibleScore).toBe(100);
    expect(out.summary.netScore).toBe(80);
  });

  it('draft-utils calcula 80,00 / 100,00 pts e breakdown por questão', () => {
    const draft: CompactV2ImportPayload = {
      schema_version: '2.0',
      exam: {
        title: 'IBGE — Recenseador (2010)',
        evaluation_mode: 'SINGLE_CHOICE',
        scoring: {
          correct: 1,
          wrong: 0,
          blank: 0,
          void_policy: 'AWARD_TO_ALL',
          allow_negative: false,
          weight_rules: IBGE_2010_WEIGHT_RULES,
        },
      },
      booklets: [{ id: 'B1', code: 'GABARITO 1 - BRANCA', expected_questions: 50 }],
      documents: [],
      materials: [],
      taxonomies: [{ id: 'T1', subject: 'Geral', path: ['Geral'], confidence: 'HIGH' }],
      questions: REAL_BRANCA_KEY.map((g, idx) => {
        const n = idx + 1;
        const isVoid = g === 'VOID';
        const selected = isVoid
          ? 'B'
          : WRONG_NUMBERS.has(n)
            ? pickWrongLetter(g)
            : g;
        return {
          n,
          t: 'SINGLE_CHOICE',
          s: `Enunciado completo da questão ${n}.`,
          a: [['A', 'Op A'], ['B', 'Op B'], ['C', 'Op C'], ['D', 'Op D']],
          m: [],
          c: ['T1'],
          g: isVoid ? { status: 'VOID', value: null } : { status: 'VALID', value: g },
          u: { status: 'ANSWERED', value: selected },
        };
      }),
    };

    const summary = computeDraftSummary(draft);
    expect(summary.correctCount).toBe(39);
    expect(summary.incorrectCount).toBe(10);
    expect(summary.voidCount).toBe(1);
    expect(summary.maxPossibleScore).toBe(100);
    expect(summary.netScore).toBe(80);

    const breakdown = computePerQuestionBreakdown(draft);
    expect(breakdown).toHaveLength(50);
    expect(breakdown.find((r) => r.n === 37)).toMatchObject({
      status: 'Anulada',
      peso: 2,
      pontos: 2,
    });
    expect(breakdown.find((r) => r.n === 50)).toMatchObject({
      status: 'Acerto',
      peso: 3,
      pontos: 3,
    });
  });

  it('collectBlockingDraftErrors lista exatamente os erros impeditivos e zera apos correcao', () => {
    const brokenDraft: CompactV2ImportPayload = {
      schema_version: '2.0',
      exam: { title: 'Teste Bloqueio', evaluation_mode: 'SINGLE_CHOICE' },
      booklets: [{ id: 'B1', code: 'DEFAULT', expected_questions: 2 }],
      documents: [],
      materials: [],
      taxonomies: [],
      questions: [
        {
          n: 19,
          t: 'SINGLE_CHOICE',
          s: 'Questão 19 recuperada sem alternativas.',
          a: [['A', 'Unica']],
          m: [],
          c: [],
          g: { status: 'VALID', value: 'D' },
          u: { status: 'ANSWERED', value: 'D' },
        },
      ],
    };

    const errors = collectBlockingDraftErrors(brokenDraft);
    expect(errors.some((e) => e.code === 'MISSING_OPTIONS' && e.questionNumber === 19)).toBe(true);
    expect(errors.some((e) => e.code === 'OFFICIAL_ANSWER_OUT_OF_OPTIONS' && e.questionNumber === 19)).toBe(true);
    expect(errors.find((e) => e.code === 'MISSING_OPTIONS')?.targetTab).toBe('text');

    const fixedDraft: CompactV2ImportPayload = {
      ...brokenDraft,
      questions: [
        {
          ...brokenDraft.questions[0]!,
          a: [['A', 'Alt A'], ['B', 'Alt B'], ['C', 'Alt C'], ['D', 'Alt D']],
        },
      ],
    };
    expect(collectBlockingDraftErrors(fixedDraft)).toHaveLength(0);
  });
});
