import { describe, expect, it } from 'vitest';
import type { CompactV2ImportPayload } from '@/modules/imports/compact-v2-adapter';
import { mergeBackgroundJobDraft } from '@/modules/processing/draft-utils';

describe('mergeBackgroundJobDraft (Grade Manual em Paralelo com a IA)', () => {
  it('preserva respostas q.u, gabaritos editados e metadados enquanto mescla classificacoes da IA', () => {
    const localDraft: CompactV2ImportPayload = {
      schema_version: '2.0',
      exam: { title: 'Meu Título Editado', evaluation_mode: 'TRUE_FALSE' },
      booklets: [{ id: 'B1', code: 'ALGA', expected_questions: 3 }],
      documents: [],
      materials: [],
      taxonomies: [],
      questions: [
        {
          n: 1,
          t: 'TRUE_FALSE',
          s: 'Q1',
          m: [],
          c: [],
          g: { status: 'FINAL', value: 'TRUE' },
          u: { status: 'ANSWERED', value: 'TRUE' },
        },
        {
          n: 2,
          t: 'TRUE_FALSE',
          s: 'Q2',
          m: [],
          c: [],
          g: { status: 'VOID', value: null },
          u: { status: 'BLANK', value: null },
        },
        {
          n: 3,
          t: 'TRUE_FALSE',
          s: 'Q3',
          m: [],
          c: [],
          g: { status: 'UNKNOWN', value: null },
          u: { status: 'NOT_PROVIDED', value: null },
        },
      ],
    };

    const serverDraft: CompactV2ImportPayload = {
      schema_version: '2.0',
      exam: { title: 'INSS (2016)', evaluation_mode: 'TRUE_FALSE' },
      booklets: [{ id: 'B1', code: 'DEFAULT', expected_questions: 3 }],
      documents: [],
      materials: [],
      taxonomies: [
        { id: 'T001', subject: 'Direito Previdenciário', path: ['Seguridade'], confidence: 'HIGH' },
      ],
      questions: [
        {
          n: 1,
          t: 'TRUE_FALSE',
          s: 'Q1',
          m: [],
          c: ['T001'],
          g: { status: 'FINAL', value: 'TRUE' },
          u: { status: 'NOT_PROVIDED', value: null },
        },
        {
          n: 2,
          t: 'TRUE_FALSE',
          s: 'Q2',
          m: [],
          c: ['T001'],
          g: { status: 'FINAL', value: 'FALSE' },
          u: { status: 'NOT_PROVIDED', value: null },
        },
        {
          n: 3,
          t: 'TRUE_FALSE',
          s: 'Q3',
          m: [],
          c: ['T001'],
          g: { status: 'FINAL', value: 'TRUE' },
          u: { status: 'NOT_PROVIDED', value: null },
        },
      ],
    };

    const merged = mergeBackgroundJobDraft(
      localDraft,
      serverDraft,
      new Set([1, 2]),
      new Set([2]),
      true,
    );

    // Metadados editados preservados
    expect(merged.exam.title).toBe('Meu Título Editado');
    expect(merged.booklets[0]?.code).toBe('ALGA');

    // Taxonomias e classificacoes da IA mescladas
    expect(merged.taxonomies).toHaveLength(1);
    expect(merged.questions[0]?.c).toEqual(['T001']);
    expect(merged.questions[1]?.c).toEqual(['T001']);
    expect(merged.questions[2]?.c).toEqual(['T001']);

    // Respostas do usuario preservadas (NUNCA sobrescritas por NOT_PROVIDED!)
    expect(merged.questions[0]?.u).toEqual({ status: 'ANSWERED', value: 'TRUE' });
    expect(merged.questions[1]?.u).toEqual({ status: 'BLANK', value: null });
    expect(merged.questions[2]?.u).toEqual({ status: 'NOT_PROVIDED', value: null });

    // Gabarito editado localmente (Q2) preservado; nao-editado (Q3) atualizado do servidor
    expect(merged.questions[1]?.g).toEqual({ status: 'VOID', value: null });
    expect(merged.questions[2]?.g).toEqual({ status: 'FINAL', value: 'TRUE' });
  });
});
