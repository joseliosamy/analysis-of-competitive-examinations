import { describe, expect, it } from 'vitest';
import { IMPORT_SCHEMA_VERSION, MASTER_PROMPT_VERSION } from '@/modules/imports/contract';
import {
  buildMasterPrompt,
  formatTaxonomyForPrompt,
  IMPORT_EXAMPLES,
} from '@/modules/imports/master-prompt';
import { runImportValidationPipeline } from '@/modules/imports/validator';
import { buildTaxonomyTreeFromFlat } from '@/modules/taxonomy/normalize';

function makeSampleTree() {
  return buildTaxonomyTreeFromFlat({
    subjects: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'Direito Previdenciário',
        description: null,
        colorToken: null,
        sortOrder: 0,
        archivedAt: null,
      },
      {
        id: '22222222-2222-4222-8222-222222222222',
        name: 'Direito Administrativo',
        description: null,
        colorToken: null,
        sortOrder: 1,
        archivedAt: null,
      },
    ],
    topics: [
      {
        id: 'aaaa1111-1111-4111-8111-111111111111',
        subjectId: '11111111-1111-4111-8111-111111111111',
        parentId: null,
        name: 'Benefícios',
        description: null,
        sortOrder: 0,
        archivedAt: null,
      },
      {
        id: 'aaaa2222-2222-4222-8222-222222222222',
        subjectId: '11111111-1111-4111-8111-111111111111',
        parentId: 'aaaa1111-1111-4111-8111-111111111111',
        name: 'Salário-família',
        description: null,
        sortOrder: 0,
        archivedAt: null,
      },
      {
        id: 'aaaa3333-3333-4333-8333-333333333333',
        subjectId: '11111111-1111-4111-8111-111111111111',
        parentId: 'aaaa2222-2222-4222-8222-222222222222',
        name: 'Requisitos',
        description: null,
        sortOrder: 0,
        archivedAt: null,
      },
      {
        id: 'bbbb1111-1111-4111-8111-111111111111',
        subjectId: '22222222-2222-4222-8222-222222222222',
        parentId: null,
        name: 'Requisitos',
        description: null,
        sortOrder: 0,
        archivedAt: null,
      },
    ],
    directSubjectQuestionCounts: new Map(),
    directTopicQuestionCounts: new Map(),
  });
}

describe('Contrato JSON, Validador em 9 Camadas e Prompt Mestre', () => {
  it('valida exemplos oficiais (validos passam sem erros bloqueantes e invalido gera erros)', () => {
    const tree = makeSampleTree();
    for (const example of IMPORT_EXAMPLES) {
      const result = runImportValidationPipeline(JSON.stringify(example.payload), tree);
      if (example.valid) {
        expect(result.blockingErrorCount).toBe(0);
        expect(result.parsedPayload).not.toBeNull();
      } else {
        expect(result.blockingErrorCount).toBeGreaterThan(0);
      }
    }
  });

  it('rejeita JSON vazio, malformado, versao incompativel e excesso de questoes', () => {
    const empty = runImportValidationPipeline('   ', []);
    expect(empty.issues[0]?.code).toBe('EMPTY_PAYLOAD');

    const malformed = runImportValidationPipeline('{ "schema_version": "1.0", ', []);
    expect(malformed.issues[0]?.code).toBe('INVALID_JSON_SYNTAX');

    const badVersion = runImportValidationPipeline(
      JSON.stringify({ schema_version: '9.9', exam: { title: 'X' }, questions: [] }),
      [],
    );
    expect(badVersion.issues.some((i) => i.code === 'UNSUPPORTED_SCHEMA_VERSION')).toBe(true);

    const tooMany = runImportValidationPipeline(
      JSON.stringify({
        schema_version: IMPORT_SCHEMA_VERSION,
        exam: { title: 'Lote Gigante' },
        questions: Array.from({ length: 301 }, (_, idx) => ({
          question_number: idx + 1,
          question_type: 'TRUE_FALSE',
          statement: `Questao ${idx + 1}`,
          official_answer: { status: 'DEFINED', value: 'TRUE' },
        })),
      }),
      [],
    );
    expect(tooMany.issues.some((i) => i.code === 'MAX_QUESTIONS_EXCEEDED')).toBe(true);
  });

  it('valida regras de negocio: gabarito fora das opcoes, BLANK com valor, XSS e campo pre-calculado da IA', () => {
    const payload = {
      schema_version: IMPORT_SCHEMA_VERSION,
      exam: {
        title: 'Prova Teste',
        expected_question_count: 5,
        origin_type: 'OWN_SIMULATED',
        evaluation_mode: 'MULTIPLE_CHOICE',
      },
      questions: [
        {
          question_number: 1,
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Enunciado <script>alert(1)</script>',
          options: [
            { key: 'A', text: 'Op A' },
            { key: 'B', text: 'Op B' },
          ],
          official_answer: { status: 'DEFINED', value: 'E' },
          user_attempt: { answer_state: 'BLANK', selected_answer: 'A' },
        },
      ],
    };

    const res = runImportValidationPipeline(JSON.stringify(payload), []);
    const codes = new Set(res.issues.map((i) => i.code));
    expect(codes.has('POTENTIAL_SCRIPT_CONTENT')).toBe(true);
    expect(codes.has('OFFICIAL_ANSWER_OUT_OF_OPTIONS')).toBe(true);
    expect(codes.has('NON_ANSWERED_WITH_VALUE')).toBe(true);
    expect(codes.has('EXPECTED_COUNT_MISMATCH')).toBe(true);
  });

  it('resolve taxonomia estritamente pelo caminho completo sem confundir homonimos em ramos diferentes', () => {
    const tree = makeSampleTree();
    const payload = {
      schema_version: IMPORT_SCHEMA_VERSION,
      exam: { title: 'Teste Homônimos', origin_type: 'PAST_EXAM', evaluation_mode: 'TRUE_FALSE' },
      questions: [
        {
          question_number: 1,
          question_type: 'TRUE_FALSE',
          statement: 'Questão 1 em ramo existente',
          official_answer: { status: 'DEFINED', value: 'TRUE' },
          classification: {
            subject: 'direito previdenciario',
            topic_path: ['BENEFICIOS', 'Salario-familia', 'Requisitos'],
          },
        },
        {
          question_number: 2,
          question_type: 'TRUE_FALSE',
          statement: 'Questão 2 com homônimo em ramo inexistente',
          official_answer: { status: 'DEFINED', value: 'FALSE' },
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Requisitos'],
          },
        },
      ],
    };

    const res = runImportValidationPipeline(JSON.stringify(payload), tree);
    expect(res.blockingErrorCount).toBe(0);
    expect(res.questionPreviews[0]?.category.status).toBe('MATCHED');
    expect(res.questionPreviews[0]?.category.resolvedTopicNodeId).toBe(
      'aaaa3333-3333-4333-8333-333333333333',
    );
    // Nao deve associar ao "Requisitos" de Direito Administrativo nem ao de Salario-familia!
    expect(res.questionPreviews[1]?.category.status).toBe('UNKNOWN');
    expect(res.unknownCategories).toHaveLength(1);
    expect(res.unknownCategories[0]?.suggestions.length).toBeGreaterThan(0);
  });

  it('gera Prompt Mestre compativel com o contrato e embute taxonomia real do usuario', () => {
    const tree = makeSampleTree();
    const outline = formatTaxonomyForPrompt(tree);
    const prompt = buildMasterPrompt(outline);

    expect(prompt).toContain(`Prompt Mestre: v${MASTER_PROMPT_VERSION}`);
    expect(prompt).toContain(`schema_version "${IMPORT_SCHEMA_VERSION}"`);
    expect(prompt).toContain('Direito Previdenciário');
    expect(prompt).toContain('Salário-família');
    expect(prompt).toContain('NÃO invente IDs ou UUIDs');
  });
});
