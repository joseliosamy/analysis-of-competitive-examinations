import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './auth';
import { exams } from './exams';
import { importBatches } from './imports';
import { examQuestions } from './questions';

export const EXTENDED_QUESTION_TYPES = [
  'TRUE_FALSE',
  'SINGLE_CHOICE',
  'MULTIPLE_SELECT',
  'NUMERIC',
  'DISCURSIVE',
  'MATCHING',
  'ORDERING',
  'FILL_IN',
  'OTHER',
] as const;

export type ExtendedQuestionType = (typeof EXTENDED_QUESTION_TYPES)[number];

export const qbSourceDocuments = pgTable(
  'qb_source_documents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    examId: uuid('exam_id').references(() => exams.id, { onDelete: 'set null' }),
    docKey: text('doc_key').notNull(),
    docType: text('doc_type').notNull().default('OTHER'),
    fileName: text('file_name').notNull(),
    fileSha256: text('file_sha256'),
    pageCount: integer('page_count'),
    storageRef: text('storage_ref'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'qb_source_documents_type_check',
      sql`${table.docType} IN ('BOOKLET', 'OFFICIAL_KEY', 'USER_ANSWERS', 'OTHER')`,
    ),
    index('qb_source_documents_user_exam_idx').on(table.userId, table.examId),
    index('qb_source_documents_exam_idx').on(table.examId),
    index('qb_source_documents_file_sha_idx').on(table.fileSha256),
  ],
);

export const qbBooklets = pgTable(
  'qb_booklets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    examId: uuid('exam_id')
      .notNull()
      .references(() => exams.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    label: text('label').notNull(),
    color: text('color'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('qb_booklets_exam_code_unique').on(table.examId, table.code),
    index('qb_booklets_user_exam_idx').on(table.userId, table.examId),
  ],
);

export const qbMaterials = pgTable(
  'qb_materials',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    examId: uuid('exam_id').references(() => exams.id, { onDelete: 'set null' }),
    materialKey: text('material_key').notNull(),
    materialType: text('material_type').notNull().default('TEXT'),
    title: text('title'),
    content: text('content').notNull(),
    contentHash: text('content_hash').notNull(),
    sourceDocumentId: uuid('source_document_id').references(() => qbSourceDocuments.id, {
      onDelete: 'set null',
    }),
    pageRange: text('page_range'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'qb_materials_type_check',
      sql`${table.materialType} IN ('TEXT', 'HYPOTHETICAL', 'INSTRUCTION', 'TABLE', 'IMAGE_REF', 'FORMULA', 'OTHER')`,
    ),
    index('qb_materials_user_hash_idx').on(table.userId, table.contentHash),
    index('qb_materials_user_exam_idx').on(table.userId, table.examId),
  ],
);

/**
 * Entidade canonica reutilizavel do futuro Banco de Questoes.
 * Desacoplada da prova especifica e das tentativas pessoais do usuario.
 */
export const qbQuestions = pgTable(
  'qb_questions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    publicId: integer('public_id')
      .generatedByDefaultAsIdentity({ startWith: 100001 })
      .notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    questionType: text('question_type').notNull(),
    statement: text('statement').notNull(),
    optionsJson: jsonb('options_json'),
    complementaryJson: jsonb('complementary_json'),
    board: text('board'),
    institution: text('institution'),
    contestName: text('contest_name'),
    positionName: text('position_name'),
    examYear: integer('exam_year'),
    isOutdated: boolean('is_outdated').notNull().default(false),
    difficultyLevel: text('difficulty_level'),
    aiCommentary: text('ai_commentary'),
    contentHash: text('content_hash').notNull(),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'qb_questions_type_check',
      sql`${table.questionType} IN ('TRUE_FALSE', 'SINGLE_CHOICE', 'MULTIPLE_SELECT', 'NUMERIC', 'DISCURSIVE', 'MATCHING', 'ORDERING', 'FILL_IN', 'OTHER')`,
    ),
    check(
      'qb_questions_difficulty_check',
      sql`${table.difficultyLevel} IS NULL OR ${table.difficultyLevel} IN ('VERY_EASY', 'EASY', 'MEDIUM', 'HARD', 'VERY_HARD')`,
    ),
    unique('qb_questions_public_id_unique').on(table.publicId),
    index('qb_questions_user_hash_idx').on(table.userId, table.contentHash),
    index('qb_questions_filter_idx').on(
      table.userId,
      table.board,
      table.examYear,
      table.questionType,
    ),
    index('qb_questions_global_filter_idx').on(table.board, table.examYear, table.questionType),
    index('qb_questions_content_hash_idx').on(table.contentHash),
    index('qb_questions_difficulty_idx').on(table.difficultyLevel),
    index('qb_questions_outdated_idx').on(table.isOutdated),
  ],
);

export const qbQuestionMaterials = pgTable(
  'qb_question_materials',
  {
    questionId: uuid('question_id')
      .notNull()
      .references(() => qbQuestions.id, { onDelete: 'cascade' }),
    materialId: uuid('material_id')
      .notNull()
      .references(() => qbMaterials.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [
    primaryKey({
      name: 'qb_question_materials_pk',
      columns: [table.questionId, table.materialId],
    }),
  ],
);

export const qbQuestionOccurrences = pgTable(
  'qb_question_occurrences',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    questionId: uuid('question_id')
      .notNull()
      .references(() => qbQuestions.id, { onDelete: 'cascade' }),
    examId: uuid('exam_id')
      .notNull()
      .references(() => exams.id, { onDelete: 'cascade' }),
    bookletId: uuid('booklet_id').references(() => qbBooklets.id, { onDelete: 'set null' }),
    sourceDocumentId: uuid('source_document_id').references(() => qbSourceDocuments.id, {
      onDelete: 'set null',
    }),
    legacyExamQuestionId: uuid('legacy_exam_question_id').references(() => examQuestions.id, {
      onDelete: 'set null',
    }),
    importBatchId: uuid('import_batch_id').references(() => importBatches.id, {
      onDelete: 'set null',
    }),
    questionNumber: integer('question_number').notNull(),
    pageReference: text('page_reference'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('qb_question_occurrences_number_positive_check', sql`${table.questionNumber} > 0`),
    index('qb_question_occurrences_exam_idx').on(table.userId, table.examId, table.questionNumber),
    index('qb_question_occurrences_exam_number_idx').on(table.examId, table.questionNumber),
    index('qb_question_occurrences_question_idx').on(table.userId, table.questionId),
    index('qb_question_occurrences_question_only_idx').on(table.questionId),
    index('qb_question_occurrences_legacy_q_idx').on(table.legacyExamQuestionId),
  ],
);

export const qbAnswerKeyVersions = pgTable(
  'qb_answer_key_versions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    examId: uuid('exam_id')
      .notNull()
      .references(() => exams.id, { onDelete: 'cascade' }),
    versionType: text('version_type').notNull().default('DEFINITIVE'),
    label: text('label').notNull(),
    publishedAt: date('published_at'),
    isCurrent: boolean('is_current').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'qb_answer_key_versions_type_check',
      sql`${table.versionType} IN ('PRELIMINARY', 'DEFINITIVE', 'RECTIFIED', 'FINAL')`,
    ),
    index('qb_answer_key_versions_exam_idx').on(table.userId, table.examId, table.isCurrent),
    index('qb_answer_key_versions_exam_current_idx').on(table.examId, table.isCurrent),
  ],
);

export const qbAnswerKeyItems = pgTable(
  'qb_answer_key_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    answerKeyVersionId: uuid('answer_key_version_id')
      .notNull()
      .references(() => qbAnswerKeyVersions.id, { onDelete: 'cascade' }),
    questionId: uuid('question_id')
      .notNull()
      .references(() => qbQuestions.id, { onDelete: 'cascade' }),
    acceptedAnswerJson: jsonb('accepted_answer_json'),
    isVoid: boolean('is_void').notNull().default(false),
    voidReason: text('void_reason'),
    notes: text('notes'),
  },
  (table) => [
    unique('qb_answer_key_items_version_question_unique').on(
      table.answerKeyVersionId,
      table.questionId,
    ),
    index('qb_answer_key_items_question_idx').on(table.questionId),
  ],
);

export const qbUserAttempts = pgTable(
  'qb_user_attempts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    examId: uuid('exam_id')
      .notNull()
      .references(() => exams.id, { onDelete: 'cascade' }),
    bookletId: uuid('booklet_id').references(() => qbBooklets.id, { onDelete: 'set null' }),
    answerKeyVersionId: uuid('answer_key_version_id').references(() => qbAnswerKeyVersions.id, {
      onDelete: 'set null',
    }),
    status: text('status').notNull().default('IN_PROGRESS'),
    netScore: numeric('net_score', { precision: 10, scale: 4 }),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    check(
      'qb_user_attempts_status_check',
      sql`${table.status} IN ('IN_PROGRESS', 'COMPLETED', 'ARCHIVED')`,
    ),
    index('qb_user_attempts_user_exam_idx').on(table.userId, table.examId),
    index('qb_user_attempts_user_started_desc_idx').on(table.userId, table.startedAt.desc()),
  ],
);

export const qbUserAttemptAnswers = pgTable(
  'qb_user_attempt_answers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    attemptId: uuid('attempt_id')
      .notNull()
      .references(() => qbUserAttempts.id, { onDelete: 'cascade' }),
    questionId: uuid('question_id')
      .notNull()
      .references(() => qbQuestions.id, { onDelete: 'cascade' }),
    answerState: text('answer_state').notNull().default('MISSING'),
    responseJson: jsonb('response_json'),
    outcome: text('outcome'),
    awardedPoints: numeric('awarded_points', { precision: 10, scale: 4 }),
    answeredAt: timestamp('answered_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('qb_user_attempt_answers_unique').on(table.attemptId, table.questionId),
    check(
      'qb_user_attempt_answers_state_check',
      sql`${table.answerState} IN ('ANSWERED', 'BLANK', 'MISSING', 'ILLEGIBLE')`,
    ),
  ],
);

/**
 * Respostas individuais do usuario no Banco de Questoes compartilhado (/questoes).
 * Totalmente isolada de exam_questions/exams para nunca alterar notas de "Minhas Provas".
 */
export const userQuestionResponses = pgTable(
  'user_question_responses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    questionKey: text('question_key').notNull(),
    sourceQuestionId: uuid('source_question_id').references(() => examQuestions.id, {
      onDelete: 'set null',
    }),
    answerState: text('answer_state').notNull(),
    selectedAnswer: text('selected_answer'),
    outcome: text('outcome').notNull(),
    attemptsCount: integer('attempts_count').notNull().default(1),
    correctCount: integer('correct_count').notNull().default(0),
    incorrectCount: integer('incorrect_count').notNull().default(0),
    answeredAt: timestamp('answered_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('user_question_responses_user_key_unique').on(table.userId, table.questionKey),
    check('user_question_responses_state_check', sql`${table.answerState} IN ('ANSWERED', 'BLANK')`),
    check(
      'user_question_responses_outcome_check',
      sql`${table.outcome} IN ('CORRECT', 'INCORRECT', 'BLANK', 'VOID')`,
    ),
    index('user_question_responses_user_outcome_idx').on(table.userId, table.outcome),
    index('user_question_responses_user_updated_idx').on(table.userId, table.updatedAt),
    index('user_question_responses_question_key_idx').on(table.questionKey),
    index('user_question_responses_user_source_q_idx').on(table.userId, table.sourceQuestionId),
  ],
);

export type UserQuestionResponseRecord = typeof userQuestionResponses.$inferSelect;
export type NewUserQuestionResponseRecord = typeof userQuestionResponses.$inferInsert;
