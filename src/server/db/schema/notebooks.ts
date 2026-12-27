import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { users } from './auth';
import { qbQuestions } from './question-bank';

export const FILTER_CATALOG_CATEGORIES = [
  'AREA',
  'EDUCATION',
  'DEGREE',
  'REGION',
  'BOARD',
] as const;

export type FilterCatalogCategory = (typeof FILTER_CATALOG_CATEGORIES)[number];

export const DIFFICULTY_LEVELS = [
  'VERY_EASY',
  'EASY',
  'MEDIUM',
  'HARD',
  'VERY_HARD',
] as const;

export type DifficultyLevel = (typeof DIFFICULTY_LEVELS)[number];

export const SPHERE_VALUES = ['FEDERAL', 'ESTADUAL', 'MUNICIPAL'] as const;

export type SphereValue = (typeof SPHERE_VALUES)[number];

/**
 * Catalogo unificado de filtros globais (AREA, EDUCATION, DEGREE, REGION, BOARD).
 * Suporta arvores (ex.: Area > Subarea e Regiao > Esfera > UF) via parent_id.
 */
export const filterCatalogItems = pgTable(
  'filter_catalog_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    category: text('category').notNull(),
    parentId: uuid('parent_id').references((): AnyPgColumn => filterCatalogItems.id, {
      onDelete: 'cascade',
    }),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    isFolder: boolean('is_folder').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [
    check(
      'filter_catalog_items_category_check',
      sql`${table.category} IN ('AREA', 'EDUCATION', 'DEGREE', 'REGION', 'BOARD')`,
    ),
    unique('filter_catalog_items_category_slug_unique').on(table.category, table.slug),
    index('filter_catalog_items_tree_idx').on(table.category, table.parentId, table.sortOrder),
  ],
);

/**
 * Pastas de estudo isoladas por tenant/usuario (soft-delete via deleted_at).
 */
export const studyFolders = pgTable(
  'study_folders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    icon: text('icon'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('study_folders_tenant_user_deleted_idx').on(
      table.tenantId,
      table.userId,
      table.deletedAt,
    ),
  ],
);

/**
 * Cadernos de questoes gerados a partir de filtros, organizados em pastas por tenant/usuario.
 */
export const studyNotebooks = pgTable(
  'study_notebooks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    folderId: uuid('folder_id')
      .notNull()
      .references(() => studyFolders.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    filtersJson: jsonb('filters_json').$type<Record<string, unknown>>().notNull().default({}),
    totalQuestions: integer('total_questions').notNull().default(0),
    currentIndex: integer('current_index').notNull().default(0),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('study_notebooks_total_questions_check', sql`${table.totalQuestions} >= 0`),
    check('study_notebooks_current_index_check', sql`${table.currentIndex} >= 0`),
    index('study_notebooks_tenant_folder_deleted_idx').on(
      table.tenantId,
      table.folderId,
      table.deletedAt,
    ),
    index('study_notebooks_tenant_user_deleted_idx').on(
      table.tenantId,
      table.userId,
      table.deletedAt,
    ),
  ],
);

/**
 * Itens ordenados de cada caderno de estudo.
 */
export const studyNotebookItems = pgTable(
  'study_notebook_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    notebookId: uuid('notebook_id')
      .notNull()
      .references(() => studyNotebooks.id, { onDelete: 'cascade' }),
    questionId: uuid('question_id')
      .notNull()
      .references(() => qbQuestions.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
  },
  (table) => [
    check('study_notebook_items_position_check', sql`${table.position} >= 0`),
    unique('study_notebook_items_notebook_position_unique').on(table.notebookId, table.position),
    unique('study_notebook_items_notebook_question_unique').on(table.notebookId, table.questionId),
  ],
);

/**
 * Presets salvos de filtros (Salvar / Carregar) isolados por tenant/usuario.
 */
export const savedFilterPresets = pgTable(
  'saved_filter_presets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    filtersJson: jsonb('filters_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('saved_filter_presets_tenant_user_created_idx').on(
      table.tenantId,
      table.userId,
      table.createdAt.desc(),
    ),
  ],
);

/**
 * Estado individual do usuario por questao canonica (favoritas, anotacao, tentativas/acertos).
 */
export const userQuestionStates = pgTable(
  'user_question_states',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    questionId: uuid('question_id')
      .notNull()
      .references(() => qbQuestions.id, { onDelete: 'cascade' }),
    isFavorite: boolean('is_favorite').notNull().default(false),
    attemptsCount: integer('attempts_count').notNull().default(0),
    correctCount: integer('correct_count').notNull().default(0),
    lastAnswer: varchar('last_answer', { length: 32 }),
    lastIsCorrect: boolean('last_is_correct'),
    personalNote: text('personal_note'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('user_question_states_attempts_check', sql`${table.attemptsCount} >= 0`),
    check('user_question_states_correct_check', sql`${table.correctCount} >= 0`),
    unique('user_question_states_tenant_user_question_unique').on(
      table.tenantId,
      table.userId,
      table.questionId,
    ),
    index('user_question_states_tenant_user_favorite_idx').on(
      table.tenantId,
      table.userId,
      table.isFavorite,
    ),
  ],
);

export type FilterCatalogItemRecord = typeof filterCatalogItems.$inferSelect;
export type StudyFolderRecord = typeof studyFolders.$inferSelect;
export type StudyNotebookRecord = typeof studyNotebooks.$inferSelect;
export type StudyNotebookItemRecord = typeof studyNotebookItems.$inferSelect;
export type SavedFilterPresetRecord = typeof savedFilterPresets.$inferSelect;
export type UserQuestionStateRecord = typeof userQuestionStates.$inferSelect;
