import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './auth';
import { exams } from './exams';

export const PROCESSING_JOB_STATUSES = [
  'UPLOADED',
  'EXTRACTING_PDF',
  'EXTRACTING_KEY',
  'READING_OMR',
  'CLASSIFYING',
  'READY_FOR_REVIEW',
  'COMMITTED',
  'FAILED',
] as const;

export type ProcessingJobStatus = (typeof PROCESSING_JOB_STATUSES)[number];

export const ANSWER_INPUT_MODES = ['OMR', 'TEXT', 'MANUAL'] as const;
export type AnswerInputMode = (typeof ANSWER_INPUT_MODES)[number];

export interface ProcessingStorageKeysJson {
  examPdfKey?: string | null;
  answerKeyPdfKey?: string | null;
  answerSheetKey?: string | null;
  examFileName?: string | null;
  answerKeyFileName?: string | null;
  answerSheetFileName?: string | null;
  examMimeType?: string | null;
  answerKeyMimeType?: string | null;
  answerSheetMimeType?: string | null;
  rawAnswersText?: string | null;
  answerKeyVersionType?: 'FINAL' | 'PROVISIONAL' | null;
  boardHint?: string | null;
  evaluationMode?: 'TRUE_FALSE' | 'SINGLE_CHOICE' | null;
  catalogExamId?: string | null;
  catalogBookletCode?: string | null;
  earlySubmittedAnswers?: Array<{
    n: number;
    status: 'ANSWERED' | 'BLANK' | 'NOT_PROVIDED';
    value: string | null;
  }> | null;
  answersSubmittedAtIso?: string | null;
  browserExtracted?: boolean | null;
}

export interface ExtractionContextSnippet {
  missing: number;
  after_question: number;
  excerpt: string;
}

export interface GapWindowJson {
  missing_numbers: number[];
  pages?: number[];
  text_window: string;
}

export interface GapRecoveryWindowDebugJson {
  missing_numbers: number[];
  text_window_chars: number;
  recovered_numbers: number[];
  error?: string;
}

export interface GapRecoveryDebugJson {
  windows_sent: number;
  status?: 'NO_SOURCE' | 'NOT_CONFIGURED' | 'QUOTA_BLOCKED' | 'ATTEMPTED';
  window_details: GapRecoveryWindowDebugJson[];
}

export type StepKey = 'EXTRACT_EXAM' | 'EXTRACT_KEY' | 'EXTRACT_ANSWERS' | 'CLASSIFY';
export type StepStatus = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';

export interface StepSubstepJson {
  label: string;
  status: 'RUNNING' | 'COMPLETED' | 'FAILED';
}

export interface StepProgressJson {
  status: StepStatus;
  summary?: string | null;
  current_detail?: string | null;
  substeps: StepSubstepJson[];
}

export interface ExtractionDiagnosticsJson {
  stage:
    | 'OCR_API'
    | 'PDF_READ'
    | 'BOARD_DETECTION'
    | 'QUESTION_PARSING'
    | 'INCOMPLETE_EXTRACTION'
    | string;
  ocr_applied: boolean;
  ocr_provider: string | null;
  ocr_fallback_used?: string | null;
  pages_total: number;
  chars_before_ocr: number;
  chars_after_ocr: number;
  detected_board: string;
  chunks_summary: string;
  text_sample: string;
  reason: string;
  extracted_count?: number;
  expected_total?: number;
  recovered_by_ai_count?: number;
  missing_question_numbers?: number[];
  context_snippets?: ExtractionContextSnippet[];
  gap_recovery_warnings?: string[];
  gap_recovery_debug?: GapRecoveryDebugJson;
  fallback_model_used?: string | null;
}

export interface ProcessingProgressJson {
  stage: ProcessingJobStatus;
  completedSteps: string[];
  steps?: Partial<Record<StepKey, StepProgressJson>>;
  batchesTotal?: number;
  batchesDone?: number;
  ocrApplied?: boolean;
  ocrPage?: number;
  ocrTotalPages?: number;
  diagnostics?: ExtractionDiagnosticsJson | null;
  message?: string | null;
  classifierProvider?: string | null;
  classifierModel?: string | null;
  classifiedCount?: number | null;
  classifierError?: string | null;
  detectedBooklets?: Record<string, Array<{ n: number; answer: string }>> | null;
  selectedBooklet?: string | null;
  executionPath?: 'CATALOG_REUSE' | 'BROWSER' | 'SERVER' | 'HYBRID_HANDOFF' | null;
  handoffReason?: string | null;
  attemptEpoch?: number | null;
  earlyMetadata?: {
    questionCount: number;
    evaluationMode: 'TRUE_FALSE' | 'SINGLE_CHOICE';
    board?: string | null;
    title?: string | null;
    bookletCode?: string | null;
  } | null;
  scoringRuleProvenance?: {
    source: 'EXAM_INSTRUCTIONS' | 'BOARD_DB' | 'AI_INFERRED' | 'DEFAULT_FALLBACK';
    scope: string;
    version: number;
    evidence: string | null;
    verified: boolean;
    needsConfirmation: boolean;
  } | null;
  scorePreview?: {
    isPartial: boolean;
    pendingReviewCount: number;
    netScore: number;
    maxPossibleScore: number;
    correctCount: number;
    incorrectCount: number;
    blankCount: number;
    voidCount: number;
    pendingCount: number;
    overallAccuracyPct: number | null;
    answeredPrecisionPct: number | null;
    engineVersion: string;
  } | null;
  doubtItems?: Array<{
    id: string;
    questionNumber: number | null;
    kind: string;
    reason: string;
    excerpt: string | null;
    suggestedValue: string | null;
    validOptions?: string[];
    resolved: boolean;
    resolvedBy?: 'AUTO' | 'AI_VERIFIED' | 'HUMAN' | null;
    requiresHumanReview: boolean;
  }> | null;
  errorCode?: string | null;
  classificationState?: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'PAUSED' | 'SKIPPED' | null;
  latency?: Record<string, unknown> | null;
}

export interface OmrCropReferenceJson {
  questionNumber: number;
  reason: 'UNREADABLE' | 'DIVERGENT' | 'DOUBLE_MARK';
  confidence?: number | null;
  highlightCheck?: string | null;
  imageDataUrl?: string | null;
  storageKey?: string | null;
}

export const processingJobs = pgTable(
  'processing_jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    examId: uuid('exam_id').references(() => exams.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('UPLOADED'),
    answerInputMode: text('answer_input_mode').notNull().default('MANUAL'),
    examFileSha256: text('exam_file_sha256'),
    keyFileSha256: text('key_file_sha256'),
    reusedExamSource: boolean('reused_exam_source').notNull().default(false),
    storageKeysJson: jsonb('storage_keys_json')
      .$type<ProcessingStorageKeysJson>()
      .notNull()
      .default({}),
    progressJson: jsonb('progress_json')
      .$type<ProcessingProgressJson>()
      .notNull()
      .default({ stage: 'UPLOADED', completedSteps: [] }),
    draftPayloadJson: jsonb('draft_payload_json').$type<Record<string, unknown> | null>(),
    omrCropsJson: jsonb('omr_crops_json').$type<OmrCropReferenceJson[]>().notNull().default([]),
    warningsJson: jsonb('warnings_json').$type<string[]>().notNull().default([]),
    errorLog: text('error_log'),
    retryCount: integer('retry_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'processing_jobs_status_check',
      sql`${table.status} IN ('UPLOADED', 'EXTRACTING_PDF', 'EXTRACTING_KEY', 'READING_OMR', 'CLASSIFYING', 'READY_FOR_REVIEW', 'COMMITTED', 'FAILED')`,
    ),
    check(
      'processing_jobs_answer_mode_check',
      sql`${table.answerInputMode} IN ('OMR', 'TEXT', 'MANUAL')`,
    ),
    check('processing_jobs_retry_non_negative_check', sql`${table.retryCount} >= 0`),
    index('processing_jobs_user_created_idx').on(table.userId, table.createdAt),
    index('processing_jobs_user_created_desc_idx').on(table.userId, table.createdAt.desc()),
    index('processing_jobs_user_status_idx').on(table.userId, table.status),
    index('processing_jobs_exam_sha_idx').on(table.examFileSha256),
  ],
);

/**
 * Catalogo taxonomico canonico global (separado de subjects/topic_nodes privados por usuario).
 */
export const canonicalSubjects = pgTable(
  'canonical_subjects',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    normalizedName: text('normalized_name').notNull().unique(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('canonical_subjects_normalized_idx').on(table.normalizedName)],
);

export const canonicalTopicNodes = pgTable(
  'canonical_topic_nodes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    subjectId: uuid('subject_id')
      .notNull()
      .references(() => canonicalSubjects.id, { onDelete: 'cascade' }),
    parentId: uuid('parent_id').references((): AnyPgColumn => canonicalTopicNodes.id, {
      onDelete: 'cascade',
    }),
    name: text('name').notNull(),
    normalizedName: text('normalized_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('canonical_topic_nodes_unique_path')
      .on(table.subjectId, table.parentId, table.normalizedName)
      .nullsNotDistinct(),
    index('canonical_topic_nodes_subject_idx').on(table.subjectId, table.parentId),
  ],
);

export const taxonomySuggestions = pgTable(
  'taxonomy_suggestions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => processingJobs.id, { onDelete: 'cascade' }),
    questionNumber: integer('question_number').notNull(),
    suggestedSubject: text('suggested_subject').notNull(),
    suggestedPathJson: jsonb('suggested_path_json').$type<string[]>().notNull().default([]),
    confidence: text('confidence').notNull().default('MEDIUM'),
    status: text('status').notNull().default('PENDING'),
    targetCanonicalNodeId: uuid('target_canonical_node_id').references(
      () => canonicalTopicNodes.id,
      { onDelete: 'set null' },
    ),
    rejectionReason: text('rejection_reason'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'taxonomy_suggestions_confidence_check',
      sql`${table.confidence} IN ('HIGH', 'MEDIUM', 'LOW')`,
    ),
    check(
      'taxonomy_suggestions_status_check',
      sql`${table.status} IN ('PENDING', 'APPROVED', 'MERGED', 'REJECTED')`,
    ),
    index('taxonomy_suggestions_job_idx').on(table.jobId, table.questionNumber),
    index('taxonomy_suggestions_status_idx').on(table.status),
    index('taxonomy_suggestions_status_created_desc_idx').on(table.status, table.createdAt.desc()),
  ],
);

export type ProcessingJobRecord = typeof processingJobs.$inferSelect;
export type NewProcessingJobRecord = typeof processingJobs.$inferInsert;
export type CanonicalSubjectRecord = typeof canonicalSubjects.$inferSelect;
export type CanonicalTopicNodeRecord = typeof canonicalTopicNodes.$inferSelect;
export type TaxonomySuggestionRecord = typeof taxonomySuggestions.$inferSelect;
