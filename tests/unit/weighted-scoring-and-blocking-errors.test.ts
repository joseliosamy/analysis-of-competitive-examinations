import { describe, expect, it } from 'vitest';
import {
  evaluateExamQuestions,
  type QuestionEvaluationInput,
  type WeightRuleRange,
} from '@/modules/assessment/engine';
import {
  adaptCompactV2ToExamImportPayload,
  type CompactV2ImportPayload,
} from '@/modules/imports/compact-v2-adapter';
import { parseAnswersText } from '@/modules/processing/answer-text-parser';
import {
  collectBlockingDraftErrors,
  computeDraftSummary,
  computePerQuestionBreakdown,
  sortOptionKeys,
  sortQuestionOptions,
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

  it('cenario real do usuario IBGE 2010 (1B 2D 3C...50C) com 10 faixas reais gera 80,00/100 pts e 39,00/49 pts uniforme', () => {
    const realCoverRules: WeightRuleRange[] = [
      { from: 1, to: 5, weight: 1.0 },
      { from: 6, to: 10, weight: 2.0 },
      { from: 11, to: 15, weight: 1.5 },
      { from: 16, to: 20, weight: 2.5 },
      { from: 21, to: 25, weight: 1.0 },
      { from: 26, to: 30, weight: 2.0 },
      { from: 31, to: 35, weight: 1.0 },
      { from: 36, to: 40, weight: 2.0 },
      { from: 41, to: 45, weight: 3.0 },
      { from: 46, to: 50, weight: 4.0 },
    ];
    const userRaw =
      '1B 2D 3C 4C 5C 6A 7D 8D 9C 10D 11D 12A 13C 14A 15B 16D 17B 18C 19D 20D ' +
      '21C 22B 23C 24D 25A 26C 27D 28A 29B 30D 31B 32B 33B 34D 35B 36B 37B 38B 39C 40D ' +
      '41A 42C 43D 44B 45B 46C 47B 48A 49D 50C';
    const parsedUser = parseAnswersText(userRaw, 50, { questionType: 'SINGLE_CHOICE' });
    expect(parsedUser.items).toHaveLength(50);

    const questions: QuestionEvaluationInput[] = REAL_BRANCA_KEY.map((g, idx) => {
      const n = idx + 1;
      const isVoid = g === 'VOID';
      const uItem = parsedUser.items.find((x) => x.n === n)!;
      return {
        id: `real-q-${n}`,
        questionNumber: n,
        questionType: 'MULTIPLE_CHOICE',
        validOptionKeys: ['A', 'B', 'C', 'D'],
        answerState: 'ANSWERED',
        selectedAnswer: uItem.value,
        officialAnswer: isVoid ? null : g,
        isVoid,
      };
    });

    const weighted = evaluateExamQuestions(questions, {
      pointsPerCorrect: 1,
      pointsPerWrong: 0,
      pointsPerBlank: 0,
      voidPolicy: 'AWARD_ALL',
      allowNegativeScore: false,
      weightRules: realCoverRules,
    });
    expect(weighted.summary.correctCount).toBe(39);
    expect(weighted.summary.incorrectCount).toBe(10);
    expect(weighted.summary.voidCount).toBe(1);
    expect(weighted.summary.maxPossibleScore).toBe(100);
    expect(weighted.summary.netScore).toBe(80);

    const uniform = evaluateExamQuestions(questions, {
      pointsPerCorrect: 1,
      pointsPerWrong: 0,
      pointsPerBlank: 0,
      voidPolicy: 'EXCLUDE_FROM_TOTAL',
      allowNegativeScore: false,
    });
    expect(uniform.summary.netScore).toBe(39);
    expect(uniform.summary.maxPossibleScore).toBe(49);
  });

  it('adaptCompactV2ToExamImportPayload sanitiza texto >10.000 chars sem erro oculto no commit v1.0', () => {
    const hugeMaterial = 'A'.repeat(12_500);
    const v2: CompactV2ImportPayload = {
      schema_version: '2.0',
      exam: { title: 'IBGE 2010', evaluation_mode: 'SINGLE_CHOICE' },
      booklets: [{ id: 'B1', code: 'GABARITO 1 - BRANCA', expected_questions: 1 }],
      documents: [],
      materials: [{ id: 'M001', type: 'TEXT', content: hugeMaterial }],
      taxonomies: [{ id: 'T1', subject: 'Português', path: ['Leitura'], confidence: 'HIGH' }],
      questions: [
        {
          n: 1,
          t: 'SINGLE_CHOICE',
          s: 'Enunciado válido da questão 1.',
          a: [['A', 'Op A'], ['B', 'Op B'], ['C', 'Op C'], ['D', 'Op D']],
          m: ['M001'],
          c: ['T1'],
          g: { status: 'VALID', value: 'B' },
          u: { status: 'ANSWERED', value: 'B' },
        },
      ],
    };

    const adapted = adaptCompactV2ToExamImportPayload(v2);
    expect(adapted.issues.filter((i) => i.severity === 'ERROR')).toHaveLength(0);
    expect(adapted.payload).not.toBeNull();
    expect((adapted.payload!.questions[0]!.complementary_content ?? '').length).toBeLessThanOrEqual(
      10_000,
    );
  });

  it('detecta alternativa D ausente em [A,B,C,E], direciona para aba text e ordena opcoes A..E', () => {
    const gapDraft: CompactV2ImportPayload = {
      schema_version: '2.0',
      exam: { title: 'IBGE 2021', evaluation_mode: 'SINGLE_CHOICE' },
      booklets: [{ id: 'B1', code: 'Tipo Branca', expected_questions: 1 }],
      documents: [],
      materials: [],
      taxonomies: [],
      questions: [
        {
          n: 16,
          t: 'SINGLE_CHOICE',
          s: 'Enunciado da questão 16.',
          a: [['A', 'Op A'], ['B', 'Op B'], ['C', 'Op C'], ['E', 'Op E']],
          m: [],
          c: [],
          g: { status: 'VALID', value: 'A' },
          u: { status: 'ANSWERED', value: 'D' },
        },
      ],
    };

    const errs = collectBlockingDraftErrors(gapDraft);
    const err16 = errs.find(
      (e) => e.questionNumber === 16 && e.code === 'USER_ANSWER_OUT_OF_OPTIONS',
    );
    expect(err16).toBeDefined();
    expect(err16?.targetTab).toBe('text');
    expect(err16?.message).toContain('ausente na extração');
    expect(err16?.message).toContain('A, B, C, E');

    expect(sortOptionKeys(['E', 'C', 'A', 'B'])).toEqual(['A', 'B', 'C', 'E']);
    expect(
      sortQuestionOptions([
        ['A', 'a'],
        ['E', 'e'],
        ['C', 'c'],
        ['D', 'd'],
        ['B', 'b'],
      ]).map(([k]) => k),
    ).toEqual(['A', 'B', 'C', 'D', 'E']);
  });
});
