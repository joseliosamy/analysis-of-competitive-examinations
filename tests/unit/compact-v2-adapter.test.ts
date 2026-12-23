import { describe, expect, it } from 'vitest';
import { runImportValidationPipeline } from '@/modules/imports/validator';

describe('Compact JSON v2.0 — pipeline real (runImportValidationPipeline)', () => {
  it('aceita regressão INSS 2016 (120 itens TRUE_FALSE, M001–M009, T001–T050, AWARD_TO_ALL, wrong: -1)', () => {
    const materials = Array.from({ length: 9 }, (_, i) => ({
      id: `M00${i + 1}`,
      type: i === 0 ? 'TEXT' : 'CASE',
      content: `Texto base completo do material M00${i + 1}.`,
      document_ref: 'D001',
      pages: `${i + 1}`,
    }));

    const taxonomies = Array.from({ length: 50 }, (_, i) => ({
      id: `T${String(i + 1).padStart(3, '0')}`,
      subject: i < 15 ? 'Língua Portuguesa' : 'Direito Previdenciário',
      path: [`Assunto ${i + 1}`],
      confidence: i === 49 ? ('LOW' as const) : ('HIGH' as const),
    }));

    const questions = Array.from({ length: 120 }, (_, i) => {
      const n = i + 1;
      const isVoid = n >= 116;
      const isBlank = n > 85 && n <= 115;
      const isUnresolved = n === 10;
      return {
        n,
        booklet: 'B001',
        t: 'TRUE_FALSE',
        s: `Item ${n}: Julgue o item subsequente acerca do regime previdenciário.`,
        m: [`M00${(i % 9) + 1}`],
        p: `${Math.ceil(n / 10)}`,
        c: [`T${String((i % 50) + 1).padStart(3, '0')}`],
        g: isVoid
          ? { status: 'VOID', value: null }
          : { status: 'FINAL', value: n % 2 === 0 ? 'FALSE' : 'TRUE' },
        u: isUnresolved
          ? { status: 'UNKNOWN', value: null }
          : isBlank
            ? { status: 'BLANK', value: null }
            : { status: 'ANSWERED', value: n % 3 === 0 ? 'FALSE' : 'TRUE' },
        w: 1,
        r: isUnresolved ? 'Marcação rasurada' : null,
      };
    });

    const inss2016V2 = {
      schema_version: '2.0',
      prompt_version: '2.0.0',
      exam: {
        title: 'Concurso Público INSS 2016 - Técnico do Seguro Social',
        institution: 'INSS',
        contest: 'INSS 2016',
        board: 'CESPE / CEBRASPE',
        year: 2016,
        exam_date: '2016-05-15',
        positions: ['Técnico do Seguro Social'],
        evaluation_mode: 'TRUE_FALSE',
        scoring: {
          correct: 1,
          wrong: -1,
          blank: 0,
          void_policy: 'AWARD_TO_ALL',
          allow_negative: true,
        },
      },
      booklets: [{ id: 'B001', code: 'ALGA', version: '1', expected_questions: 120 }],
      documents: [
        { id: 'D001', kind: 'EXAM', file_name: 'inss_2016_caderno.pdf' },
        { id: 'D002', kind: 'OFFICIAL_ANSWER_KEY', file_name: 'inss_2016_gabarito.pdf' },
        { id: 'D003', kind: 'CANDIDATE_ANSWERS', file_name: null },
      ],
      materials,
      taxonomies,
      questions,
      validation: {
        expected_questions: 120,
        extracted_questions: 120,
        missing_numbers: [],
        duplicated_numbers: [],
        unresolved_answers: [10],
        unresolved_classifications: [],
        review_required: [{ n: 10, reason: 'Marcação rasurada' }],
      },
    };

    const result = runImportValidationPipeline(JSON.stringify(inss2016V2), []);

    expect(result.blockingErrorCount).toBe(0);
    expect(result.detectedSchemaVersion).toBe('2.0');
    expect(result.parsedPayload).not.toBeNull();
    expect(result.parsedPayload?.exam.scoring_rule?.void_policy).toBe('AWARD_ALL');
    expect(result.parsedPayload?.exam.scoring_rule?.points_per_wrong).toBe(-1);
    expect(result.summary.totalQuestions).toBe(120);
    expect(result.summary.voidQuestionsCount).toBe(5);
    // Materiais compartilhados montados logicamente
    expect(result.parsedPayload?.questions[0]?.complementary_content).toContain('M001');
  });

  it('rejeita referência inexistente de material (m) e taxonomia (c) como erro impeditivo', () => {
    const invalidV2 = {
      schema_version: '2.0',
      exam: { title: 'Prova Inválida' },
      materials: [],
      taxonomies: [],
      questions: [
        {
          n: 1,
          t: 'TRUE_FALSE',
          s: 'Enunciado teste',
          m: ['M999'],
          c: ['T999'],
          g: { status: 'FINAL', value: 'TRUE' },
          u: { status: 'ANSWERED', value: 'TRUE' },
        },
      ],
    };

    const result = runImportValidationPipeline(JSON.stringify(invalidV2), []);
    expect(result.blockingErrorCount).toBeGreaterThan(0);
    expect(result.parsedPayload).toBeNull();
    expect(result.issues.some((i) => i.code === 'UNKNOWN_MATERIAL_REF')).toBe(true);
    expect(result.issues.some((i) => i.code === 'UNKNOWN_TAXONOMY_REF')).toBe(true);
  });

  it('rejeita versão não suportada (3.0) indicando 1.0 e 2.0', () => {
    const result = runImportValidationPipeline(
      JSON.stringify({ schema_version: '3.0', exam: { title: 'X' }, questions: [] }),
      [],
    );
    expect(result.blockingErrorCount).toBeGreaterThan(0);
    const verIssue = result.issues.find((i) => i.code === 'UNSUPPORTED_SCHEMA_VERSION');
    expect(verIssue?.message).toContain('"1.0"');
    expect(verIssue?.message).toContain('"2.0"');
  });

  it('aceita saída no padrão prompt 2.0.1 (SINGLE_CHOICE, title null com fallback, arrays vazios)', () => {
    const payload201 = {
      schema_version: '2.0',
      prompt_version: '2.0.1',
      exam: {
        title: null,
        institution: 'Tribunal Regional Federal',
        contest: 'TRF 2025',
        board: 'FCC',
        year: 2025,
        exam_date: '2025-10-12',
        positions: ['Técnico Judiciário'],
        evaluation_mode: 'SINGLE_CHOICE',
        scoring: {
          correct: 1,
          wrong: 0,
          blank: 0,
          void_policy: 'EXCLUDE_FROM_TOTAL',
          allow_negative: false,
        },
      },
      booklets: [{ id: 'B1', code: 'TIPO 1', version: null, expected_questions: 1 }],
      documents: [{ id: 'D1', kind: 'EXAM', file_name: null }],
      materials: [],
      taxonomies: [
        {
          id: 'T001',
          subject: 'Direito Constitucional',
          path: ['Direitos Fundamentais'],
          confidence: 'HIGH',
        },
      ],
      questions: [
        {
          n: 1,
          booklet: 'B1',
          t: 'SINGLE_CHOICE',
          s: 'Enunciado completo da questão.',
          a: [
            ['A', 'Alternativa A'],
            ['B', 'Alternativa B'],
            ['C', 'Alternativa C'],
            ['D', 'Alternativa D'],
          ],
          p: [1],
          c: ['T001'],
          g: { status: 'FINAL', value: 'C' },
          u: { status: 'ANSWERED', value: 'C' },
        },
      ],
      validation: {
        expected_questions: 1,
        extracted_questions: 1,
        missing_numbers: [],
        duplicated_numbers: [],
        unresolved_answers: [],
        unresolved_classifications: [],
        review_required: [],
      },
    };

    const result = runImportValidationPipeline(JSON.stringify(payload201), []);
    expect(result.blockingErrorCount).toBe(0);
    expect(result.detectedSchemaVersion).toBe('2.0');
    expect(result.parsedPayload?.exam.title).toBe('TRF 2025');
    expect(result.parsedPayload?.exam.evaluation_mode).toBe('MULTIPLE_CHOICE');
  });
});
