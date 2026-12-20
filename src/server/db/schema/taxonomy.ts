import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './auth';

export const subjects = pgTable(
  'subjects',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    normalizedName: text('normalized_name').notNull(),
    description: text('description'),
    colorToken: text('color_token'),
    sortOrder: integer('sort_order').notNull().default(0),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('subjects_user_normalized_name_unique').on(table.userId, table.normalizedName),
    check('subjects_sort_order_check', sql`${table.sortOrder} >= 0`),
    index('subjects_user_id_idx').on(table.userId),
    index('subjects_user_sort_idx').on(table.userId, table.sortOrder),
  ],
);

export const topicNodes = pgTable(
  'topic_nodes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subjectId: uuid('subject_id')
      .notNull()
      .references(() => subjects.id, { onDelete: 'restrict' }),
    parentId: uuid('parent_id').references((): AnyPgColumn => topicNodes.id, {
      onDelete: 'restrict',
    }),
    name: text('name').notNull(),
    normalizedName: text('normalized_name').notNull(),
    description: text('description'),
    sortOrder: integer('sort_order').notNull().default(0),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('topic_nodes_no_self_parent_check', sql`${table.id} <> ${table.parentId}`),
    check('topic_nodes_sort_order_check', sql`${table.sortOrder} >= 0`),
    unique('topic_nodes_sibling_unique')
      .on(table.userId, table.subjectId, table.parentId, table.normalizedName)
      .nullsNotDistinct(),
    index('topic_nodes_tree_idx').on(table.userId, table.subjectId, table.parentId),
    index('topic_nodes_sibling_sort_idx').on(
      table.userId,
      table.subjectId,
      table.parentId,
      table.sortOrder,
    ),
  ],
);

export const topicNodeClosure = pgTable(
  'topic_node_closure',
  {
    ancestorId: uuid('ancestor_id')
      .notNull()
      .references(() => topicNodes.id, { onDelete: 'cascade' }),
    descendantId: uuid('descendant_id')
      .notNull()
      .references(() => topicNodes.id, { onDelete: 'cascade' }),
    depth: integer('depth').notNull(),
  },
  (table) => [
    primaryKey({
      name: 'topic_node_closure_pk',
      columns: [table.ancestorId, table.descendantId],
    }),
    check('topic_node_closure_depth_check', sql`${table.depth} >= 0`),
    index('topic_node_closure_ancestor_depth_idx').on(
      table.ancestorId,
      table.depth,
      table.descendantId,
    ),
    index('topic_node_closure_descendant_idx').on(table.descendantId, table.ancestorId),
  ],
);

export type SubjectRecord = typeof subjects.$inferSelect;
export type TopicNodeRecord = typeof topicNodes.$inferSelect;
