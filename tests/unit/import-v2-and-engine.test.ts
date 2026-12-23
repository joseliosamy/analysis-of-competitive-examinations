import { describe, expect, it } from 'vitest';
import { evaluateExtendedQuestion } from '@/modules/assessment/extended-engine';
import {
  computeQuestionContentHash,
  detectImportSchemaVersion,
  validateV2ImportPayload,
} from '@/modules/imports/adapter';

const BASE_SCORING = {
  pointsPerCorrect: 1,
  pointsPerWrong: -1,
  pointsPerBlank: 0,
  voidPolicy: 'EXCLUDE_FROM_TOTAL' as const,
  allowNegativeScore: true,
};

describe('JSON v2.0 — detecção de versão e adaptador', () => {
  it('detecta schema_version 1.0 e 2.0 inclusive com blocos Markdown da IA', () => {
    expect(detectImportSchemaVersion('{"schema_version":"1.0"}').version).toBe('1.0');
    expect(detectImportSchemaVersion('```json\n{"schema_version":"2.0"}\n```').version).toBe('2.0');
    expect(detectImportSchemaVersion('{"schema_version":"9.9"}').version).toBe('UNKNOWN');
    expect(detectImportSchemaVersion('nao e json').parseError).not.toBeNull();
  });

  it('valida prova mista v2.0 com materiais compartilhados, múltiplos cadernos e versões de gabarito', () => {
    const res = validateV2ImportPayload({
      schema_version: '2.0',
      exam: {
        title: 'Simulado Misto 2026',
        institution: 'INSS',
        board: 'CEBRASPE',
        year: 2026,
        booklets: [
          { code: 'A', label: 'Caderno Azul' },
          { code: 'B', label: 'Caderno Amarelo' },
        ],
      },
      source_documents: [
        { doc_key: 'prova_pdf', doc_type: 'BOOKLET', file_name: 'prova.pdf', page_count: 20 },
      ],
      materials: [
        {
          material_key: 'texto_1',
          material_type: 'TEXT',
          title: 'Texto base I',
          content: 'Texto completo compartilhado entre várias questões.',
          source_doc_key: 'prova_pdf',
          page_range: '1-2',
        },
      ],
      questions: [
        {
          question_number: 1,
          booklet_code: 'A',
          question_type: 'TRUE_FALSE',
          statement: 'Julgue o item com base no texto I.',
          material_refs: ['texto_1'],
          classification: { subject: 'Língua Portuguesa', topic_path: ['Interpretação'] },
          official_answer: { status: 'CONFIRMED', value: 'TRUE' },
          user_answer: { state: 'ANSWERED', value: 'TRUE' },
        },
        {
          question_number: 2,
          booklet_code: 'A',
          question_type: 'SINGLE_CHOICE',
          statement: 'Assinale a alternativa correta.',
          options: [
            { key: 'A', text: 'Opção A' },
            { key: 'B', text: 'Opção B' },
            { key: 'C', text: 'Opção C' },
            { key: 'D', text: 'Opção D' },
            { key: 'E', text: 'Opção E' },
          ],
          official_answer: { status: 'CONFIRMED', value: 'C' },
          user_answer: { state: 'BLANK' },
        },
        {
          question_number: 3,
          booklet_code: 'B',
          question_type: 'DISCURSIVE',
          statement: 'Redija um parecer de até 30 linhas.',
          official_answer: { status: 'MISSING' },
          user_answer: { state: 'ILLEGIBLE' },
        },
        {
          question_number: 4,
          booklet_code: 'B',
          question_type: 'NUMERIC',
          statement: 'Calcule o valor devido.',
          official_answer: { status: 'VOID' },
          user_answer: { state: 'ANSWERED', value: 150.5 },
        },
      ],
      answer_keys: [
        { version_type: 'PRELIMINARY', label: 'Gabarito Preliminar', is_current: false, items: [] },
        { version_type: 'DEFINITIVE', label: 'Gabarito Definitivo', is_current: true, items: [] },
      ],
    });

    expect(res.ok).toBe(true);
    expect(res.summary.totalQuestions).toBe(4);
    expect(res.summary.materialsCount).toBe(1);
    expect(res.summary.bookletsCount).toBe(2);
    expect(res.summary.answerKeyVersionsCount).toBe(2);
    expect(res.summary.voidCount).toBe(1);
    expect(res.summary.blankCount).toBe(1);
    expect(res.summary.illegibleCount).toBe(1);
  });

  it('bloqueia material_refs inexistente e questões duplicadas no mesmo caderno', () => {
    const res = validateV2ImportPayload({
      schema_version: '2.0',
      exam: { title: 'Teste Erro' },
      questions: [
        {
          question_number: 1,
          question_type: 'TRUE_FALSE',
          statement: 'Enunciado A',
          material_refs: ['inexistente'],
        },
        {
          question_number: 1,
          question_type: 'TRUE_FALSE',
          statement: 'Enunciado A',
        },
      ],
    });

    expect(res.ok).toBe(false);
    expect(res.issues.some((i) => i.code === 'UNKNOWN_MATERIAL_REF')).toBe(true);
    expect(res.issues.some((i) => i.code === 'DUPLICATE_QUESTION_NUMBER')).toBe(true);
    expect(res.issues.some((i) => i.code === 'POSSIBLE_DUPLICATE_QUESTION')).toBe(true);
  });

  it('gera hash determinístico independente de espaços e maiúsculas sem confundir enunciados distintos', () => {
    const h1 = computeQuestionContentHash({
      questionType: 'TRUE_FALSE',
      statement: '  Texto   de Exemplo  ',
    });
    const h2 = computeQuestionContentHash({
      questionType: 'TRUE_FALSE',
      statement: 'texto de exemplo',
    });
    const h3 = computeQuestionContentHash({
      questionType: 'TRUE_FALSE',
      statement: 'texto diferente',
    });
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });
});

describe('Motor estendido (9 formatos JSON v2.0)', () => {
  it('avalia TRUE_FALSE, SINGLE_CHOICE, MULTIPLE_SELECT e NUMERIC com tolerância e faixa', () => {
    expect(
      evaluateExtendedQuestion(
        {
          questionType: 'TRUE_FALSE',
          answerState: 'ANSWERED',
          userValue: 'C',
          officialValue: 'TRUE',
          isVoid: false,
        },
        BASE_SCORING,
      ).outcome,
    ).toBe('CORRECT');

    expect(
      evaluateExtendedQuestion(
        {
          questionType: 'SINGLE_CHOICE',
          answerState: 'ANSWERED',
          userValue: 'B',
          officialValue: 'D',
          isVoid: false,
        },
        BASE_SCORING,
      ),
    ).toMatchObject({ outcome: 'INCORRECT', awardedPoints: -1 });

    expect(
      evaluateExtendedQuestion(
        {
          questionType: 'MULTIPLE_SELECT',
          answerState: 'ANSWERED',
          userValue: ['C', 'A'],
          officialValue: ['A', 'C'],
          isVoid: false,
        },
        BASE_SCORING,
      ).outcome,
    ).toBe('CORRECT');

    expect(
      evaluateExtendedQuestion(
        {
          questionType: 'NUMERIC',
          answerState: 'ANSWERED',
          userValue: '10,04',
          officialValue: 10,
          numericTolerance: 0.05,
          isVoid: false,
        },
        BASE_SCORING,
      ).outcome,
    ).toBe('CORRECT');

    expect(
      evaluateExtendedQuestion(
        {
          questionType: 'NUMERIC',
          answerState: 'ANSWERED',
          userValue: 45,
          officialValue: 40,
          numericRange: { min: 40, max: 50 },
          isVoid: false,
        },
        BASE_SCORING,
      ).outcome,
    ).toBe('CORRECT');
  });

  it('preserva DISCURSIVE, MATCHING, ORDERING, FILL_IN, OTHER e ILLEGIBLE como PENDING', () => {
    for (const qType of ['DISCURSIVE', 'MATCHING', 'ORDERING', 'FILL_IN', 'OTHER'] as const) {
      const res = evaluateExtendedQuestion(
        {
          questionType: qType,
          answerState: 'ANSWERED',
          userValue: 'resposta',
          officialValue: 'gabarito',
          isVoid: false,
        },
        BASE_SCORING,
      );
      expect(res.outcome).toBe('PENDING');
      expect(res.autoGraded).toBe(false);
    }

    const illegible = evaluateExtendedQuestion(
      {
        questionType: 'TRUE_FALSE',
        answerState: 'ILLEGIBLE',
        userValue: null,
        officialValue: 'TRUE',
        isVoid: false,
      },
      BASE_SCORING,
    );
    expect(illegible.outcome).toBe('PENDING');
    expect(illegible.autoGraded).toBe(false);
  });

  it('aplica políticas de anulação (EXCLUDE_FROM_TOTAL, AWARD_ALL, CUSTOM_POINTS)', () => {
    expect(
      evaluateExtendedQuestion(
        {
          questionType: 'TRUE_FALSE',
          answerState: 'ANSWERED',
          userValue: 'FALSE',
          officialValue: 'TRUE',
          isVoid: true,
        },
        { ...BASE_SCORING, voidPolicy: 'EXCLUDE_FROM_TOTAL' },
      ).awardedPoints,
    ).toBe(0);

    expect(
      evaluateExtendedQuestion(
        {
          questionType: 'TRUE_FALSE',
          answerState: 'BLANK',
          userValue: null,
          officialValue: 'TRUE',
          isVoid: true,
        },
        { ...BASE_SCORING, voidPolicy: 'AWARD_ALL' },
      ).awardedPoints,
    ).toBe(1);

    expect(
      evaluateExtendedQuestion(
        {
          questionType: 'TRUE_FALSE',
          answerState: 'ANSWERED',
          userValue: 'TRUE',
          officialValue: 'TRUE',
          isVoid: true,
          voidCustomPoints: 0.5,
        },
        { ...BASE_SCORING, voidPolicy: 'CUSTOM_POINTS' },
      ).awardedPoints,
    ).toBe(0.5);
  });
});
