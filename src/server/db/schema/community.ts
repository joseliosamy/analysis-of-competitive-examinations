import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { users } from './auth';
import { qbQuestions } from './question-bank';

/**
 * Comentarios publicos da comunidade sobre questoes.
 * Compartilhados entre usuarios via `question_id` OU `question_fingerprint`.
 * Nunca armazena nem expoe e-mail ou tenant_id do autor.
 */
export const questionComments = pgTable(
  'question_comments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    questionId: uuid('question_id')
      .notNull()
      .references(() => qbQuestions.id, { onDelete: 'cascade' }),
    questionFingerprint: varchar('question_fingerprint', { length: 64 }).notNull(),
    authorUserId: uuid('author_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    authorDisplayName: varchar('author_display_name', { length: 120 }).notNull(),
    content: text('content').notNull(),
    upvotesCount: integer('upvotes_count').notNull().default(0),
    downvotesCount: integer('downvotes_count').notNull().default(0),
    score: integer('score').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    check('question_comments_upvotes_check', sql`${table.upvotesCount} >= 0`),
    check('question_comments_downvotes_check', sql`${table.downvotesCount} >= 0`),
    index('question_comments_qid_rank_idx').on(
      table.questionId,
      table.deletedAt,
      table.score.desc(),
      table.createdAt.desc(),
    ),
    index('question_comments_fp_rank_idx').on(
      table.questionFingerprint,
      table.deletedAt,
      table.score.desc(),
      table.createdAt.desc(),
    ),
  ],
);

/**
 * Votos individuais (+1 positivo / -1 negativo) por usuario em comentarios publicos.
 */
export const questionCommentVotes = pgTable(
  'question_comment_votes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    commentId: uuid('comment_id')
      .notNull()
      .references(() => questionComments.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    vote: smallint('vote').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('question_comment_votes_value_check', sql`${table.vote} IN (-1, 1)`),
    unique('question_comment_votes_comment_user_unique').on(table.commentId, table.userId),
    index('question_comment_votes_user_idx').on(table.userId),
  ],
);

/**
 * Comentarios por IA compartilhados globalmente entre todos os usuarios da plataforma.
 * Indexados por `question_fingerprint` (unico) e opcionalmente `question_id`.
 */
export const sharedQuestionAiCommentaries = pgTable(
  'shared_question_ai_commentaries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    questionFingerprint: varchar('question_fingerprint', { length: 64 }).notNull(),
    questionId: uuid('question_id').references(() => qbQuestions.id, { onDelete: 'set null' }),
    content: text('content').notNull(),
    modelUsed: varchar('model_used', { length: 120 }),
    generatedAt: timestamp('generated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('shared_question_ai_commentaries_fp_unique').on(table.questionFingerprint),
    index('shared_question_ai_commentaries_qid_idx').on(table.questionId),
  ],
);

export type QuestionCommentRecord = typeof questionComments.$inferSelect;
export type QuestionCommentVoteRecord = typeof questionCommentVotes.$inferSelect;
export type SharedQuestionAiCommentaryRecord = typeof sharedQuestionAiCommentaries.$inferSelect;
