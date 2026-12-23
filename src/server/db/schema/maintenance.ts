import { boolean, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { users } from './auth';

export interface SectionMaintenanceItemJson {
  enabled: boolean;
  message?: string | null;
}

export type SectionsMaintenanceJson = Partial<Record<string, SectionMaintenanceItemJson>>;

export const systemMaintenance = pgTable('system_maintenance', {
  id: text('id').primaryKey().default('default'),
  globalMaintenance: boolean('global_maintenance').notNull().default(false),
  globalMessage: text('global_message'),
  sectionsMaintenance: jsonb('sections_maintenance')
    .$type<SectionsMaintenanceJson>()
    .notNull()
    .default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
});

export type SystemMaintenanceRecord = typeof systemMaintenance.$inferSelect;
export type NewSystemMaintenanceRecord = typeof systemMaintenance.$inferInsert;
