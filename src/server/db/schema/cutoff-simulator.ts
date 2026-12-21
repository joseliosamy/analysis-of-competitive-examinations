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
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './auth';
import { exams } from './exams';

export const historicalImportBatches = pgTable(
  'historical_import_batches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    schemaVersion: text('schema_version').notNull(),
    promptVersion: text('prompt_version'),
    sourceOrigin: text('source_origin').notNull().default('MANUAL_AI_RESEARCH'),
    researchedAt: date('researched_at'),
    sourceHash: text('source_hash').notNull(),
    status: text('status').notNull().default('PREVIEWED'),
    rawPayload: jsonb('raw_payload').notNull(),
    summaryJson: jsonb('summary_json'),
    errorLog: jsonb('error_log'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    committedAt: timestamp('committed_at', { withTimezone: true }),
  },
  (table) => [
    check(
      'historical_import_batches_status_check',
      sql`${table.status} IN ('PREVIEWED', 'COMMITTING', 'COMMITTED', 'FAILED', 'CANCELLED')`,
    ),
    index('historical_import_batches_user_hash_idx').on(table.userId, table.sourceHash),
    index('historical_import_batches_user_created_idx').on(table.userId, table.createdAt),
  ],
);

export const historicalContests = pgTable(
  'historical_contests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    externalKey: text('external_key'),
    name: text('name').notNull(),
    institution: text('institution').notNull(),
    institutionAcronym: text('institution_acronym'),
    boardKey: text('board_key'),
    institutionKey: text('institution_key'),
    domainCategory: text('domain_category'),
    originalStatus: text('original_status'),
    administrativeSphere: text('administrative_sphere').notNull().default('FEDERAL'),
    board: text('board'),
    editalNumber: text('edital_number'),
    editalYear: integer('edital_year'),
    examYear: integer('exam_year').notNull(),
    examDate: date('exam_date'),
    homologationDate: date('homologation_date'),
    status: text('status').notNull().default('UNKNOWN'),
    validityMonths: integer('validity_months'),
    extensionDate: date('extension_date'),
    originalEditalUrl: text('original_edital_url'),
    notes: text('notes'),
    linkedExamId: uuid('linked_exam_id').references(() => exams.id, {
      onDelete: 'set null',
    }),
    importBatchId: uuid('import_batch_id').references(() => historicalImportBatches.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'historical_contests_sphere_check',
      sql`${table.administrativeSphere} IN ('FEDERAL', 'STATE', 'MUNICIPAL', 'DISTRICT', 'OTHER')`,
    ),
    check(
      'historical_contests_status_check',
      sql`${table.status} IN ('OPEN', 'IN_PROGRESS', 'HOMOLOGATED', 'EXTENDED', 'EXPIRED', 'SUSPENDED', 'UNKNOWN')`,
    ),
    check(
      'historical_contests_exam_year_check',
      sql`${table.examYear} >= 1980 AND ${table.examYear} <= 2100`,
    ),
    check(
      'historical_contests_validity_check',
      sql`${table.validityMonths} IS NULL OR ${table.validityMonths} > 0`,
    ),
    index('historical_contests_user_year_idx').on(table.userId, table.examYear),
    index('historical_contests_user_inst_board_idx').on(
      table.userId,
      table.institution,
      table.board,
    ),
  ],
);

export const contestSources = pgTable(
  'contest_sources',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    contestId: uuid('contest_id')
      .notNull()
      .references(() => historicalContests.id, { onDelete: 'cascade' }),
    externalKey: text('external_key'),
    sourceCategory: text('source_category').notNull(),
    documentType: text('document_type'),
    originalPublicationDate: text('original_publication_date'),
    title: text('title').notNull(),
    url: text('url'),
    publisher: text('publisher'),
    publishedAt: date('published_at'),
    consultedAt: date('consulted_at'),
    pageOrSection: text('page_or_section'),
    documentVersion: text('document_version'),
    extractionNotes: text('extraction_notes'),
    availabilityStatus: text('availability_status').notNull().default('VERIFIED_AVAILABLE'),
    importBatchId: uuid('import_batch_id').references(() => historicalImportBatches.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'contest_sources_category_check',
      sql`${table.sourceCategory} IN ('OFFICIAL_DEFINITIVE', 'OFFICIAL_PRELIMINARY', 'OFFICIAL_RECTIFIED', 'SECONDARY', 'ESTIMATED', 'PENDING_VERIFICATION')`,
    ),
    check(
      'contest_sources_availability_check',
      sql`${table.availabilityStatus} IN ('NOT_RESEARCHED', 'SEARCHED_NOT_FOUND', 'NOT_PUBLISHED', 'DOCUMENT_INACCESSIBLE', 'INSUFFICIENT_DOCUMENT', 'VERIFIED_AVAILABLE')`,
    ),
    index('contest_sources_user_contest_idx').on(table.userId, table.contestId),
  ],
);

export const contestRoles = pgTable(
  'contest_roles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    contestId: uuid('contest_id')
      .notNull()
      .references(() => historicalContests.id, { onDelete: 'cascade' }),
    externalKey: text('external_key'),
    equivalenceGroup: text('equivalence_group'),
    name: text('name').notNull(),
    code: text('code'),
    specialty: text('specialty'),
    area: text('area'),
    schooling: text('schooling'),
    workload: text('workload'),
    requirements: text('requirements'),
    career: text('career'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('contest_roles_user_contest_idx').on(table.userId, table.contestId)],
);

export const contestLocalities = pgTable(
  'contest_localities',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    contestId: uuid('contest_id')
      .notNull()
      .references(() => historicalContests.id, { onDelete: 'cascade' }),
    externalKey: text('external_key'),
    scopeLevel: text('scope_level').notNull().default('ASSIGNMENT_LOCALITY'),
    originalLocationType: text('original_location_type'),
    name: text('name').notNull(),
    stateCode: text('state_code'),
    municipality: text('municipality'),
    ibgeCode: text('ibge_code'),
    regionName: text('region_name'),
    gerenciaExecutiva: text('gerencia_executiva'),
    administrativeUnit: text('administrative_unit'),
    /** Separado explicitamente da localidade de lotacao/concorrencia (§5.3) */
    applicationCitiesNote: text('application_cities_note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'contest_localities_scope_check',
      sql`${table.scopeLevel} IN ('NATIONAL', 'REGION', 'STATE', 'MUNICIPALITY', 'ADMIN_REGION', 'SPECIFIC_UNIT', 'ASSIGNMENT_LOCALITY')`,
    ),
    index('contest_localities_user_contest_idx').on(table.userId, table.contestId),
  ],
);

export const contestModalities = pgTable(
  'contest_modalities',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    contestId: uuid('contest_id')
      .notNull()
      .references(() => historicalContests.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    alternationRulesNote: text('alternation_rules_note'),
    isDefaultWideCompetition: boolean('is_default_wide_competition').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('contest_modalities_user_contest_idx').on(table.userId, table.contestId)],
);

export const contestVacancies = pgTable(
  'contest_vacancies',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    contestId: uuid('contest_id')
      .notNull()
      .references(() => historicalContests.id, { onDelete: 'cascade' }),
    roleId: uuid('role_id').references(() => contestRoles.id, { onDelete: 'cascade' }),
    localityId: uuid('locality_id')
      .notNull()
      .references(() => contestLocalities.id, { onDelete: 'cascade' }),
    modalityId: uuid('modality_id')
      .notNull()
      .references(() => contestModalities.id, { onDelete: 'cascade' }),
    externalKey: text('external_key'),
    vacancyScope: text('vacancy_scope'),
    additionalAuthorizedVacancies: integer('additional_authorized_vacancies'),
    immediateVacancies: integer('immediate_vacancies'),
    reservedVacancies: integer('reserved_vacancies'),
    reserveListLimit: integer('reserve_list_limit'),
    maxRankedCount: integer('max_ranked_count'),
    availabilityStatus: text('availability_status').notNull().default('VERIFIED_AVAILABLE'),
    sourceId: uuid('source_id').references(() => contestSources.id, {
      onDelete: 'set null',
    }),
    importBatchId: uuid('import_batch_id').references(() => historicalImportBatches.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'contest_vacancies_counts_check',
      sql`(${table.immediateVacancies} IS NULL OR ${table.immediateVacancies} >= 0) AND (${table.reservedVacancies} IS NULL OR ${table.reservedVacancies} >= 0) AND (${table.reserveListLimit} IS NULL OR ${table.reserveListLimit} >= 0) AND (${table.maxRankedCount} IS NULL OR ${table.maxRankedCount} >= 0)`,
    ),
    check(
      'contest_vacancies_availability_check',
      sql`${table.availabilityStatus} IN ('NOT_RESEARCHED', 'SEARCHED_NOT_FOUND', 'NOT_PUBLISHED', 'DOCUMENT_INACCESSIBLE', 'INSUFFICIENT_DOCUMENT', 'VERIFIED_AVAILABLE')`,
    ),
    index('contest_vacancies_lookup_idx').on(
      table.userId,
      table.contestId,
      table.roleId,
      table.localityId,
      table.modalityId,
    ),
  ],
);

export const contestCutoffObservations = pgTable(
  'contest_cutoff_observations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    contestId: uuid('contest_id')
      .notNull()
      .references(() => historicalContests.id, { onDelete: 'cascade' }),
    roleId: uuid('role_id')
      .notNull()
      .references(() => contestRoles.id, { onDelete: 'cascade' }),
    localityId: uuid('locality_id')
      .notNull()
      .references(() => contestLocalities.id, { onDelete: 'cascade' }),
    modalityId: uuid('modality_id')
      .notNull()
      .references(() => contestModalities.id, { onDelete: 'cascade' }),
    externalKey: text('external_key'),
    scoringKey: text('scoring_key'),
    originalComponent: text('original_component'),
    observationType: text('observation_type').notNull(),
    stageName: text('stage_name').notNull().default('Resultado Final'),
    scoreScope: text('score_scope').notNull().default('OBJECTIVE'),
    scoreValue: numeric('score_value', { precision: 10, scale: 4 }),
    maxScore: numeric('max_score', { precision: 10, scale: 4 }),
    formulaReference: text('formula_reference'),
    rankPosition: integer('rank_position'),
    applicableVacancies: integer('applicable_vacancies'),
    rankedCount: integer('ranked_count'),
    eventDate: date('event_date'),
    publishedAt: date('published_at'),
    verificationStatus: text('verification_status').notNull().default('PENDING_REVIEW'),
    dataAvailabilityStatus: text('data_availability_status')
      .notNull()
      .default('VERIFIED_AVAILABLE'),
    isCurrent: boolean('is_current').notNull().default(true),
    version: integer('version').notNull().default(1),
    supersededById: uuid('superseded_by_id'),
    retificationNote: text('retification_note'),
    sourceId: uuid('source_id').references(() => contestSources.id, {
      onDelete: 'set null',
    }),
    importBatchId: uuid('import_batch_id').references(() => historicalImportBatches.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'contest_cutoff_obs_type_check',
      sql`${table.observationType} IN ('MINIMUM_PASSING_SCORE', 'IMMEDIATE_VACANCIES_CUTOFF', 'RESERVE_LIST_CUTOFF', 'LAST_RANKED', 'LAST_SUMMONED', 'LAST_APPOINTED', 'LAST_SWORN_IN', 'STAGE_REFERENCE', 'RANKED_COUNT', 'STATE_SUMMARY_CUTOFF', 'HISTORICAL_REFERENCE_SCORE')`,
    ),
    check(
      'contest_cutoff_obs_scope_check',
      sql`${table.scoreScope} IN ('OBJECTIVE', 'DISCURSIVE', 'TITLES', 'PRACTICAL', 'FINAL_WEIGHTED', 'STAGE_SCORE')`,
    ),
    check(
      'contest_cutoff_obs_verification_check',
      sql`${table.verificationStatus} IN ('PENDING_REVIEW', 'OFFICIAL_VERIFIED', 'OFFICIAL_PRELIMINARY', 'OFFICIAL_RECTIFIED', 'SECONDARY', 'INCOMPLETE', 'SUPERSEDED')`,
    ),
    check(
      'contest_cutoff_obs_availability_check',
      sql`${table.dataAvailabilityStatus} IN ('NOT_RESEARCHED', 'SEARCHED_NOT_FOUND', 'NOT_PUBLISHED', 'DOCUMENT_INACCESSIBLE', 'INSUFFICIENT_DOCUMENT', 'VERIFIED_AVAILABLE')`,
    ),
    check(
      'contest_cutoff_obs_rank_check',
      sql`${table.rankPosition} IS NULL OR ${table.rankPosition} > 0`,
    ),
    check('contest_cutoff_obs_version_check', sql`${table.version} >= 1`),
    index('contest_cutoff_obs_lookup_idx').on(
      table.userId,
      table.contestId,
      table.roleId,
      table.localityId,
      table.modalityId,
      table.isCurrent,
    ),
  ],
);

export const contestSummonsEvents = pgTable(
  'contest_summons_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    contestId: uuid('contest_id')
      .notNull()
      .references(() => historicalContests.id, { onDelete: 'cascade' }),
    roleId: uuid('role_id').references(() => contestRoles.id, { onDelete: 'cascade' }),
    localityId: uuid('locality_id')
      .notNull()
      .references(() => contestLocalities.id, { onDelete: 'cascade' }),
    modalityId: uuid('modality_id')
      .notNull()
      .references(() => contestModalities.id, { onDelete: 'cascade' }),
    externalKey: text('external_key'),
    originalEventType: text('original_event_type'),
    documentRef: text('document_ref'),
    eventType: text('event_type').notNull(),
    eventDate: date('event_date'),
    publishedAt: date('published_at'),
    label: text('label').notNull(),
    reachedRankPosition: integer('reached_rank_position'),
    reachedScore: numeric('reached_score', { precision: 10, scale: 4 }),
    summonedCount: integer('summoned_count'),
    additionalVacanciesCount: integer('additional_vacancies_count'),
    alternationNote: text('alternation_note'),
    verificationStatus: text('verification_status').notNull().default('PENDING_REVIEW'),
    sourceId: uuid('source_id').references(() => contestSources.id, {
      onDelete: 'set null',
    }),
    importBatchId: uuid('import_batch_id').references(() => historicalImportBatches.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'contest_summons_events_type_check',
      sql`${table.eventType} IN ('SUMMONS', 'STAGE_SUMMONS', 'INTEREST_CONFIRMATION', 'APPOINTMENT', 'SWEARING_IN', 'WITHDRAWAL', 'ELIMINATION', 'RECLASSIFICATION', 'VACANCY_EXPANSION', 'ADDITIONAL_PROVISION', 'VALIDITY_EXTENSION', 'OTHER')`,
    ),
    check(
      'contest_summons_events_verification_check',
      sql`${table.verificationStatus} IN ('PENDING_REVIEW', 'OFFICIAL_VERIFIED', 'OFFICIAL_PRELIMINARY', 'OFFICIAL_RECTIFIED', 'SECONDARY', 'INCOMPLETE', 'SUPERSEDED')`,
    ),
    check(
      'contest_summons_events_rank_check',
      sql`${table.reachedRankPosition} IS NULL OR ${table.reachedRankPosition} > 0`,
    ),
    index('contest_summons_events_lookup_idx').on(
      table.userId,
      table.contestId,
      table.roleId,
      table.localityId,
      table.modalityId,
      table.eventDate,
    ),
  ],
);

/**
 * Distribuicao estritamente anonimizada de notas e posicoes para estimativa de faixa de classificacao (Nivel 2).
 * Proibido armazenar nome, CPF, numero de inscricao ou qualquer dado pessoal identificavel (§16).
 */
export const contestScoreDistributions = pgTable(
  'contest_score_distributions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    contestId: uuid('contest_id')
      .notNull()
      .references(() => historicalContests.id, { onDelete: 'cascade' }),
    roleId: uuid('role_id')
      .notNull()
      .references(() => contestRoles.id, { onDelete: 'cascade' }),
    localityId: uuid('locality_id')
      .notNull()
      .references(() => contestLocalities.id, { onDelete: 'cascade' }),
    modalityId: uuid('modality_id')
      .notNull()
      .references(() => contestModalities.id, { onDelete: 'cascade' }),
    scoreScope: text('score_scope').notNull().default('OBJECTIVE'),
    maxScore: numeric('max_score', { precision: 10, scale: 4 }),
    rankPosition: integer('rank_position').notNull(),
    scoreValue: numeric('score_value', { precision: 10, scale: 4 }).notNull(),
    verificationStatus: text('verification_status').notNull().default('OFFICIAL_VERIFIED'),
    sourceId: uuid('source_id').references(() => contestSources.id, {
      onDelete: 'set null',
    }),
    importBatchId: uuid('import_batch_id').references(() => historicalImportBatches.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'contest_score_dist_scope_check',
      sql`${table.scoreScope} IN ('OBJECTIVE', 'DISCURSIVE', 'TITLES', 'PRACTICAL', 'FINAL_WEIGHTED', 'STAGE_SCORE')`,
    ),
    check('contest_score_dist_rank_check', sql`${table.rankPosition} > 0`),
    check(
      'contest_score_dist_verification_check',
      sql`${table.verificationStatus} IN ('PENDING_REVIEW', 'OFFICIAL_VERIFIED', 'OFFICIAL_PRELIMINARY', 'OFFICIAL_RECTIFIED', 'SECONDARY', 'INCOMPLETE', 'SUPERSEDED')`,
    ),
    index('contest_score_dist_lookup_idx').on(
      table.userId,
      table.contestId,
      table.roleId,
      table.localityId,
      table.modalityId,
      table.scoreScope,
    ),
  ],
);

export const contestScoringRules = pgTable(
  'contest_scoring_rules',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    contestId: uuid('contest_id')
      .notNull()
      .references(() => historicalContests.id, { onDelete: 'cascade' }),
    roleId: uuid('role_id').references(() => contestRoles.id, { onDelete: 'cascade' }),
    externalKey: text('external_key'),
    stageName: text('stage_name').notNull(),
    scoreType: text('score_type').notNull(),
    maxScore: numeric('max_score', { precision: 10, scale: 4 }),
    minScore: numeric('min_score', { precision: 10, scale: 4 }),
    questionCount: integer('question_count'),
    formula: text('formula'),
    weightsJson: jsonb('weights_json'),
    wrongAnswerHandling: text('wrong_answer_handling'),
    blankAnswerHandling: text('blank_answer_handling'),
    comparabilityClass: text('comparability_class'),
    sourceId: uuid('source_id').references(() => contestSources.id, { onDelete: 'set null' }),
    importBatchId: uuid('import_batch_id').references(() => historicalImportBatches.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('contest_scoring_rules_lookup_idx').on(table.userId, table.contestId, table.externalKey),
  ],
);

/**
 * Tabela de staging/pendencias/classificacoes agregadas para preservar 100% da rastreabilidade
 * sem descartar registros silenciosamente nem poluir as tabelas oficiais do simulador (§8.11).
 */
export const historicalStagingRecords = pgTable(
  'historical_staging_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    importBatchId: uuid('import_batch_id').references(() => historicalImportBatches.id, {
      onDelete: 'set null',
    }),
    recordKind: text('record_kind').notNull(),
    externalKey: text('external_key'),
    status: text('status').notNull().default('PENDING_REVIEW'),
    reason: text('reason'),
    rawPayloadJson: jsonb('raw_payload_json').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'historical_staging_kind_check',
      sql`${table.recordKind} IN ('AGGREGATE_CLASSIFICATION', 'PENDING_ITEM', 'INCONSISTENCY', 'DUPLICATE', 'CONFLICT', 'REJECTED')`,
    ),
    check(
      'historical_staging_status_check',
      sql`${table.status} IN ('PENDING_REVIEW', 'RESOLVED', 'IGNORED', 'WAITING_OFFICIAL_SOURCE')`,
    ),
    index('historical_staging_user_kind_idx').on(table.userId, table.recordKind, table.status),
  ],
);

export type HistoricalContestRecord = typeof historicalContests.$inferSelect;
export type ContestCutoffObservationRecord = typeof contestCutoffObservations.$inferSelect;
export type ContestSummonsEventRecord = typeof contestSummonsEvents.$inferSelect;
export type ContestScoringRuleRecord = typeof contestScoringRules.$inferSelect;
export type HistoricalStagingRecord = typeof historicalStagingRecords.$inferSelect;
