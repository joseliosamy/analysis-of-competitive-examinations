import { describe, expect, it } from 'vitest';
import type { CompactV2ImportPayload } from '@/modules/imports/compact-v2-adapter';
import { applyBookletKeyToDraft, computeDraftSummary } from '@/modules/processing/draft-utils';

function makeBaseDraft(): CompactV2ImportPayload {
  return {
    schema_version: '2.0',
    exam: {
      title: 'IBGE — Recenseador (2010)',
      institution: 'IBGE',
      contest: 'IBGE 2010',
      board: 'Fundação Cesgranrio',
      year: 2010,
      exam_date: null,
      positions: ['Recenseador'],
      evaluation_mode: 'SINGLE_CHOICE',
      scoring: {
        correct: 1,
        wrong: 0,
        blank: 0,
        void_policy: 'EXCLUDE_FROM_TOTAL',
        allow_negative: false,
      },
    },
    booklets: [
      {
        id: 'B001',
        code: 'GABARITO 1 - BRANCA',
        expected_questions: 3,
      },
    ],
    documents: [],
    materials: [],
    taxonomies: [{ id: 'T001', subject: 'Língua Portuguesa', path: ['Interpretação'], confidence: 'HIGH' }],
    questions: [
      {
        n: 1,
        t: 'SINGLE_CHOICE',
        s: 'Enunciado completo da questão 1.',
        a: [['A', 'Op A'], ['B', 'Op B'], ['C', 'Op C'], ['D', 'Op D']],
        p: [1],
        m: [],
        c: ['T001'],
        u: { status: 'ANSWERED', value: 'B' },
        g: { status: 'VALID', value: 'B' },
      },
      {
        n: 2,
        t: 'SINGLE_CHOICE',
        s: 'Enunciado completo da questão 2.',
        a: [['A', 'Op A'], ['B', 'Op B'], ['C', 'Op C'], ['D', 'Op D']],
        p: [1],
        m: [],
        c: ['T001'],
        u: { status: 'ANSWERED', value: 'D' },
        g: { status: 'VALID', value: 'D' },
      },
      {
        n: 3,
        t: 'SINGLE_CHOICE',
        s: 'Enunciado completo da questão 3.',
        a: [['A', 'Op A'], ['B', 'Op B'], ['C', 'Op C'], ['D', 'Op D']],
        p: [1],
        m: [],
        c: ['T001'],
        u: { status: 'ANSWERED', value: 'A' },
        g: { status: 'VOID', value: null },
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
  };
}

describe('applyBookletKeyToDraft', () => {
  it('troca o caderno do gabarito e recalcula imediatamente a nota líquida prévia', () => {
    const initial = makeBaseDraft();
    const before = computeDraftSummary(initial);
    expect(before.correctCount).toBe(2);
    expect(before.voidCount).toBe(1);
    expect(before.netScore).toBe(2);

    const switched = applyBookletKeyToDraft(
      initial,
      [
        { n: 1, answer: 'C' }, // usuario marcou B -> erro
        { n: 2, answer: 'D' }, // usuario marcou D -> acerto
        { n: 3, answer: 'A' }, // usuario marcou A -> acerto
      ],
      'GABARITO 4 - AZUL',
      'FINAL',
    );

    expect(switched.booklets[0]?.code).toBe('GABARITO 4 - AZUL');
    const after = computeDraftSummary(switched);
    expect(after.correctCount).toBe(2);
    expect(after.incorrectCount).toBe(1);
    expect(after.voidCount).toBe(0);
    expect(after.netScore).toBe(2);
    expect(switched.questions.find((q) => q.n === 1)?.g).toMatchObject({ status: 'VALID', value: 'C' });
    expect(switched.questions.find((q) => q.n === 3)?.g).toMatchObject({ status: 'VALID', value: 'A' });
  });
});
