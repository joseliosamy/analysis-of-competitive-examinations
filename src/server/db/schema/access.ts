import { index, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { users } from './auth';

export const pageAccessEvents = pgTable(
  'page_access_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    path: varchar('path', { length: 160 }).notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    visitorKey: varchar('visitor_key', { length: 64 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('page_access_events_created_desc_idx').on(table.createdAt.desc()),
    index('page_access_events_path_created_desc_idx').on(table.path, table.createdAt.desc()),
  ],
);

export type PageAccessEventRecord = typeof pageAccessEvents.$inferSelect;
