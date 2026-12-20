import { z } from 'zod';
import { MAX_TAXONOMY_DEPTH } from '@/modules/taxonomy/normalize';

export const IMPORT_SCHEMA_VERSION = '1.0' as const;
export const SUPPORTED_SCHEMA_VERSIONS = ['1.0'] as const;
export const MASTER_PROMPT_VERSION = '1.0.0' as const;

export const MAX_IMPORT_PAYLOAD_BYTES = 2 * 1024 * 1024; // 2 MB (AGENTS.md §11)
export const MAX_QUESTIONS_PER_BATCH = 300; // NFR-007 / AGENTS.md §11
export const MAX_TOPIC_PATH_DEPTH = MAX_TAXONOMY_DEPTH; // 20 niveis
export const MAX_OPTIONS_PER_QUESTION = 10;

export const EXAM_ORIGIN_TYPES = [
  'OFFICIAL_CONTEST',
  'OWN_SIMULATED',
  'THIRD_PARTY_SIMULATED',
  'PAST_EXAM',
  'CUSTOM_EXAM',
] as const;

export const EVALUATION_MODES = ['MULTIPLE_CHOICE', 'TRUE_FALSE', 'MIXED'] as const;

export const VOID_POLICIES = ['EXCLUDE_FROM_TOTAL', 'AWARD_ALL', 'CUSTOM_POINTS'] as const;

export const QUESTION_TYPES = ['MULTIPLE_CHOICE', 'TRUE_FALSE'] as const;

export const OFFICIAL_ANSWER_STATUSES = ['DEFINED', 'MISSING', 'VOID', 'REVIEW_REQUIRED'] as const;

export const USER_ANSWER_STATES = ['ANSWERED', 'BLANK', 'MISSING'] as const;

export const CLASSIFICATION_CONFIDENCES = ['HIGH', 'MEDIUM', 'LOW', 'UNIDENTIFIED'] as const;

export const importSourceSchema = z
  .object({
    origin: z.string().trim().min(1).max(120).optional().nullable(),
    exam_code: z.string().trim().min(1).max(120).optional().nullable(),
    source_reference: z.string().trim().min(1).max(240).optional().nullable(),
    extraction_notes: z.string().trim().max(1000).optional().nullable(),
  })
  .strict();

export const importScoringRuleSchema = z
  .object({
    points_per_correct: z.number().finite().min(0).max(1000).default(1),
    points_per_wrong: z.number().finite().min(-1000).max(0).default(0),
    points_per_blank: z.number().finite().min(-1000).max(1000).default(0),
    void_policy: z.enum(VOID_POLICIES).default('EXCLUDE_FROM_TOTAL'),
    allow_negative_score: z.boolean().default(true),
  })
  .strict();

export const importExamMetadataSchema = z
  .object({
    title: z.string().trim().min(2, 'O título da prova deve ter pelo menos 2 caracteres.').max(200),
    contest: z.string().trim().max(160).optional().nullable(),
    institution: z.string().trim().max(160).optional().nullable(),
    board: z.string().trim().max(120).optional().nullable(),
    year: z.number().int().min(1980).max(2100).optional().nullable(),
    taken_at: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'A data deve estar no formato YYYY-MM-DD.')
      .optional()
      .nullable(),
    origin_type: z.enum(EXAM_ORIGIN_TYPES).default('PAST_EXAM'),
    evaluation_mode: z.enum(EVALUATION_MODES).default('MULTIPLE_CHOICE'),
    expected_question_count: z
      .number()
      .int()
      .min(1)
      .max(MAX_QUESTIONS_PER_BATCH)
      .optional()
      .nullable(),
    description: z.string().trim().max(2000).optional().nullable(),
    scoring_rule: importScoringRuleSchema.optional(),
  })
  .strict();

export const importQuestionOptionSchema = z
  .object({
    key: z.string().trim().min(1).max(16),
    text: z.string().trim().max(4000).nullable().optional(),
  })
  .strict();

export const importOfficialAnswerSchema = z
  .object({
    status: z.enum(OFFICIAL_ANSWER_STATUSES),
    value: z.string().trim().min(1).max(16).nullable().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

export const importUserAttemptSchema = z
  .object({
    answer_state: z.enum(USER_ANSWER_STATES).default('MISSING'),
    selected_answer: z.string().trim().min(1).max(16).nullable().optional(),
  })
  .strict();

export const importClassificationSchema = z
  .object({
    subject: z.string().trim().min(1).max(120).nullable().optional(),
    topic_path: z
      .array(z.string().trim().min(1).max(120))
      .max(
        MAX_TOPIC_PATH_DEPTH,
        `Caminho taxonômico excede o limite de ${MAX_TOPIC_PATH_DEPTH} níveis.`,
      )
      .default([]),
    confidence: z.enum(CLASSIFICATION_CONFIDENCES).default('HIGH'),
    notes: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

export const importQuestionSchema = z
  .object({
    question_number: z.number().int().min(1).max(10_000),
    source_id: z.string().trim().min(1).max(80).optional().nullable(),
    question_type: z.enum(QUESTION_TYPES),
    statement: z.string().trim().min(1, 'O enunciado da questão é obrigatório.').max(15_000),
    complementary_content: z.string().trim().max(10_000).nullable().optional(),
    page_reference: z.string().trim().max(60).nullable().optional(),
    has_images: z.boolean().default(false),
    image_notes: z.string().trim().max(500).nullable().optional(),
    options: z
      .array(importQuestionOptionSchema)
      .max(MAX_OPTIONS_PER_QUESTION)
      .nullable()
      .optional(),
    official_answer: importOfficialAnswerSchema,
    user_attempt: importUserAttemptSchema.optional(),
    weight: z.number().finite().positive().max(1000).default(1),
    void_custom_points: z.number().finite().min(0).max(1000).nullable().optional(),
    classification: importClassificationSchema.optional().nullable(),
    comment: z.string().trim().max(5000).nullable().optional(),
    uncertainty: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

export const examImportPayloadSchema = z
  .object({
    schema_version: z.literal(IMPORT_SCHEMA_VERSION),
    prompt_version: z.string().trim().max(40).optional().nullable(),
    source: importSourceSchema.optional().nullable(),
    exam: importExamMetadataSchema,
    questions: z
      .array(importQuestionSchema)
      .min(1, 'O documento JSON deve conter pelo menos 1 questão.')
      .max(
        MAX_QUESTIONS_PER_BATCH,
        `O lote excede o limite máximo de ${MAX_QUESTIONS_PER_BATCH} questões por importação.`,
      ),
  })
  .strict();

export type ExamImportPayload = z.infer<typeof examImportPayloadSchema>;
export type ImportQuestionInput = z.infer<typeof importQuestionSchema>;
export type ImportExamMetadataInput = z.infer<typeof importExamMetadataSchema>;

export type ValidationSeverity = 'ERROR' | 'WARNING' | 'INFO';

export interface ImportValidationIssue {
  code: string;
  layer: number;
  severity: ValidationSeverity;
  questionNumber: number | null;
  fieldPath: string;
  message: string;
  resolutionHint: string;
}

export const categoryResolutionItemSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('MAP_EXISTING'),
    subjectId: z.string().uuid('ID de matéria inválido.'),
    topicNodeId: z.string().uuid('ID de assunto inválido.').nullable().optional(),
  }),
  z.object({
    action: z.literal('CREATE_CATEGORY'),
  }),
  z.object({
    action: z.literal('LEAVE_UNCLASSIFIED'),
  }),
]);

export type CategoryResolutionItem = z.infer<typeof categoryResolutionItemSchema>;

export const commitImportRequestSchema = z.object({
  previewBatchId: z.string().uuid('ID do lote de pré-visualização inválido.'),
  categoryResolutions: z.record(z.string(), categoryResolutionItemSchema).default({}),
  allowWarnings: z.boolean().default(false),
  overrideDuplicateHash: z.boolean().default(false),
  examOverrides: z
    .object({
      title: z.string().trim().min(2).max(200).optional(),
      contest: z.string().trim().max(160).nullable().optional(),
      board: z.string().trim().max(120).nullable().optional(),
      taken_at: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, 'A data deve estar no formato YYYY-MM-DD.')
        .optional(),
    })
    .optional(),
});

export type CommitImportRequest = z.infer<typeof commitImportRequestSchema>;
