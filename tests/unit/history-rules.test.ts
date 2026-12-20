import { describe, expect, it } from 'vitest';
import type { AssessmentSummary } from '@/modules/assessment/engine';
import type { TaxonomyPerformanceRollup } from '@/modules/assessment/rollup';
import {
  analyzeRecurringDifficulties,
  buildEvolutionSeries,
  computeAccuracyVariations,
  type EvaluatedExamContext,
  resolveHistoryPeriodWindow,
  resolveHistoryVisualState,
} from '@/modules/history/analytics-rules';
import {
  compareExamsQuerySchema,
  historyFilterSchema,
  parseCompareExamIdsFromSearchParams,
} from '@/modules/history/schemas';

function makeSummary(overrides: Partial<AssessmentSummary> = {}): AssessmentSummary {
  const totalQuestions = overrides.totalQuestions ?? 10;
  const correctCount = overrides.correctCount ?? 6;
  const incorrectCount = overrides.incorrectCount ?? 3;
  const blankCount = overrides.blankCount ?? 1;
  const voidCount = overrides.voidCount ?? 0;
  const pendingCount = overrides.pendingCount ?? 0;
  const validQuestions = overrides.validQuestions ?? correctCount + incorrectCount + blankCount;
  const answeredQuestions = overrides.answeredQuestions ?? correctCount + incorrectCount;
  const overallAccuracyPct =
    overrides.overallAccuracyPct !== undefined
      ? overrides.overallAccuracyPct
      : validQuestions > 0
        ? Math.round((correctCount / validQuestions) * 10000) / 100
        : null;
  const answeredPrecisionPct =
    overrides.answeredPrecisionPct !== undefined
      ? overrides.answeredPrecisionPct
      : answeredQuestions > 0
        ? Math.round((correctCount / answeredQuestions) * 10000) / 100
        : null;
  const responseRatePct =
    overrides.responseRatePct !== undefined
      ? overrides.responseRatePct
      : validQuestions > 0
        ? Math.round((answeredQuestions / validQuestions) * 10000) / 100
        : null;

  return {
    totalQuestions,
    validQuestions,
    answeredQuestions,
    correctCount,
    incorrectCount,
    blankCount,
    voidCount,
    pendingCount,
    grossScore: overrides.grossScore ?? correctCount,
    rawNetScore: overrides.rawNetScore ?? overrides.netScore ?? correctCount,
    netScore: overrides.netScore ?? correctCount,
    maxPossibleScore: overrides.maxPossibleScore ?? validQuestions,
    grossScoreExact: String(overrides.grossScore ?? correctCount),
    netScoreExact: String(overrides.netScore ?? correctCount),
    maxPossibleScoreExact: String(overrides.maxPossibleScore ?? validQuestions),
    overallAccuracyPct,
    answeredPrecisionPct,
    responseRatePct,
  };
}

function makeEmptyRollup(): TaxonomyPerformanceRollup {
  return {
    subjects: [],
    unclassified: {
      questionIds: [],
      questionNumbers: [],
      summary: makeSummary({
        totalQuestions: 0,
        validQuestions: 0,
        answeredQuestions: 0,
        correctCount: 0,
        incorrectCount: 0,
        blankCount: 0,
        overallAccuracyPct: null,
        answeredPrecisionPct: null,
        responseRatePct: null,
      }),
    },
  };
}

function makeExamContext(
  id: string,
  takenAt: string,
  summary: AssessmentSummary,
  overrides: Partial<EvaluatedExamContext> = {},
): EvaluatedExamContext {
  return {
    examId: id,
    examName: `Simulado ${id}`,
    contestName: 'INSS',
    board: 'Cebraspe',
    institution: 'INSS',
    examYear: 2025,
    takenAt,
    createdAtIso: `${takenAt}T10:00:00.000Z`,
    completedAt: `${takenAt}T12:00:00.000Z`,
    originType: 'OWN_SIMULATED',
    evaluationMode: 'MULTIPLE_CHOICE',
    examStatus: 'ANALYZED',
    visualState: resolveHistoryVisualState('ANALYZED', summary),
    archivedAt: null,
    scoringSignature: '1.0000|0.0000|0.0000|EXCLUDE_FROM_TOTAL|true',
    weightsSignature: 'sw[]|qw[]',
    ruleLabel: '+1,00 / 0,00 / 0,00 · Anuladas excluídas',
    scoring: {
      pointsPerCorrect: 1,
      pointsPerWrong: 0,
      pointsPerBlank: 0,
      voidPolicy: 'EXCLUDE_FROM_TOTAL',
      allowNegativeScore: true,
    },
    summary,
    taxonomyRollup: makeEmptyRollup(),
    ...overrides,
  };
}

describe('Marco 9 — Regras Puras de Historico, Variacao (p.p. vs %), Tendencia e Dificuldades Recorrentes', () => {
  it('distingue rigorosamente pontos percentuais (p.p.) de variacao percentual relativa (%)', () => {
    // Exemplo oficial do Prompt §8.3: de 60% para 70% = +10.00 p.p. e +16.67% relativo
    const up = computeAccuracyVariations(60, 70);
    expect(up.deltaPp).toBe(10);
    expect(up.relativeChangePct).toBe(16.67);

    const down = computeAccuracyVariations(80, 60);
    expect(down.deltaPp).toBe(-20);
    expect(down.relativeChangePct).toBe(-25);

    // Base 0% possui delta em p.p. valido, mas variacao relativa indefinida (null)
    const fromZero = computeAccuracyVariations(0, 45);
    expect(fromZero.deltaPp).toBe(45);
    expect(fromZero.relativeChangePct).toBeNull();

    // Sem dados em uma das pontas -> ambos null
    expect(computeAccuracyVariations(null, 75)).toEqual({
      deltaPp: null,
      relativeChangePct: null,
    });
  });

  it('classifica corretamente os estados visuais sem confundir rascunho/incompleta com concluida', () => {
    expect(resolveHistoryVisualState('ANALYZED', makeSummary())).toBe('COMPLETED');
    expect(resolveHistoryVisualState('DRAFT', makeSummary())).toBe('IN_PROGRESS');
    expect(resolveHistoryVisualState('INCOMPLETE', makeSummary())).toBe('INCOMPLETE');
    expect(resolveHistoryVisualState('ANALYZED', makeSummary({ pendingCount: 1 }))).toBe(
      'INCOMPLETE',
    );
    expect(
      resolveHistoryVisualState(
        'ANALYZED',
        makeSummary({
          totalQuestions: 3,
          validQuestions: 0,
          correctCount: 0,
          incorrectCount: 0,
          blankCount: 0,
          voidCount: 3,
        }),
      ),
    ).toBe('RESULT_UNAVAILABLE');
  });

  it('calcula janelas de periodo reais no fuso America/Sao_Paulo', () => {
    const refDate = new Date('2026-10-15T15:00:00.000Z');
    expect(resolveHistoryPeriodWindow('ALL', undefined, undefined, refDate)).toEqual({
      dateFrom: null,
      dateTo: null,
    });
    expect(resolveHistoryPeriodWindow('LAST_7_DAYS', undefined, undefined, refDate)).toEqual({
      dateFrom: '2026-10-08',
      dateTo: '2026-10-15',
    });
    expect(resolveHistoryPeriodWindow('LAST_30_DAYS', undefined, undefined, refDate)).toEqual({
      dateFrom: '2026-09-15',
      dateTo: '2026-10-15',
    });
    expect(resolveHistoryPeriodWindow('CUSTOM', '2026-01-01', '2026-06-30', refDate)).toEqual({
      dateFrom: '2026-01-01',
      dateTo: '2026-06-30',
    });
  });

  it('constrói serie cronologica de evolucao e evita tendencia com menos de 3 avaliacoes validas', () => {
    const e1 = makeExamContext(
      '1',
      '2026-01-10',
      makeSummary({ correctCount: 5, incorrectCount: 5, blankCount: 0 }), // 50%
    );
    const e2 = makeExamContext(
      '2',
      '2026-02-10',
      makeSummary({ correctCount: 6, incorrectCount: 4, blankCount: 0 }), // 60%
      { scoringSignature: '1.0000|-1.0000|0.0000|EXCLUDE_FROM_TOTAL|true' },
    );

    const twoOnly = buildEvolutionSeries([e2, e1]);
    expect(twoOnly.points.map((p) => p.examId)).toEqual(['1', '2']);
    expect(twoOnly.trendCategory).toBe('INSUFFICIENT_DATA');
    expect(twoOnly.firstToLastDeltaPp).toBe(10);
    expect(twoOnly.isRawScoreComparableAcrossSeries).toBe(false);

    const e3 = makeExamContext(
      '3',
      '2026-03-10',
      makeSummary({ correctCount: 8, incorrectCount: 2, blankCount: 0 }), // 80%
    );
    const e4 = makeExamContext(
      '4',
      '2026-04-10',
      makeSummary({ correctCount: 8, incorrectCount: 2, blankCount: 0 }), // 80%
    );

    const fourSeries = buildEvolutionSeries([e3, e1, e4, e2]);
    expect(fourSeries.trendCategory).toBe('IMPROVING');
    expect(fourSeries.points[1]?.deltaAccuracyPpFromPrevious).toBe(10);
    expect(fourSeries.points[2]?.deltaAccuracyPpFromPrevious).toBe(20);
  });

  it('nao diagnostica dificuldade recorrente a partir de 1 questao isolada ou 1 unica avaliacao', () => {
    const subjectId = '11111111-1111-4111-8111-111111111111';
    const topicIsolatedId = '22222222-2222-4222-8222-222222222222';
    const topicRecurringId = '33333333-3333-4333-8333-333333333333';

    const makeExamWithTopics = (
      id: string,
      date: string,
      recurringCorrect: number,
      recurringWrong: number,
      includeIsolatedWrong: boolean,
    ) => {
      const recSummary = makeSummary({
        totalQuestions: recurringCorrect + recurringWrong,
        correctCount: recurringCorrect,
        incorrectCount: recurringWrong,
        blankCount: 0,
      });
      const isoSummary = makeSummary({
        totalQuestions: 1,
        correctCount: 0,
        incorrectCount: 1,
        blankCount: 0,
      });

      const topics = [
        {
          id: topicRecurringId,
          subjectId,
          parentId: null,
          name: 'Custeio Previdenciário',
          depth: 1,
          fullPath: 'Direito Previdenciário > Custeio Previdenciário',
          directQuestionCount: recSummary.totalQuestions,
          summary: recSummary,
          children: [],
        },
        ...(includeIsolatedWrong
          ? [
              {
                id: topicIsolatedId,
                subjectId,
                parentId: null,
                name: 'Tópico Raro',
                depth: 1,
                fullPath: 'Direito Previdenciário > Tópico Raro',
                directQuestionCount: 1,
                summary: isoSummary,
                children: [],
              },
            ]
          : []),
      ];

      return makeExamContext(id, date, recSummary, {
        taxonomyRollup: {
          subjects: [
            {
              id: subjectId,
              name: 'Direito Previdenciário',
              directSubjectOnlyQuestionCount: 0,
              summary: recSummary,
              topics,
            },
          ],
          unclassified: makeEmptyRollup().unclassified,
        },
      });
    };

    const ex1 = makeExamWithTopics('ex1', '2026-01-05', 1, 2, true); // 33.33% em 3q + 1 erro isolado
    const ex2 = makeExamWithTopics('ex2', '2026-02-05', 1, 2, false); // 33.33% em 3q

    const report = analyzeRecurringDifficulties([ex1, ex2]);
    const isolatedItem = report.items.find((i) => i.nodeId === topicIsolatedId);
    const recurringItem = report.items.find((i) => i.nodeId === topicRecurringId);

    expect(isolatedItem?.category).toBe('INSUFFICIENT_DATA');
    expect(recurringItem?.category).toBe('RECURRING_DIFFICULTY');
    expect(recurringItem?.trajectory).toBe('PERSISTENT_DIFFICULTY');
  });

  it('valida schemas de filtro e comparacao (limites 2..4 UUIDs unicos e intervalos validos)', () => {
    const id1 = '11111111-1111-4111-8111-111111111111';
    const id2 = '22222222-2222-4222-8222-222222222222';

    expect(compareExamsQuerySchema.safeParse({ examIds: [id1] }).success).toBe(false);
    expect(compareExamsQuerySchema.safeParse({ examIds: [id1, id1] }).success).toBe(false);
    expect(compareExamsQuerySchema.safeParse({ examIds: [id1, id2] }).success).toBe(true);

    expect(
      historyFilterSchema.safeParse({
        dateFrom: '2026-05-10',
        dateTo: '2026-05-01',
      }).success,
    ).toBe(false);

    expect(parseCompareExamIdsFromSearchParams({ ids: `${id1},${id2},${id1}` })).toEqual([
      id1,
      id2,
    ]);
  });
});
