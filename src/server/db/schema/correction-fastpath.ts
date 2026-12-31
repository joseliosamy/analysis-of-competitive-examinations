import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './auth';
import { processingJobs } from './processing';

export const SCORING_RULE_SOURCES = [
  'SYSTEM_CANONICAL',
  'EXAM_INSTRUCTIONS',
  'BOARD_DB',
  'AI_INFERRED',
  'ADMIN_VERIFIED',
] as const;

export type ScoringRuleSource = (typeof SCORING_RULE_SOURCES)[number];

/**
 * Regras de pontuacao por banca persistidas no banco.
 * Evita consultas repetidas a IA e registra origem, escopo e versao.
 */
export const boardScoringRules = pgTable(
  'board_scoring_rules',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    boardKey: text('board_key').notNull(),
    evaluationMode: text('evaluation_mode').notNull(),
    scope: text('scope').notNull().default('BOARD_DEFAULT'),
    version: integer('version').notNull().default(1),
    pointsCorrect: text('points_correct').notNull().default('1.0000'),
    pointsWrong: text('points_wrong').notNull().default('0.0000'),
    pointsBlank: text('points_blank').notNull().default('0.0000'),
    voidPolicy: text('void_policy').notNull().default('AWARD_ALL'),
    allowNegative: boolean('allow_negative').notNull().default(false),
    source: text('source').notNull().default('SYSTEM_CANONICAL'),
    evidence: text('evidence'),
    verified: boolean('verified').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'board_scoring_rules_eval_mode_check',
      sql`${table.evaluationMode} IN ('TRUE_FALSE', 'SINGLE_CHOICE')`,
    ),
    check(
      'board_scoring_rules_void_policy_check',
      sql`${table.voidPolicy} IN ('EXCLUDE_FROM_TOTAL', 'AWARD_ALL', 'CUSTOM_POINTS')`,
    ),
    check(
      'board_scoring_rules_source_check',
      sql`${table.source} IN ('SYSTEM_CANONICAL', 'EXAM_INSTRUCTIONS', 'BOARD_DB', 'AI_INFERRED', 'ADMIN_VERIFIED')`,
    ),
    uniqueIndex('board_scoring_rules_unique_key_idx').on(
      table.boardKey,
      table.evaluationMode,
      table.scope,
      table.version,
    ),
    index('board_scoring_rules_lookup_idx').on(
      table.boardKey,
      table.evaluationMode,
      table.verified,
    ),
  ],
);

export const AI_ANALYSIS_TYPES = [
  'SCORING_RULE',
  'GAP_RECOVERY',
  'DOUBT_RESOLUTION',
  'BOOKLET_IDENTIFICATION',
] as const;

export type AiAnalysisType = (typeof AI_ANALYSIS_TYPES)[number];

export const AI_VERIFICATION_STATUSES = [
  'UNVERIFIED',
  'AUTO_VERIFIED',
  'HUMAN_VERIFIED',
  'REJECTED',
] as const;

export type AiVerificationStatus = (typeof AI_VERIFICATION_STATUSES)[number];

/**
 * Cache de analises verificadas da IA por trecho e contexto (sem dados individuais).
 * Apenas registros AUTO_VERIFIED ou HUMAN_VERIFIED podem ser reutilizados automaticamente.
 */
export const verifiedAiAnalyses = pgTable(
  'verified_ai_analyses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    analysisType: text('analysis_type').notNull(),
    contentHash: text('content_hash').notNull(),
    contextHash: text('context_hash').notNull(),
    resultJson: jsonb('result_json').$type<Record<string, unknown>>().notNull(),
    aiConfidence: text('ai_confidence').notNull().default('MEDIUM'),
    verificationStatus: text('verification_status').notNull().default('UNVERIFIED'),
    evidenceJson: jsonb('evidence_json').$type<Record<string, unknown> | null>(),
    modelUsed: text('model_used'),
    hitCount: integer('hit_count').notNull().default(0),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'verified_ai_analyses_type_check',
      sql`${table.analysisType} IN ('SCORING_RULE', 'GAP_RECOVERY', 'DOUBT_RESOLUTION', 'BOOKLET_IDENTIFICATION')`,
    ),
    check(
      'verified_ai_analyses_confidence_check',
      sql`${table.aiConfidence} IN ('HIGH', 'MEDIUM', 'LOW')`,
    ),
    check(
      'verified_ai_analyses_status_check',
      sql`${table.verificationStatus} IN ('UNVERIFIED', 'AUTO_VERIFIED', 'HUMAN_VERIFIED', 'REJECTED')`,
    ),
    uniqueIndex('verified_ai_analyses_unique_hash_idx').on(
      table.analysisType,
      table.contentHash,
      table.contextHash,
    ),
    index('verified_ai_analyses_status_idx').on(table.analysisType, table.verificationStatus),
  ],
);

export const QUOTA_RESERVATION_STATUSES = [
  'RESERVED',
  'COMMITTED',
  'RELEASED',
  'EXPIRED',
] as const;

export type QuotaReservationStatus = (typeof QUOTA_RESERVATION_STATUSES)[number];

/**
 * Reservas atomicas de cota de IA para evitar estouro concorrente e proteger
 * correcoes em andamento contra monopolizacao por uma unica prova.
 */
export const aiQuotaReservations = pgTable(
  'ai_quota_reservations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    provider: text('provider').notNull().default('GEMINI'),
    jobId: uuid('job_id').references(() => processingJobs.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    operation: text('operation').notNull(),
    reservedRequests: integer('reserved_requests').notNull().default(1),
    reservedTokens: integer('reserved_tokens').notNull().default(2000),
    actualRequests: integer('actual_requests'),
    actualTokens: integer('actual_tokens'),
    status: text('status').notNull().default('RESERVED'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'ai_quota_reservations_status_check',
      sql`${table.status} IN ('RESERVED', 'COMMITTED', 'RELEASED', 'EXPIRED')`,
    ),
    check(
      'ai_quota_reservations_positive_check',
      sql`${table.reservedRequests} >= 0 AND ${table.reservedTokens} >= 0`,
    ),
    index('ai_quota_reservations_active_idx').on(table.provider, table.status, table.expiresAt),
    index('ai_quota_reservations_job_idx').on(table.jobId, table.status),
  ],
);

export type BoardScoringRuleRecord = typeof boardScoringRules.$inferSelect;
export type VerifiedAiAnalysisRecord = typeof verifiedAiAnalyses.$inferSelect;
export type AiQuotaReservationRecord = typeof aiQuotaReservations.$inferSelect;
