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
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './auth';

export const INGESTOR_WORKER_STATUSES = ['ONLINE', 'BUSY', 'OFFLINE'] as const;
export type IngestorWorkerStatus = (typeof INGESTOR_WORKER_STATUSES)[number];

export const INGESTOR_REMOTE_COMMANDS = [
  'RUN_CYCLE',
  'MARATHON_COLLECT',
  'PROCESS_STANDBY',
  'REPROCESS_REVIEW',
  'CATALOG_LINKS',
  'SCAN_DROPZONE',
  'SPIDER_CANARY',
  'PROMOTE_MEDIA',
  'RECONCILE_TAXONOMY',
  'SPIDER_RESUME',
  'REPORT_SNAPSHOT',
] as const;
export type IngestorRemoteCommand = (typeof INGESTOR_REMOTE_COMMANDS)[number];

export const INGESTOR_REMOTE_RUN_STATUSES = [
  'PENDING',
  'RUNNING',
  'CANCEL_REQUESTED',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
  'TIMED_OUT',
] as const;
export type IngestorRemoteRunStatus = (typeof INGESTOR_REMOTE_RUN_STATUSES)[number];

export const ingestorWorkers = pgTable(
  'ingestor_workers',
  {
    id: text('id').primaryKey(),
    hostname: text('hostname').notNull(),
    appVersion: text('app_version'),
    lakeRoot: text('lake_root'),
    status: text('status').notNull().default('ONLINE'),
    currentRunId: uuid('current_run_id'),
    lastHeartbeatAt: timestamp('last_heartbeat_at', { withTimezone: true }).notNull().defaultNow(),
    lastReportJson: jsonb('last_report_json').$type<Record<string, unknown> | null>(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'ingestor_workers_status_check',
      sql`${table.status} IN ('ONLINE', 'BUSY', 'OFFLINE')`,
    ),
    index('ingestor_workers_last_heartbeat_idx').on(table.lastHeartbeatAt.desc()),
  ],
);

export const ingestorRemoteRuns = pgTable(
  'ingestor_remote_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workerId: text('worker_id').references(() => ingestorWorkers.id, { onDelete: 'set null' }),
    command: text('command').notNull(),
    argsJson: jsonb('args_json').$type<Record<string, unknown>>().notNull().default({}),
    status: text('status').notNull().default('PENDING'),
    requestedBy: uuid('requested_by').references(() => users.id, { onDelete: 'set null' }),
    exitCode: integer('exit_code'),
    logTail: text('log_tail').notNull().default(''),
    logTruncated: boolean('log_truncated').notNull().default(false),
    summaryJson: jsonb('summary_json').$type<Record<string, unknown> | null>(),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    lastLogAt: timestamp('last_log_at', { withTimezone: true }),
  },
  (table) => [
    check(
      'ingestor_remote_runs_command_check',
      sql`${table.command} IN ('RUN_CYCLE', 'MARATHON_COLLECT', 'PROCESS_STANDBY', 'REPROCESS_REVIEW', 'CATALOG_LINKS', 'SCAN_DROPZONE', 'SPIDER_CANARY', 'PROMOTE_MEDIA', 'RECONCILE_TAXONOMY', 'SPIDER_RESUME', 'REPORT_SNAPSHOT')`,
    ),
    check(
      'ingestor_remote_runs_status_check',
      sql`${table.status} IN ('PENDING', 'RUNNING', 'CANCEL_REQUESTED', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'TIMED_OUT')`,
    ),
    index('ingestor_remote_runs_status_created_idx').on(table.status, table.createdAt.desc()),
    index('ingestor_remote_runs_created_idx').on(table.createdAt.desc()),
  ],
);

export type IngestorWorkerRecord = typeof ingestorWorkers.$inferSelect;
export type IngestorRemoteRunRecord = typeof ingestorRemoteRuns.$inferSelect;
