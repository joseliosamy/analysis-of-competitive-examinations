import { describe, expect, it } from 'vitest';
import {
  buildTaxonomyTreeFromFlat,
  cleanTaxonomyLabel,
  normalizeTaxonomyLabel,
} from '@/modules/taxonomy/normalize';

describe('taxonomy/normalize', () => {
  it('normaliza acentos, maiusculas e espacos extras para deteccao de duplicidades', () => {
    expect(normalizeTaxonomyLabel('Salário-maternidade')).toBe('salario-maternidade');
    expect(normalizeTaxonomyLabel('salário-maternidade')).toBe('salario-maternidade');
    expect(normalizeTaxonomyLabel('  SALÁRIO-MATERNIDADE  ')).toBe('salario-maternidade');
    expect(normalizeTaxonomyLabel('Direito   Previdenciário')).toBe('direito previdenciario');
    expect(cleanTaxonomyLabel('  Direito   Previdenciário  ')).toBe('Direito Previdenciário');
  });

  it('constroi arvore assimetrica profunda respeitando sortOrder e contabilizando descendentes', () => {
    const tree = buildTaxonomyTreeFromFlat({
      subjects: [
        {
          id: 's2',
          name: 'Portugues',
          description: null,
          colorToken: null,
          sortOrder: 1,
          archivedAt: null,
        },
        {
          id: 's1',
          name: 'Direito Previdenciario',
          description: 'INSS',
          colorToken: null,
          sortOrder: 0,
          archivedAt: null,
        },
      ],
      topics: [
        {
          id: 't1',
          subjectId: 's1',
          parentId: null,
          name: 'Beneficios',
          description: null,
          sortOrder: 0,
          archivedAt: null,
        },
        {
          id: 't2',
          subjectId: 's1',
          parentId: 't1',
          name: 'Beneficios em especie',
          description: null,
          sortOrder: 0,
          archivedAt: null,
        },
        {
          id: 't3',
          subjectId: 's1',
          parentId: 't2',
          name: 'Salario-familia',
          description: null,
          sortOrder: 0,
          archivedAt: null,
        },
        {
          id: 't4',
          subjectId: 's1',
          parentId: 't3',
          name: 'Requisitos',
          description: null,
          sortOrder: 0,
          archivedAt: null,
        },
      ],
      directSubjectQuestionCounts: new Map(),
      directTopicQuestionCounts: new Map([['t4', 3]]),
    });

    expect(tree.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(tree[0]?.topicCount).toBe(4);
    expect(tree[0]?.totalQuestionCount).toBe(3);

    const leaf = tree[0]?.children[0]?.children[0]?.children[0]?.children[0];
    expect(leaf?.id).toBe('t4');
    expect(leaf?.depth).toBe(4);
    expect(leaf?.breadcrumb.map((b) => b.name)).toEqual([
      'Direito Previdenciario',
      'Beneficios',
      'Beneficios em especie',
      'Salario-familia',
      'Requisitos',
    ]);
  });
});
