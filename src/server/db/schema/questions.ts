import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './auth';
import { exams } from './exams';
import { importBatches } from './imports';
import { subjects, topicNodes } from './taxonomy';

export interface QuestionOptionItem {
  key: string;
  text: string | null;
}

export const examQuestions = pgTable(
  'exam_questions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    examId: uuid('exam_id')
      .notNull()
      .references(() => exams.id, { onDelete: 'cascade' }),
    questionNumber: integer('question_number').notNull(),
    questionType: text('question_type').notNull(),
    statement: text('statement'),
    optionsJson: jsonb('options_json').$type<QuestionOptionItem[] | null>(),
    answerState: text('answer_state').notNull(),
    selectedAnswer: text('selected_answer'),
    officialAnswer: text('official_answer'),
    isVoid: boolean('is_void').notNull().default(false),
    voidCustomPoints: numeric('void_custom_points', { precision: 8, scale: 4 }),
    weight: numeric('weight', { precision: 8, scale: 4 }).notNull().default('1.0000'),
    additionalInfo: jsonb('additional_info'),
    needsReview: boolean('needs_review').notNull().default(false),
    reviewReason: text('review_reason'),
    dataSource: text('data_source').notNull().default('MANUAL_ENTRY'),
    importBatchId: uuid('import_batch_id').references(() => importBatches.id, {
      onDelete: 'set null',
    }),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('exam_questions_exam_number_unique').on(table.examId, table.questionNumber),
    check('exam_questions_number_positive_check', sql`${table.questionNumber} > 0`),
    check(
      'exam_questions_type_check',
      sql`${table.questionType} IN ('MULTIPLE_CHOICE', 'TRUE_FALSE')`,
    ),
    check(
      'exam_questions_answer_state_check',
      sql`${table.answerState} IN ('ANSWERED', 'BLANK', 'MISSING')`,
    ),
    check(
      'exam_questions_answer_consistency_check',
      sql`(${table.answerState} = 'ANSWERED' AND ${table.selectedAnswer} IS NOT NULL) OR (${table.answerState} IN ('BLANK', 'MISSING') AND ${table.selectedAnswer} IS NULL)`,
    ),
    check('exam_questions_weight_positive_check', sql`${table.weight} > 0`),
    check(
      'exam_questions_data_source_check',
      sql`${table.dataSource} IN ('JSON_IMPORT', 'MANUAL_ENTRY', 'MANUAL_EDIT')`,
    ),
    index('exam_questions_user_exam_idx').on(table.userId, table.examId),
    index('exam_questions_user_exam_number_idx').on(
      table.userId,
      table.examId,
      table.questionNumber,
    ),
  ],
);

export const questionClassifications = pgTable(
  'question_classifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    examQuestionId: uuid('exam_question_id')
      .notNull()
      .references(() => examQuestions.id, { onDelete: 'cascade' }),
    subjectId: uuid('subject_id')
      .notNull()
      .references(() => subjects.id, { onDelete: 'restrict' }),
    topicNodeId: uuid('topic_node_id').references(() => topicNodes.id, {
      onDelete: 'restrict',
    }),
    isPrimary: boolean('is_primary').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('question_classifications_primary_unique_idx')
      .on(table.examQuestionId)
      .where(sql`${table.isPrimary} = true`),
    unique('question_classifications_exact_unique')
      .on(table.examQuestionId, table.subjectId, table.topicNodeId)
      .nullsNotDistinct(),
    index('question_classifications_analytics_idx').on(
      table.userId,
      table.subjectId,
      table.topicNodeId,
      table.examQuestionId,
    ),
    index('question_classifications_user_primary_q_idx').on(
      table.userId,
      table.isPrimary,
      table.examQuestionId,
    ),
  ],
);

export const importItems = pgTable(
  'import_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => importBatches.id, { onDelete: 'cascade' }),
    questionNumber: integer('question_number').notNull(),
    validationStatus: text('validation_status').notNull(),
    validationMessages: jsonb('validation_messages'),
    rawSubjectName: text('raw_subject_name'),
    rawTopicPath: jsonb('raw_topic_path').$type<string[] | null>(),
    resolvedSubjectId: uuid('resolved_subject_id'),
    resolvedTopicNodeId: uuid('resolved_topic_node_id'),
    resolutionAction: text('resolution_action').notNull().default('UNCLASSIFIED'),
    examQuestionId: uuid('exam_question_id').references(() => examQuestions.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [
    check(
      'import_items_validation_status_check',
      sql`${table.validationStatus} IN ('VALID', 'WARNING', 'ERROR')`,
    ),
    check(
      'import_items_resolution_action_check',
      sql`${table.resolutionAction} IN ('MATCHED', 'MAPPED_EXISTING', 'CREATED_NEW', 'UNCLASSIFIED')`,
    ),
    index('import_items_batch_id_idx').on(table.batchId),
  ],
);

export type ExamQuestionRecord = typeof examQuestions.$inferSelect;
export type NewExamQuestionRecord = typeof examQuestions.$inferInsert;
