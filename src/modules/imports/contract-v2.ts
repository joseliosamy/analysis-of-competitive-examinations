/**
 * @deprecated Contrato v2 paralelo legado mantido apenas para compatibilidade com testes antigos.
 * A unica fonte da verdade do contrato JSON v2.0 e `compactV2ImportSchema` em
 * `src/modules/imports/compact-v2-adapter.ts` (espelhado em `docs/contracts/exam-import-v2.schema.json`).
 */
import { z } from 'zod';
import {
  EXTENDED_QUESTION_TYPES,
  type ExtendedQuestionType,
} from '@/server/db/schema/question-bank';

export const IMPORT_SCHEMA_VERSION_V2 = '2.0' as const;

export const v2SourceDocumentSchema = z.object({
  doc_key: z.string().trim().min(1).max(80),
  doc_type: z.enum(['BOOKLET', 'OFFICIAL_KEY', 'USER_ANSWERS', 'OTHER']).default('OTHER'),
  file_name: z.string().trim().min(1).max(260),
  page_count: z.number().int().positive().nullable().optional(),
  storage_ref: z.string().trim().max(500).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

export const v2BookletSchema = z.object({
  code: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1).max(120),
  color: z.string().trim().max(40).nullable().optional(),
});

export const v2MaterialSchema = z.object({
  material_key: z.string().trim().min(1).max(80),
  material_type: z
    .enum(['TEXT', 'HYPOTHETICAL', 'INSTRUCTION', 'TABLE', 'IMAGE_REF', 'FORMULA', 'OTHER'])
    .default('TEXT'),
  title: z.string().trim().max(240).nullable().optional(),
  content: z.string().min(1),
  source_doc_key: z.string().trim().max(80).nullable().optional(),
  page_range: z.string().trim().max(80).nullable().optional(),
});

export const v2QuestionOptionSchema = z.object({
  key: z.string().trim().min(1).max(20),
  text: z.string().nullable().default(null),
});

export const v2OfficialAnswerSchema = z.object({
  status: z
    .enum(['CONFIRMED', 'PRELIMINARY', 'RECTIFIED', 'VOID', 'MISSING', 'REVIEW_REQUIRED'])
    .default('MISSING'),
  value: z.unknown().nullable().optional(),
  accepted_values: z.array(z.unknown()).optional(),
  numeric_tolerance: z.number().nonnegative().nullable().optional(),
  numeric_range: z
    .object({
      min: z.number(),
      max: z.number(),
    })
    .nullable()
    .optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

export const v2UserAnswerSchema = z.object({
  state: z.enum(['ANSWERED', 'BLANK', 'MISSING', 'ILLEGIBLE']).default('MISSING'),
  value: z.unknown().nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

export const v2ClassificationSchema = z.object({
  subject: z.string().trim().min(1).max(160),
  topic_path: z.array(z.string().trim().min(1).max(160)).max(20).default([]),
  confidence: z.enum(['HIGH', 'MEDIUM', 'LOW']).nullable().optional(),
  review_status: z.enum(['APPROVED', 'NEEDS_REVIEW', 'UNKNOWN']).default('APPROVED'),
});

export const v2QuestionSchema = z.object({
  question_number: z.number().int().positive(),
  booklet_code: z.string().trim().max(40).nullable().optional(),
  source_doc_key: z.string().trim().max(80).nullable().optional(),
  page: z.string().trim().max(40).nullable().optional(),
  question_type: z.enum(EXTENDED_QUESTION_TYPES),
  statement: z.string().min(1, 'O enunciado completo da questão é obrigatório.'),
  options: z.array(v2QuestionOptionSchema).default([]),
  material_refs: z.array(z.string().trim().min(1).max(80)).default([]),
  has_images: z.boolean().default(false),
  image_notes: z.string().trim().max(1000).nullable().optional(),
  weight: z.number().positive().default(1),
  void_custom_points: z.number().nullable().optional(),
  classification: v2ClassificationSchema.nullable().optional(),
  official_answer: v2OfficialAnswerSchema.default({ status: 'MISSING' }),
  user_answer: v2UserAnswerSchema.default({ state: 'MISSING' }),
});

export const v2AnswerKeyVersionSchema = z.object({
  version_type: z.enum(['PRELIMINARY', 'DEFINITIVE', 'RECTIFIED', 'FINAL']).default('DEFINITIVE'),
  label: z.string().trim().min(1).max(160),
  published_at: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  is_current: z.boolean().default(true),
  items: z
    .array(
      z.object({
        question_number: z.number().int().positive(),
        accepted_answer: z.unknown().nullable().optional(),
        is_void: z.boolean().default(false),
        void_reason: z.string().trim().max(500).nullable().optional(),
      }),
    )
    .default([]),
});

export const v2ImportPayloadSchema = z.object({
  schema_version: z.literal(IMPORT_SCHEMA_VERSION_V2),
  prompt_version: z.string().trim().max(40).nullable().optional(),
  exam: z.object({
    title: z.string().trim().min(2).max(200),
    institution: z.string().trim().max(160).nullable().optional(),
    contest: z.string().trim().max(200).nullable().optional(),
    edition: z.string().trim().max(80).nullable().optional(),
    board: z.string().trim().max(160).nullable().optional(),
    year: z.number().int().min(1980).max(2100).nullable().optional(),
    applied_at: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
    position: z.string().trim().max(160).nullable().optional(),
    evaluation_mode: z.enum(['TRUE_FALSE', 'MULTIPLE_CHOICE', 'MIXED']).default('MIXED'),
    scoring_rule: z
      .object({
        points_per_correct: z.number().nonnegative().default(1),
        points_per_wrong: z.number().default(0),
        points_per_blank: z.number().default(0),
        void_policy: z
          .enum(['EXCLUDE_FROM_TOTAL', 'AWARD_ALL', 'CUSTOM_POINTS'])
          .default('EXCLUDE_FROM_TOTAL'),
        allow_negative_score: z.boolean().default(true),
      })
      .default({
        points_per_correct: 1,
        points_per_wrong: 0,
        points_per_blank: 0,
        void_policy: 'EXCLUDE_FROM_TOTAL',
        allow_negative_score: true,
      }),
    booklets: z.array(v2BookletSchema).default([]),
  }),
  source_documents: z.array(v2SourceDocumentSchema).default([]),
  materials: z.array(v2MaterialSchema).default([]),
  questions: z.array(v2QuestionSchema).min(1).max(300),
  answer_keys: z.array(v2AnswerKeyVersionSchema).default([]),
});

export type V2ImportPayload = z.infer<typeof v2ImportPayloadSchema>;
export type V2QuestionItem = z.infer<typeof v2QuestionSchema>;
export type V2MaterialItem = z.infer<typeof v2MaterialSchema>;

export interface V2ValidationIssue {
  severity: 'ERROR' | 'WARNING' | 'INFO';
  code: string;
  path: string;
  message: string;
}

export function isObjectiveAutoGradableType(type: ExtendedQuestionType): boolean {
  return (
    type === 'TRUE_FALSE' ||
    type === 'SINGLE_CHOICE' ||
    type === 'MULTIPLE_SELECT' ||
    type === 'NUMERIC'
  );
}
