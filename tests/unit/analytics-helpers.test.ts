import { describe, expect, it } from 'vitest';
import { sortSubjectNodes } from '@/components/dashboard/subject-accuracy-chart';
import { parseDashboardFiltersFromSearchParams } from '@/modules/analytics/schemas';
import type { SubjectPerformanceNode } from '@/modules/assessment/rollup';

function makeSubjectNode(
  id: string,
  name: string,
  totalQuestions: number,
  overallAccuracyPct: number | null,
): SubjectPerformanceNode {
  return {
    id,
    name,
    directSubjectOnlyQuestionCount: totalQuestions,
    topics: [],
    summary: {
      totalQuestions,
      validQuestions: overallAccuracyPct === null ? 0 : totalQuestions,
      answeredQuestions: overallAccuracyPct === null ? 0 : totalQuestions,
      correctCount:
        overallAccuracyPct === null ? 0 : Math.round((overallAccuracyPct / 100) * totalQuestions),
      incorrectCount: 0,
      blankCount: 0,
      voidCount: 0,
      pendingCount: overallAccuracyPct === null ? totalQuestions : 0,
      grossScore: 0,
      grossScoreExact: '0.0000',
      rawNetScore: 0,
      netScore: 0,
      netScoreExact: '0.0000',
      maxPossibleScore: 0,
      maxPossibleScoreExact: '0.0000',
      overallAccuracyPct,
      answeredPrecisionPct: overallAccuracyPct,
      responseRatePct: overallAccuracyPct === null ? null : 100,
    },
  };
}

describe('Dashboard Analytics — Filtros e Ordenacao de Materias', () => {
  it('interpreta filtros validos da URL e rejeita UUID ou statusScope invalidos', () => {
    const valid = parseDashboardFiltersFromSearchParams(
      new URLSearchParams({
        examId: '11111111-1111-4111-8111-111111111111',
        board: 'Cebraspe',
        statusScope: 'EVALUATED',
      }),
    );
    expect(valid).toEqual({
      examId: '11111111-1111-4111-8111-111111111111',
      contest: undefined,
      board: 'Cebraspe',
      subjectId: undefined,
      statusScope: 'EVALUATED',
    });

    expect(() =>
      parseDashboardFiltersFromSearchParams(new URLSearchParams({ examId: 'nao-e-uuid' })),
    ).toThrow(/ID de prova inválido/);

    expect(() =>
      parseDashboardFiltersFromSearchParams(new URLSearchParams({ statusScope: 'INVALID' })),
    ).toThrow();
  });

  it('ordena materias por menor/maior aproveitamento, quantidade e alfabetica mantendo null no final', () => {
    const nodes = [
      makeSubjectNode('1', 'Português', 10, 80),
      makeSubjectNode('2', 'Direito Previdenciário', 25, 50),
      makeSubjectNode('3', 'Atualidades', 5, null),
      makeSubjectNode('4', 'Direito Administrativo', 15, 65),
    ];

    expect(sortSubjectNodes(nodes, 'lowest_accuracy').map((n) => n.name)).toEqual([
      'Direito Previdenciário',
      'Direito Administrativo',
      'Português',
      'Atualidades',
    ]);

    expect(sortSubjectNodes(nodes, 'highest_accuracy').map((n) => n.name)).toEqual([
      'Português',
      'Direito Administrativo',
      'Direito Previdenciário',
      'Atualidades',
    ]);

    expect(sortSubjectNodes(nodes, 'most_questions').map((n) => n.name)).toEqual([
      'Direito Previdenciário',
      'Direito Administrativo',
      'Português',
      'Atualidades',
    ]);

    expect(sortSubjectNodes(nodes, 'alphabetical').map((n) => n.name)).toEqual([
      'Atualidades',
      'Direito Administrativo',
      'Direito Previdenciário',
      'Português',
    ]);
  });
});
