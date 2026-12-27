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
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { users } from './auth';
import { subjects } from './taxonomy';

export const scoringPresets = pgTable(
  'scoring_presets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    pointsPerCorrect: numeric('points_per_correct', { precision: 8, scale: 4 })
      .notNull()
      .default('1.0000'),
    pointsPerWrong: numeric('points_per_wrong', { precision: 8, scale: 4 })
      .notNull()
      .default('0.0000'),
    pointsPerBlank: numeric('points_per_blank', { precision: 8, scale: 4 })
      .notNull()
      .default('0.0000'),
    voidPolicy: text('void_policy').notNull().default('EXCLUDE_FROM_TOTAL'),
    allowNegativeScore: boolean('allow_negative_score').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('scoring_presets_points_correct_check', sql`${table.pointsPerCorrect} >= 0`),
    check(
      'scoring_presets_void_policy_check',
      sql`${table.voidPolicy} IN ('EXCLUDE_FROM_TOTAL', 'AWARD_ALL', 'CUSTOM_POINTS')`,
    ),
    index('scoring_presets_user_id_idx').on(table.userId),
  ],
);

export const exams = pgTable(
  'exams',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    contestName: text('contest_name'),
    board: text('board'),
    institution: text('institution'),
    examYear: integer('exam_year'),
    areaSlug: text('area_slug'),
    educationLevel: text('education_level'),
    degreeSlug: text('degree_slug'),
    sphere: text('sphere'),
    stateUf: varchar('state_uf', { length: 2 }),
    municipality: text('municipality'),
    examKey: text('exam_key').unique(),
    sourceUrl: text('source_url'),
    collectedAt: timestamp('collected_at', { withTimezone: true }),
    sourceHash: text('source_hash'),
    takenAt: date('taken_at').notNull(),
    description: text('description'),
    expectedQuestionCount: integer('expected_question_count'),
    originType: text('origin_type').notNull().default('OWN_SIMULATED'),
    evaluationMode: text('evaluation_mode').notNull().default('MULTIPLE_CHOICE'),
    pointsPerCorrect: numeric('points_per_correct', { precision: 8, scale: 4 })
      .notNull()
      .default('1.0000'),
    pointsPerWrong: numeric('points_per_wrong', { precision: 8, scale: 4 })
      .notNull()
      .default('0.0000'),
    pointsPerBlank: numeric('points_per_blank', { precision: 8, scale: 4 })
      .notNull()
      .default('0.0000'),
    voidPolicy: text('void_policy').notNull().default('EXCLUDE_FROM_TOTAL'),
    allowNegativeScore: boolean('allow_negative_score').notNull().default(true),
    status: text('status').notNull().default('DRAFT'),
    version: integer('version').notNull().default(1),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'exams_expected_count_check',
      sql`${table.expectedQuestionCount} IS NULL OR ${table.expectedQuestionCount} > 0`,
    ),
    check(
      'exams_exam_year_check',
      sql`${table.examYear} IS NULL OR (${table.examYear} >= 1980 AND ${table.examYear} <= 2100)`,
    ),
    check(
      'exams_origin_type_check',
      sql`${table.originType} IN ('OFFICIAL_CONTEST', 'OWN_SIMULATED', 'THIRD_PARTY_SIMULATED', 'PAST_EXAM', 'CUSTOM_EXAM')`,
    ),
    check(
      'exams_evaluation_mode_check',
      sql`${table.evaluationMode} IN ('MULTIPLE_CHOICE', 'TRUE_FALSE', 'MIXED')`,
    ),
    check('exams_points_correct_check', sql`${table.pointsPerCorrect} >= 0`),
    check(
      'exams_void_policy_check',
      sql`${table.voidPolicy} IN ('EXCLUDE_FROM_TOTAL', 'AWARD_ALL', 'CUSTOM_POINTS')`,
    ),
    check(
      'exams_status_check',
      sql`${table.status} IN ('DRAFT', 'INCOMPLETE', 'ANALYZED', 'CORRECTED')`,
    ),
    check(
      'exams_sphere_check',
      sql`${table.sphere} IS NULL OR ${table.sphere} IN ('FEDERAL', 'ESTADUAL', 'MUNICIPAL')`,
    ),
    index('exams_user_taken_at_idx').on(table.userId, table.takenAt),
    index('exams_user_archived_taken_idx').on(table.userId, table.archivedAt, table.takenAt),
    index('exams_user_board_contest_idx').on(table.userId, table.board, table.contestName),
    index('exams_user_created_desc_idx').on(table.userId, table.createdAt.desc()),
    index('exams_area_slug_idx').on(table.areaSlug),
    index('exams_education_level_idx').on(table.educationLevel),
    index('exams_sphere_state_uf_idx').on(table.sphere, table.stateUf),
  ],
);

export const examSubjectWeights = pgTable(
  'exam_subject_weights',
  {
    examId: uuid('exam_id')
      .notNull()
      .references(() => exams.id, { onDelete: 'cascade' }),
    subjectId: uuid('subject_id')
      .notNull()
      .references(() => subjects.id, { onDelete: 'restrict' }),
    weight: numeric('weight', { precision: 8, scale: 4 }).notNull().default('1.0000'),
  },
  (table) => [
    primaryKey({
      name: 'exam_subject_weights_pk',
      columns: [table.examId, table.subjectId],
    }),
    check('exam_subject_weights_positive_check', sql`${table.weight} > 0`),
  ],
);

export const examEvaluations = pgTable(
  'exam_evaluations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    examId: uuid('exam_id')
      .notNull()
      .references(() => exams.id, { onDelete: 'cascade' }),
    engineVersion: text('engine_version').notNull(),
    examVersion: integer('exam_version').notNull(),
    triggerReason: text('trigger_reason').notNull().default('MANUAL_EVALUATION'),
    officialAnswersHash: text('official_answers_hash').notNull(),
    scoringSnapshotJson: jsonb('scoring_snapshot_json').notNull(),
    summaryJson: jsonb('summary_json').notNull(),
    detailsSnapshotJson: jsonb('details_snapshot_json'),
    evaluatedAt: timestamp('evaluated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('exam_evaluations_exam_version_check', sql`${table.examVersion} >= 1`),
    index('exam_evaluations_user_exam_idx').on(table.userId, table.examId, table.evaluatedAt),
  ],
);

export type ExamRecord = typeof exams.$inferSelect;
export type NewExamRecord = typeof exams.$inferInsert;
export type ExamEvaluationRecord = typeof examEvaluations.$inferSelect;
