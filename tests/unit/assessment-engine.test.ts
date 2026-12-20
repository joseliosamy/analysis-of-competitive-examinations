import { describe, expect, it } from 'vitest';
import {
  ASSESSMENT_ENGINE_VERSION,
  evaluateExamQuestions,
  evaluateSingleQuestion,
  normalizeQuestionAnswer,
  type QuestionEvaluationInput,
  type ScoringRuleConfig,
  validateScoringConfiguration,
} from '@/modules/assessment/engine';
import { buildTaxonomyPerformanceRollup } from '@/modules/assessment/rollup';
import { buildTaxonomyTreeFromFlat } from '@/modules/taxonomy/normalize';

const TRADITIONAL_RULE: ScoringRuleConfig = {
  pointsPerCorrect: 1,
  pointsPerWrong: 0,
  pointsPerBlank: 0,
  voidPolicy: 'EXCLUDE_FROM_TOTAL',
  allowNegativeScore: true,
};

function makeQuestions(
  specs: Array<{
    state: 'CORRECT' | 'WRONG' | 'BLANK' | 'VOID' | 'PENDING_MISSING_USER' | 'PENDING_MISSING_KEY';
    voidCustomPoints?: number;
    weight?: number;
    subjectId?: string;
  }>,
): QuestionEvaluationInput[] {
  return specs.map((spec, idx) => {
    const num = idx + 1;
    const base = {
      id: `00000000-0000-4000-8000-${String(num).padStart(12, '0')}`,
      questionNumber: num,
      questionType: 'MULTIPLE_CHOICE' as const,
      validOptionKeys: ['A', 'B', 'C', 'D', 'E'],
      voidCustomPoints: spec.voidCustomPoints ?? null,
      weight: spec.weight ?? 1,
      subjectId: spec.subjectId ?? null,
    };

    switch (spec.state) {
      case 'CORRECT':
        return {
          ...base,
          answerState: 'ANSWERED',
          selectedAnswer: 'A',
          officialAnswer: 'A',
          isVoid: false,
        };
      case 'WRONG':
        return {
          ...base,
          answerState: 'ANSWERED',
          selectedAnswer: 'B',
          officialAnswer: 'A',
          isVoid: false,
        };
      case 'BLANK':
        return {
          ...base,
          answerState: 'BLANK',
          selectedAnswer: null,
          officialAnswer: 'A',
          isVoid: false,
        };
      case 'VOID':
        return {
          ...base,
          answerState: 'ANSWERED',
          selectedAnswer: 'B',
          officialAnswer: null,
          isVoid: true,
        };
      case 'PENDING_MISSING_USER':
        return {
          ...base,
          answerState: 'MISSING',
          selectedAnswer: null,
          officialAnswer: 'A',
          isVoid: false,
        };
      case 'PENDING_MISSING_KEY':
        return {
          ...base,
          answerState: 'ANSWERED',
          selectedAnswer: 'A',
          officialAnswer: null,
          isVoid: false,
        };
    }
  });
}

describe('Motor de Avaliacao Deterministico — Oraculo Matematico (TC-MATH-01 a TC-MATH-08)', () => {
  it('TC-MATH-01: Todas corretas (10C, +1/0/0, EXCLUDE_FROM_TOTAL)', () => {
    const questions = makeQuestions(Array.from({ length: 10 }, () => ({ state: 'CORRECT' })));
    const { engineVersion, summary } = evaluateExamQuestions(questions, TRADITIONAL_RULE);

    expect(engineVersion).toBe(ASSESSMENT_ENGINE_VERSION);
    expect(summary).toMatchObject({
      totalQuestions: 10,
      validQuestions: 10,
      answeredQuestions: 10,
      correctCount: 10,
      incorrectCount: 0,
      blankCount: 0,
      voidCount: 0,
      pendingCount: 0,
      grossScore: 10,
      netScore: 10,
      maxPossibleScore: 10,
      overallAccuracyPct: 100,
      answeredPrecisionPct: 100,
      responseRatePct: 100,
    });
  });

  it('TC-MATH-02: Todas incorretas (10W, +1/0/0, EXCLUDE_FROM_TOTAL)', () => {
    const questions = makeQuestions(Array.from({ length: 10 }, () => ({ state: 'WRONG' })));
    const { summary } = evaluateExamQuestions(questions, TRADITIONAL_RULE);

    expect(summary).toMatchObject({
      totalQuestions: 10,
      validQuestions: 10,
      correctCount: 0,
      incorrectCount: 10,
      blankCount: 0,
      voidCount: 0,
      grossScore: 0,
      netScore: 0,
      overallAccuracyPct: 0,
      answeredPrecisionPct: 0,
      responseRatePct: 100,
    });
  });

  it('TC-MATH-03: Todas em branco (10B -> Precisao = null / N/A)', () => {
    const questions = makeQuestions(Array.from({ length: 10 }, () => ({ state: 'BLANK' })));
    const { summary } = evaluateExamQuestions(questions, TRADITIONAL_RULE);

    expect(summary).toMatchObject({
      totalQuestions: 10,
      validQuestions: 10,
      correctCount: 0,
      incorrectCount: 0,
      blankCount: 10,
      grossScore: 0,
      netScore: 0,
      overallAccuracyPct: 0,
      answeredPrecisionPct: null,
      responseRatePct: 0,
    });
  });

  it('TC-MATH-04 (4A, 4B e 4C): Comparacao das 3 politicas de questoes anuladas', () => {
    const questions = makeQuestions([
      ...Array.from({ length: 7 }, () => ({ state: 'CORRECT' as const })),
      { state: 'WRONG' },
      { state: 'BLANK' },
      { state: 'BLANK' },
      { state: 'VOID', voidCustomPoints: 0.5 },
    ]);

    // 4A: EXCLUDE_FROM_TOTAL
    const res4A = evaluateExamQuestions(questions, {
      ...TRADITIONAL_RULE,
      voidPolicy: 'EXCLUDE_FROM_TOTAL',
    });
    expect(res4A.summary).toMatchObject({
      totalQuestions: 11,
      validQuestions: 10,
      voidCount: 1,
      grossScore: 7,
      netScore: 7,
      maxPossibleScore: 10,
      overallAccuracyPct: 70,
      answeredPrecisionPct: 87.5,
      responseRatePct: 80,
    });

    // 4B: AWARD_ALL
    const res4B = evaluateExamQuestions(questions, {
      ...TRADITIONAL_RULE,
      voidPolicy: 'AWARD_ALL',
    });
    expect(res4B.summary).toMatchObject({
      totalQuestions: 11,
      validQuestions: 10,
      voidCount: 1,
      grossScore: 8,
      netScore: 8,
      maxPossibleScore: 11,
      overallAccuracyPct: 70,
      answeredPrecisionPct: 87.5,
      responseRatePct: 80,
    });

    // 4C: CUSTOM_POINTS (0.5)
    const res4C = evaluateExamQuestions(questions, {
      ...TRADITIONAL_RULE,
      voidPolicy: 'CUSTOM_POINTS',
    });
    expect(res4C.summary).toMatchObject({
      totalQuestions: 11,
      validQuestions: 10,
      voidCount: 1,
      grossScore: 7.5,
      netScore: 7.5,
      maxPossibleScore: 10.5,
      overallAccuracyPct: 70,
      answeredPrecisionPct: 87.5,
      responseRatePct: 80,
    });
  });

  it('TC-MATH-05: Penalizacao por erro modelo Cebraspe (+1 / -1 / 0) e variante negativa com/sem piso zero', () => {
    const cebraspeRule: ScoringRuleConfig = {
      pointsPerCorrect: 1,
      pointsPerWrong: -1,
      pointsPerBlank: 0,
      voidPolicy: 'EXCLUDE_FROM_TOTAL',
      allowNegativeScore: true,
    };

    const qPositive = makeQuestions([
      ...Array.from({ length: 6 }, () => ({ state: 'CORRECT' as const })),
      ...Array.from({ length: 3 }, () => ({ state: 'WRONG' as const })),
      { state: 'BLANK' },
    ]);
    const resPos = evaluateExamQuestions(qPositive, cebraspeRule);
    expect(resPos.summary).toMatchObject({
      totalQuestions: 10,
      validQuestions: 10,
      grossScore: 6,
      netScore: 3,
      overallAccuracyPct: 60,
      answeredPrecisionPct: 66.67,
      responseRatePct: 90,
    });

    // Variante negativa: 2C, 5W, 3B -> net = -3.00 ou 0.00
    const qNegative = makeQuestions([
      { state: 'CORRECT' },
      { state: 'CORRECT' },
      ...Array.from({ length: 5 }, () => ({ state: 'WRONG' as const })),
      ...Array.from({ length: 3 }, () => ({ state: 'BLANK' as const })),
    ]);
    const resNegAllowed = evaluateExamQuestions(qNegative, cebraspeRule);
    expect(resNegAllowed.summary.grossScore).toBe(2);
    expect(resNegAllowed.summary.netScore).toBe(-3);

    const resNegFloored = evaluateExamQuestions(qNegative, {
      ...cebraspeRule,
      allowNegativeScore: false,
    });
    expect(resNegFloored.summary.rawNetScore).toBe(-3);
    expect(resNegFloored.summary.netScore).toBe(0);
  });

  it('TC-MATH-06: Mistura completa de todas as situacoes (7C, 3W, 2B, 2V, 1P com AWARD_ALL)', () => {
    const questions = makeQuestions([
      ...Array.from({ length: 7 }, () => ({ state: 'CORRECT' as const })),
      ...Array.from({ length: 3 }, () => ({ state: 'WRONG' as const })),
      { state: 'BLANK' },
      { state: 'BLANK' },
      { state: 'VOID' },
      { state: 'VOID' },
      { state: 'PENDING_MISSING_KEY' },
    ]);

    const { summary } = evaluateExamQuestions(questions, {
      pointsPerCorrect: 1,
      pointsPerWrong: -1,
      pointsPerBlank: 0,
      voidPolicy: 'AWARD_ALL',
      allowNegativeScore: true,
    });

    expect(summary).toMatchObject({
      totalQuestions: 15,
      validQuestions: 12,
      answeredQuestions: 10,
      correctCount: 7,
      incorrectCount: 3,
      blankCount: 2,
      voidCount: 2,
      pendingCount: 1,
      grossScore: 9,
      netScore: 6,
      overallAccuracyPct: 58.33,
      answeredPrecisionPct: 70,
      responseRatePct: 83.33,
    });
  });

  it('TC-MATH-07 e TC-MATH-08: Denominadores zero retornam null (nunca NaN, Infinity ou 0% indevido)', () => {
    // TC-MATH-07: 10 brancos e 2 anuladas -> N_v = 10, N_r = 0 -> Precisao = null
    const q7 = makeQuestions([
      ...Array.from({ length: 10 }, () => ({ state: 'BLANK' as const })),
      { state: 'VOID' },
      { state: 'VOID' },
    ]);
    const res7 = evaluateExamQuestions(q7, TRADITIONAL_RULE);
    expect(res7.summary.validQuestions).toBe(10);
    expect(res7.summary.overallAccuracyPct).toBe(0);
    expect(res7.summary.answeredPrecisionPct).toBeNull();
    expect(res7.summary.responseRatePct).toBe(0);

    // TC-MATH-08: 3 anuladas e 2 pendentes -> N_v = 0 -> todos os percentuais = null
    const q8 = makeQuestions([
      { state: 'VOID' },
      { state: 'VOID' },
      { state: 'VOID' },
      { state: 'PENDING_MISSING_USER' },
      { state: 'PENDING_MISSING_KEY' },
    ]);
    const res8 = evaluateExamQuestions(q8, TRADITIONAL_RULE);
    expect(res8.summary.validQuestions).toBe(0);
    expect(res8.summary.grossScore).toBe(0);
    expect(res8.summary.netScore).toBe(0);
    expect(res8.summary.overallAccuracyPct).toBeNull();
    expect(res8.summary.answeredPrecisionPct).toBeNull();
    expect(res8.summary.responseRatePct).toBeNull();
  });

  it('garante precisao decimal exata (sem deriva IEEE-754), pesos combinados, normalizacao Certo/Errado e rejeicao de regras invalidas', () => {
    expect(normalizeQuestionAnswer(' c ', 'TRUE_FALSE')).toBe('TRUE');
    expect(normalizeQuestionAnswer('Errado', 'TRUE_FALSE')).toBe('FALSE');

    // 3 questoes de 0.1 + 1 erro de -0.25 com peso 2.0 e peso de materia 1.5 -> w_eff = 3.0
    const customRule: ScoringRuleConfig = {
      pointsPerCorrect: '0.1000',
      pointsPerWrong: '-0.2500',
      pointsPerBlank: '0.0000',
      voidPolicy: 'EXCLUDE_FROM_TOTAL',
      allowNegativeScore: true,
    };

    const q1 = evaluateSingleQuestion(
      {
        id: 'q1',
        questionNumber: 1,
        questionType: 'TRUE_FALSE',
        answerState: 'ANSWERED',
        selectedAnswer: 'Certo',
        officialAnswer: 'TRUE',
        isVoid: false,
        weight: '2.0000',
      },
      customRule,
      '1.5000',
    );
    // 0.1 * 2.0 * 1.5 = 0.3000 exato!
    expect(q1.outcome).toBe('CORRECT');
    expect(q1.awardedPointsExact).toBe('0.3000');

    expect(() =>
      validateScoringConfiguration({
        ...TRADITIONAL_RULE,
        pointsPerCorrect: -1,
      }),
    ).toThrow(/não pode ser negativa/);
  });

  it('consolida resultados por materia, assunto e subassunto com 5 niveis sem dupla contagem e isola nao classificadas', () => {
    const subjId = '11111111-1111-4111-8111-111111111111';
    const n1 = 'aaaa1111-1111-4111-8111-111111111111';
    const n2 = 'aaaa2222-2222-4222-8222-222222222222';
    const n3 = 'aaaa3333-3333-4333-8333-333333333333';
    const n4 = 'aaaa4444-4444-4444-8444-444444444444';

    const tree = buildTaxonomyTreeFromFlat({
      subjects: [
        {
          id: subjId,
          name: 'Direito Previdenciário',
          description: null,
          colorToken: null,
          sortOrder: 0,
          archivedAt: null,
        },
      ],
      topics: [
        {
          id: n1,
          subjectId: subjId,
          parentId: null,
          name: 'Benefícios',
          description: null,
          sortOrder: 0,
          archivedAt: null,
        },
        {
          id: n2,
          subjectId: subjId,
          parentId: n1,
          name: 'Benefícios em espécie',
          description: null,
          sortOrder: 0,
          archivedAt: null,
        },
        {
          id: n3,
          subjectId: subjId,
          parentId: n2,
          name: 'Salário-família',
          description: null,
          sortOrder: 0,
          archivedAt: null,
        },
        {
          id: n4,
          subjectId: subjId,
          parentId: n3,
          name: 'Requisitos',
          description: null,
          sortOrder: 0,
          archivedAt: null,
        },
      ],
      directSubjectQuestionCounts: new Map(),
      directTopicQuestionCounts: new Map(),
    });

    const questions = makeQuestions([
      { state: 'CORRECT' }, // Q1 -> nivel 4 (Requisitos)
      { state: 'WRONG' }, // Q2 -> nivel 2 (Beneficios em especie)
      { state: 'BLANK' }, // Q3 -> raiz da materia (sem topico)
      { state: 'CORRECT' }, // Q4 -> SEM CLASSIFICACAO
    ]);

    const evaluated = evaluateExamQuestions(questions, TRADITIONAL_RULE);
    const rollup = buildTaxonomyPerformanceRollup({
      evaluatedQuestions: evaluated.evaluatedWithInternals,
      classifications: [
        { questionId: questions[0]!.id, subjectId: subjId, topicNodeId: n4 },
        { questionId: questions[1]!.id, subjectId: subjId, topicNodeId: n2 },
        { questionId: questions[2]!.id, subjectId: subjId, topicNodeId: null },
      ],
      taxonomyTree: tree,
      allowNegativeScore: true,
    });

    expect(rollup.subjects).toHaveLength(1);
    const subjPerf = rollup.subjects[0]!;
    // Materia consolida Q1 + Q2 + Q3 = 3 questoes (1C, 1W, 1B), sem contar Q1/Q2 mais de uma vez!
    expect(subjPerf.summary.totalQuestions).toBe(3);
    expect(subjPerf.summary.correctCount).toBe(1);
    expect(subjPerf.summary.incorrectCount).toBe(1);
    expect(subjPerf.summary.blankCount).toBe(1);

    // Beneficios (N1) consolida Q1 + Q2 = 2 questoes (50% aproveitamento)
    const n1Perf = subjPerf.topics[0]!;
    expect(n1Perf.summary.totalQuestions).toBe(2);
    expect(n1Perf.summary.overallAccuracyPct).toBe(50);

    // Requisitos (N4) tem apenas Q1 = 1 questao (100%)
    const n4Perf = n1Perf.children[0]!.children[0]!.children[0]!;
    expect(n4Perf.name).toBe('Requisitos');
    expect(n4Perf.depth).toBe(4);
    expect(n4Perf.summary.totalQuestions).toBe(1);
    expect(n4Perf.summary.overallAccuracyPct).toBe(100);

    // Q4 ficou isolada em unclassified (BR-016)
    expect(rollup.unclassified.questionNumbers).toEqual([4]);
    expect(rollup.unclassified.summary.totalQuestions).toBe(1);
    expect(rollup.unclassified.summary.correctCount).toBe(1);
  });
});
