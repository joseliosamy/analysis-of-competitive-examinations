import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { users } from './auth';
import { exams } from './exams';

export const importBatches = pgTable(
  'import_batches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    examId: uuid('exam_id').references(() => exams.id, { onDelete: 'set null' }),
    schemaVersion: text('schema_version').notNull(),
    promptVersion: text('prompt_version'),
    inputMethod: text('input_method').notNull().default('DIRECT_PASTE'),
    fileName: text('file_name'),
    sourceHash: text('source_hash').notNull(),
    importMode: text('import_mode').notNull().default('CREATE_EXAM'),
    status: text('status').notNull().default('PREVIEWED'),
    rawPayload: jsonb('raw_payload').notNull(),
    summaryJson: jsonb('summary_json'),
    errorLog: jsonb('error_log'),
    questionCount: integer('question_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    committedAt: timestamp('committed_at', { withTimezone: true }),
  },
  (table) => [
    check(
      'import_batches_mode_check',
      sql`${table.importMode} IN ('CREATE_EXAM', 'UPDATE_EXISTING', 'APPEND')`,
    ),
    check(
      'import_batches_input_method_check',
      sql`${table.inputMethod} IN ('FILE_UPLOAD', 'DIRECT_PASTE')`,
    ),
    check(
      'import_batches_status_check',
      sql`${table.status} IN ('PREVIEWED', 'COMMITTING', 'COMMITTED', 'FAILED', 'CANCELLED')`,
    ),
    check('import_batches_question_count_check', sql`${table.questionCount} >= 0`),
    index('import_batches_user_hash_idx').on(table.userId, table.sourceHash),
    index('import_batches_user_created_idx').on(table.userId, table.createdAt),
  ],
);

export type ImportBatchRecord = typeof importBatches.$inferSelect;
