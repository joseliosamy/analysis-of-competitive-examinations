import type { SubjectTreeDto, TopicNodeTreeDto } from '@/modules/taxonomy/normalize';
import {
  IMPORT_SCHEMA_VERSION,
  MASTER_PROMPT_VERSION,
  MAX_QUESTIONS_PER_BATCH,
  MAX_TOPIC_PATH_DEPTH,
} from './contract';

function renderTopicLines(nodes: TopicNodeTreeDto[], indentLevel: number, lines: string[]): void {
  const indent = '  '.repeat(indentLevel);
  for (const node of nodes) {
    if (!node.isActive) continue;
    lines.push(`${indent}- ${node.name}`);
    if (node.children.length > 0) {
      renderTopicLines(node.children, indentLevel + 1, lines);
    }
  }
}

export function formatTaxonomyForPrompt(tree: SubjectTreeDto[]): string {
  const activeSubjects = tree.filter((subject) => subject.isActive);
  if (activeSubjects.length === 0) {
    return '(Nenhuma matéria cadastrada ainda. Classifique usando nomes canônicos de edital em português; a plataforma permitirá criar ou mapear na pré-visualização.)';
  }

  const lines: string[] = [];
  for (const subject of activeSubjects) {
    lines.push(`- ${subject.name}`);
    renderTopicLines(subject.children, 1, lines);
  }
  return lines.join('\n');
}

export function buildMasterPrompt(taxonomyOutline?: string): string {
  const taxonomyBlock =
    taxonomyOutline && taxonomyOutline.trim().length > 0
      ? taxonomyOutline.trim()
      : '[COLE AQUI A ÁRVORE DE TAXONOMIA DA PLATAFORMA OU DEIXE VAZIO PARA CLASSIFICAÇÃO LIVRE]';

  return `ATUE COMO UM ESPECIALISTA EM ESTRUTURAÇÃO DE PROVAS E SIMULADOS DE CONCURSOS PÚBLICOS.

IDENTIFICAÇÃO DO PROMPT
- Prompt Mestre: v${MASTER_PROMPT_VERSION}
- Contrato JSON compatível: schema_version "${IMPORT_SCHEMA_VERSION}"

OBJETIVO
Ler a prova e o gabarito oficial fornecidos pelo usuário, extrair os metadados, transcrever integralmente as questões, associar apenas o gabarito oficial fornecido e classificar cada questão utilizando a taxonomia de referência abaixo, devolvendo EXCLUSIVAMENTE um documento JSON válido no contrato "${IMPORT_SCHEMA_VERSION}".

REGRAS OBRIGATÓRIAS DE PRESERVAÇÃO DE CONTEÚDO
1. NÃO resuma enunciados. Transcreva o enunciado completo de cada questão.
2. NÃO reescreva questões nem corrija silenciosamente erros de digitação/transcrição da prova original.
3. Preserve exatamente a numeração original (\`question_number\`) e a ordem/letras das alternativas.
4. NÃO omita questões. Se um trecho estiver ilegível ou contiver imagem/tabela não textual, marque \`has_images: true\`, descreva em \`image_notes\` e registre a observação em \`uncertainty\`.
5. NÃO invente informações ausentes (órgão, banca, data, gabarito ou alternativas). Use \`null\` quando um dado opcional não constar nos materiais.

REGRAS OBRIGATÓRIAS SOBRE GABARITO E RESPOSTAS
6. Use EXCLUSIVAMENTE o gabarito oficial fornecido pelo usuário para preencher \`official_answer\`.
7. NUNCA deduza ou chute o gabarito como se fosse oficial. Se não houver gabarito para uma questão, use \`{ "status": "MISSING", "value": null, "notes": "Gabarito não informado" }\`.
8. Se a questão constar como anulada no gabarito oficial, use \`{ "status": "VOID", "value": null, "notes": "Anulada pela banca" }\`.
9. Se houver divergência entre prova e gabarito, use \`{ "status": "REVIEW_REQUIRED", "value": "<valor ou null>", "notes": "<descreva a divergência>" }\`.
10. NUNCA misture resposta pessoal do candidato no campo \`official_answer\`. Caso o usuário não tenha informado suas respostas pessoais, mantenha \`user_attempt\` como \`{ "answer_state": "MISSING", "selected_answer": null }\`. NUNCA marque questão sem resposta informada como \`BLANK\` (em branco).
11. NÃO inclua campos de pontuação calculada, acerto/erro ou nota final (como \`is_correct\`, \`score\` ou \`result\`). O cálculo oficial é feito exclusivamente pelo backend da plataforma.

REGRAS OBRIGATÓRIAS DE CLASSIFICAÇÃO HIERÁRQUICA
12. Utilize prioritariamente os nomes e caminhos da taxonomia fornecida abaixo.
13. NÃO invente IDs ou UUIDs de banco de dados. Use apenas \`subject\` (matéria raiz) e \`topic_path\` (array ordenado de assuntos/subassuntos em profundidade variável, sem limite fixo de 3 níveis, até o teto operacional de ${MAX_TOPIC_PATH_DEPTH} níveis).
14. Se não houver correspondência confiável, use \`{ "subject": null, "topic_path": [], "confidence": "UNIDENTIFIED", "notes": "Motivo" }\` — não invente categorias fictícias.
15. Se a classificação for provável mas incerta, defina \`confidence: "LOW"\` ou \`"MEDIUM"\` e explique em \`notes\`.

TIPOS DE QUESTÃO SUPORTADOS
- \`MULTIPLE_CHOICE\`: informe \`options\` com todas as alternativas reais da questão (ex.: A–D ou A–E, sem assumir sempre 5) e \`official_answer.value\` igual à chave (\`"A"\`, \`"B"\`, etc.).
- \`TRUE_FALSE\`: informe \`options\` como \`[{ "key": "TRUE", "text": "Certo" }, { "key": "FALSE", "text": "Errado" }]\` e \`official_answer.value\` como \`"TRUE"\` ou \`"FALSE"\`.

FORMATO ESTRITO DE SAÍDA
- Retorne SOMENTE JSON válido (UTF-8).
- NÃO envolva o JSON em blocos Markdown (\`\`\`json).
- NÃO escreva explicações antes ou depois do JSON.
- NÃO insira comentários dentro do JSON.
- Máximo de ${MAX_QUESTIONS_PER_BATCH} questões por documento JSON.
- Utilize EXATAMENTE os nomes de campos do esquema abaixo (não crie campos extras):

{
  "schema_version": "${IMPORT_SCHEMA_VERSION}",
  "prompt_version": "${MASTER_PROMPT_VERSION}",
  "source": {
    "origin": "PDF_PROVA_OFICIAL",
    "exam_code": "CODIGO-OU-NULL",
    "source_reference": "Caderno / Prova",
    "extraction_notes": null
  },
  "exam": {
    "title": "Nome claro da prova",
    "contest": "Nome do concurso ou null",
    "institution": "Órgão ou null",
    "board": "Banca organizadora ou null",
    "year": 2025,
    "taken_at": "YYYY-MM-DD ou null",
    "origin_type": "OFFICIAL_CONTEST | OWN_SIMULATED | THIRD_PARTY_SIMULATED | PAST_EXAM | CUSTOM_EXAM",
    "evaluation_mode": "MULTIPLE_CHOICE | TRUE_FALSE | MIXED",
    "expected_question_count": 10,
    "description": "Descrição complementar ou null",
    "scoring_rule": {
      "points_per_correct": 1,
      "points_per_wrong": 0,
      "points_per_blank": 0,
      "void_policy": "EXCLUDE_FROM_TOTAL | AWARD_ALL | CUSTOM_POINTS",
      "allow_negative_score": true
    }
  },
  "questions": [
    {
      "question_number": 1,
      "source_id": "Q001",
      "question_type": "MULTIPLE_CHOICE",
      "statement": "Texto integral da questão",
      "complementary_content": null,
      "page_reference": "p. 1",
      "has_images": false,
      "image_notes": null,
      "options": [
        { "key": "A", "text": "Alternativa A" },
        { "key": "B", "text": "Alternativa B" },
        { "key": "C", "text": "Alternativa C" },
        { "key": "D", "text": "Alternativa D" }
      ],
      "official_answer": {
        "status": "DEFINED",
        "value": "A",
        "notes": null
      },
      "user_attempt": {
        "answer_state": "MISSING",
        "selected_answer": null
      },
      "weight": 1,
      "void_custom_points": null,
      "classification": {
        "subject": "Nome da Matéria",
        "topic_path": ["Assunto", "Subassunto", "Detalhamento"],
        "confidence": "HIGH",
        "notes": null
      },
      "comment": null,
      "uncertainty": null
    }
  ]
}

TAXONOMIA DE REFERÊNCIA DO CANDIDATO
${taxonomyBlock}

MATERIAIS FORNECIDOS PELO USUÁRIO (ANEXE OU COLE ABAIXO)
1. Prova / Caderno de Questões: [ANEXE OU COLE AQUI]
2. Gabarito Oficial: [ANEXE OU COLE AQUI]
3. Instruções adicionais (opcional): [EX.: FILTRAR APENAS CONHECIMENTOS ESPECÍFICOS]`;
}

export interface ImportContractExample {
  id: string;
  title: string;
  description: string;
  valid: boolean;
  payload: Record<string, unknown>;
}

export const IMPORT_EXAMPLES: ImportContractExample[] = [
  {
    id: 'multiple-choice-deep',
    title: 'Múltipla Escolha + Hierarquia Profunda + Anulada + Sem Gabarito',
    description:
      'Exemplo válido completo com 4 alternativas (não fixo em 5), classificação em 4 níveis, questão anulada, questão sem gabarito e questão sem classificação.',
    valid: true,
    payload: {
      schema_version: IMPORT_SCHEMA_VERSION,
      prompt_version: MASTER_PROMPT_VERSION,
      source: {
        origin: 'PDF_PROVA_OFICIAL',
        exam_code: 'TRT-DEMO-2025',
        source_reference: 'Caderno Tipo 1',
        extraction_notes: 'Extração completa para diagnóstico.',
      },
      exam: {
        title: 'Simulado TRT — Analista Judiciário (Exemplo)',
        contest: 'TRT Exemplo 2025',
        institution: 'Tribunal Regional do Trabalho',
        board: 'FCC',
        year: 2025,
        taken_at: '2025-08-17',
        origin_type: 'PAST_EXAM',
        evaluation_mode: 'MULTIPLE_CHOICE',
        expected_question_count: 3,
        description: 'Prova demonstrativa com casos reais de gabarito e taxonomia.',
        scoring_rule: {
          points_per_correct: 1,
          points_per_wrong: 0,
          points_per_blank: 0,
          void_policy: 'EXCLUDE_FROM_TOTAL',
          allow_negative_score: true,
        },
      },
      questions: [
        {
          question_number: 1,
          source_id: 'Q001',
          question_type: 'MULTIPLE_CHOICE',
          statement:
            'No Regime Geral de Previdência Social, o salário-família é devido ao segurado de baixa renda que preencha os requisitos legais.',
          complementary_content: null,
          page_reference: 'p. 1',
          has_images: false,
          image_notes: null,
          options: [
            { key: 'A', text: 'Somente ao segurado facultativo.' },
            { key: 'B', text: 'Ao segurado empregado, doméstico e trabalhador avulso.' },
            { key: 'C', text: 'Apenas ao contribuinte individual.' },
            { key: 'D', text: 'A todos os segurados independentemente de renda.' },
          ],
          official_answer: { status: 'DEFINED', value: 'B', notes: null },
          user_attempt: { answer_state: 'MISSING', selected_answer: null },
          weight: 1,
          void_custom_points: null,
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: [
              'Benefícios',
              'Benefícios em espécie',
              'Salário-família',
              'Requisitos para concessão',
            ],
            confidence: 'HIGH',
            notes: null,
          },
          comment: null,
          uncertainty: null,
        },
        {
          question_number: 2,
          source_id: 'Q002',
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Assinale a alternativa correta acerca dos atos administrativos.',
          complementary_content: null,
          page_reference: 'p. 2',
          has_images: false,
          image_notes: null,
          options: [
            { key: 'A', text: 'Presunção de legitimidade absoluta.' },
            { key: 'B', text: 'Autoexecutoriedade presente em todos os atos.' },
            { key: 'C', text: 'Imperatividade vinculada ao poder de império.' },
            { key: 'D', text: 'Tipicidade facultativa.' },
          ],
          official_answer: { status: 'VOID', value: null, notes: 'Anulada pela banca.' },
          user_attempt: { answer_state: 'MISSING', selected_answer: null },
          weight: 1,
          void_custom_points: null,
          classification: {
            subject: 'Direito Administrativo',
            topic_path: ['Atos Administrativos'],
            confidence: 'HIGH',
            notes: null,
          },
          comment: null,
          uncertainty: null,
        },
        {
          question_number: 3,
          source_id: 'Q003',
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Questão com gabarito preliminar ainda pendente de publicação oficial.',
          complementary_content: null,
          page_reference: 'p. 3',
          has_images: false,
          image_notes: null,
          options: [
            { key: 'A', text: 'Alternativa A' },
            { key: 'B', text: 'Alternativa B' },
            { key: 'C', text: 'Alternativa C' },
            { key: 'D', text: 'Alternativa D' },
          ],
          official_answer: {
            status: 'MISSING',
            value: null,
            notes: 'Gabarito ainda não divulgado.',
          },
          user_attempt: { answer_state: 'MISSING', selected_answer: null },
          weight: 1,
          void_custom_points: null,
          classification: {
            subject: null,
            topic_path: [],
            confidence: 'UNIDENTIFIED',
            notes: 'Classificação pendente de revisão manual.',
          },
          comment: null,
          uncertainty: null,
        },
      ],
    },
  },
  {
    id: 'true-false-cebraspe',
    title: 'Certo ou Errado (Modelo Cebraspe com Penalização)',
    description:
      'Exemplo válido de prova Certo/Errado com regra +1 / -1 / 0 e resposta do candidato separada do gabarito oficial.',
    valid: true,
    payload: {
      schema_version: IMPORT_SCHEMA_VERSION,
      prompt_version: MASTER_PROMPT_VERSION,
      source: {
        origin: 'PDF_PROVA_OFICIAL',
        exam_code: 'INSS-2022-CEBRASPE',
        source_reference: 'Caderno Branco',
        extraction_notes: null,
      },
      exam: {
        title: 'INSS 2022 — Técnico do Seguro Social (Amostra)',
        contest: 'Concurso INSS 2022',
        institution: 'INSS',
        board: 'Cebraspe',
        year: 2022,
        taken_at: '2022-11-27',
        origin_type: 'PAST_EXAM',
        evaluation_mode: 'TRUE_FALSE',
        expected_question_count: 2,
        description: 'Amostra no formato Certo ou Errado.',
        scoring_rule: {
          points_per_correct: 1,
          points_per_wrong: -1,
          points_per_blank: 0,
          void_policy: 'EXCLUDE_FROM_TOTAL',
          allow_negative_score: true,
        },
      },
      questions: [
        {
          question_number: 1,
          source_id: 'Q001',
          question_type: 'TRUE_FALSE',
          statement: 'A seguridade social compreende saúde, previdência e assistência social.',
          complementary_content: null,
          page_reference: 'p. 1',
          has_images: false,
          image_notes: null,
          options: [
            { key: 'TRUE', text: 'Certo' },
            { key: 'FALSE', text: 'Errado' },
          ],
          official_answer: { status: 'DEFINED', value: 'TRUE', notes: null },
          user_attempt: { answer_state: 'MISSING', selected_answer: null },
          weight: 1,
          void_custom_points: null,
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Custeio', 'Contribuições previdenciárias'],
            confidence: 'HIGH',
            notes: null,
          },
          comment: null,
          uncertainty: null,
        },
        {
          question_number: 2,
          source_id: 'Q002',
          question_type: 'TRUE_FALSE',
          statement: 'O segurado facultativo é obrigado a contribuir mensalmente.',
          complementary_content: null,
          page_reference: 'p. 1',
          has_images: false,
          image_notes: null,
          options: [
            { key: 'TRUE', text: 'Certo' },
            { key: 'FALSE', text: 'Errado' },
          ],
          official_answer: { status: 'DEFINED', value: 'FALSE', notes: null },
          user_attempt: { answer_state: 'BLANK', selected_answer: null },
          weight: 1,
          void_custom_points: null,
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Segurados', 'Segurado facultativo'],
            confidence: 'MEDIUM',
            notes: 'Confirmar subassunto no edital.',
          },
          comment: null,
          uncertainty: null,
        },
      ],
    },
  },
  {
    id: 'invalid-sample',
    title: 'Exemplo Inválido (Erros Bloqueantes)',
    description:
      'Demonstra erros impeditivos detectados pelo backend: numeração duplicada e gabarito incompatível com as alternativas.',
    valid: false,
    payload: {
      schema_version: IMPORT_SCHEMA_VERSION,
      exam: {
        title: 'Prova Inválida de Demonstração',
        origin_type: 'OWN_SIMULATED',
        evaluation_mode: 'MULTIPLE_CHOICE',
      },
      questions: [
        {
          question_number: 1,
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Questão com gabarito Z inexistente nas alternativas.',
          options: [
            { key: 'A', text: 'Opção A' },
            { key: 'B', text: 'Opção B' },
          ],
          official_answer: { status: 'DEFINED', value: 'Z' },
        },
        {
          question_number: 1,
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Questão com número duplicado (1).',
          options: [
            { key: 'A', text: 'Opção A' },
            { key: 'B', text: 'Opção B' },
          ],
          official_answer: { status: 'DEFINED', value: 'A' },
        },
      ],
    },
  },
];
