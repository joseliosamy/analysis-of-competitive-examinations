import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './auth';

export const USAGE_PROVIDERS = [
  'GEMINI',
  'GOOGLE_VISION',
  'OCR_SPACE',
  'R2',
  'RENDER',
  'VERCEL',
] as const;
export type UsageProvider = (typeof USAGE_PROVIDERS)[number];

export const USAGE_STATUSES = [
  'SUCCESS',
  'ERROR',
  'RATE_LIMITED',
  'BLOCKED_BY_LIMIT',
] as const;
export type UsageStatus = (typeof USAGE_STATUSES)[number];

export const integrationUsageEvents = pgTable(
  'integration_usage_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    provider: text('provider').notNull(),
    operation: text('operation').notNull(),
    status: text('status').notNull().default('SUCCESS'),
    requestsCount: integer('requests_count').notNull().default(1),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    bytesDelta: bigint('bytes_delta', { mode: 'number' }),
    durationMs: integer('duration_ms'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'integration_usage_events_provider_check',
      sql`${table.provider} IN ('GEMINI', 'GOOGLE_VISION', 'OCR_SPACE', 'R2', 'RENDER', 'VERCEL')`,
    ),
    check(
      'integration_usage_events_status_check',
      sql`${table.status} IN ('SUCCESS', 'ERROR', 'RATE_LIMITED', 'BLOCKED_BY_LIMIT')`,
    ),
    index('integration_usage_events_provider_created_idx').on(table.provider, table.createdAt),
    index('integration_usage_events_created_idx').on(table.createdAt),
  ],
);

export const integrationLimitsConfig = pgTable('integration_limits_config', {
  id: text('id').primaryKey().default('default'),
  geminiDailyRequestLimit: integer('gemini_daily_request_limit').notNull().default(1000),
  geminiDailyTokenLimit: integer('gemini_daily_token_limit').notNull().default(1000000),
  geminiCircuitBreakerPct: integer('gemini_circuit_breaker_pct').notNull().default(90),
  geminiCircuitBreakerEnabled: boolean('gemini_circuit_breaker_enabled').notNull().default(true),
  neonStorageLimitMb: integer('neon_storage_limit_mb').notNull().default(512),
  r2StorageLimitMb: integer('r2_storage_limit_mb').notNull().default(10240),
  r2MonthlyClassALimit: integer('r2_monthly_class_a_limit').notNull().default(1000000),
  r2MonthlyClassBLimit: integer('r2_monthly_class_b_limit').notNull().default(10000000),
  renderMonthlyHoursLimit: integer('render_monthly_hours_limit').notNull().default(750),
  visionMonthlyPagesLimit: integer('vision_monthly_pages_limit').notNull().default(1000),
  visionCircuitBreakerPct: integer('vision_circuit_breaker_pct').notNull().default(90),
  ocrSpaceDailyRequestLimit: integer('ocr_space_daily_request_limit').notNull().default(500),
  ocrSpaceMonthlyRequestLimit: integer('ocr_space_monthly_request_limit').notNull().default(25000),
  ocrSpaceCircuitBreakerPct: integer('ocr_space_circuit_breaker_pct').notNull().default(90),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
});

export type IntegrationUsageEventRecord = typeof integrationUsageEvents.$inferSelect;
export type IntegrationLimitsConfigRecord = typeof integrationLimitsConfig.$inferSelect;
