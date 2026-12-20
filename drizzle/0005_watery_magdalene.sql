CREATE TABLE "contest_cutoff_observations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"contest_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"locality_id" uuid NOT NULL,
	"modality_id" uuid NOT NULL,
	"observation_type" text NOT NULL,
	"stage_name" text DEFAULT 'Resultado Final' NOT NULL,
	"score_scope" text DEFAULT 'OBJECTIVE' NOT NULL,
	"score_value" numeric(10, 4),
	"max_score" numeric(10, 4),
	"formula_reference" text,
	"rank_position" integer,
	"applicable_vacancies" integer,
	"ranked_count" integer,
	"event_date" date,
	"published_at" date,
	"verification_status" text DEFAULT 'PENDING_REVIEW' NOT NULL,
	"data_availability_status" text DEFAULT 'VERIFIED_AVAILABLE' NOT NULL,
	"is_current" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"superseded_by_id" uuid,
	"retification_note" text,
	"source_id" uuid,
	"import_batch_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contest_cutoff_obs_type_check" CHECK ("contest_cutoff_observations"."observation_type" IN ('MINIMUM_PASSING_SCORE', 'IMMEDIATE_VACANCIES_CUTOFF', 'RESERVE_LIST_CUTOFF', 'LAST_RANKED', 'LAST_SUMMONED', 'LAST_APPOINTED', 'LAST_SWORN_IN', 'STAGE_REFERENCE', 'RANKED_COUNT')),
	CONSTRAINT "contest_cutoff_obs_scope_check" CHECK ("contest_cutoff_observations"."score_scope" IN ('OBJECTIVE', 'DISCURSIVE', 'TITLES', 'PRACTICAL', 'FINAL_WEIGHTED', 'STAGE_SCORE')),
	CONSTRAINT "contest_cutoff_obs_verification_check" CHECK ("contest_cutoff_observations"."verification_status" IN ('PENDING_REVIEW', 'OFFICIAL_VERIFIED', 'OFFICIAL_PRELIMINARY', 'OFFICIAL_RECTIFIED', 'SECONDARY', 'INCOMPLETE', 'SUPERSEDED')),
	CONSTRAINT "contest_cutoff_obs_availability_check" CHECK ("contest_cutoff_observations"."data_availability_status" IN ('NOT_RESEARCHED', 'SEARCHED_NOT_FOUND', 'NOT_PUBLISHED', 'DOCUMENT_INACCESSIBLE', 'INSUFFICIENT_DOCUMENT', 'VERIFIED_AVAILABLE')),
	CONSTRAINT "contest_cutoff_obs_rank_check" CHECK ("contest_cutoff_observations"."rank_position" IS NULL OR "contest_cutoff_observations"."rank_position" > 0),
	CONSTRAINT "contest_cutoff_obs_version_check" CHECK ("contest_cutoff_observations"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "contest_localities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"contest_id" uuid NOT NULL,
	"scope_level" text DEFAULT 'ASSIGNMENT_LOCALITY' NOT NULL,
	"name" text NOT NULL,
	"state_code" text,
	"region_name" text,
	"administrative_unit" text,
	"application_cities_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contest_localities_scope_check" CHECK ("contest_localities"."scope_level" IN ('NATIONAL', 'REGION', 'STATE', 'MUNICIPALITY', 'ADMIN_REGION', 'SPECIFIC_UNIT', 'ASSIGNMENT_LOCALITY'))
);
--> statement-breakpoint
CREATE TABLE "contest_modalities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"contest_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"alternation_rules_note" text,
	"is_default_wide_competition" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contest_roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"contest_id" uuid NOT NULL,
	"name" text NOT NULL,
	"code" text,
	"specialty" text,
	"area" text,
	"schooling" text,
	"workload" text,
	"requirements" text,
	"career" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contest_score_distributions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"contest_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"locality_id" uuid NOT NULL,
	"modality_id" uuid NOT NULL,
	"score_scope" text DEFAULT 'OBJECTIVE' NOT NULL,
	"max_score" numeric(10, 4),
	"rank_position" integer NOT NULL,
	"score_value" numeric(10, 4) NOT NULL,
	"verification_status" text DEFAULT 'OFFICIAL_VERIFIED' NOT NULL,
	"source_id" uuid,
	"import_batch_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contest_score_dist_scope_check" CHECK ("contest_score_distributions"."score_scope" IN ('OBJECTIVE', 'DISCURSIVE', 'TITLES', 'PRACTICAL', 'FINAL_WEIGHTED', 'STAGE_SCORE')),
	CONSTRAINT "contest_score_dist_rank_check" CHECK ("contest_score_distributions"."rank_position" > 0),
	CONSTRAINT "contest_score_dist_verification_check" CHECK ("contest_score_distributions"."verification_status" IN ('PENDING_REVIEW', 'OFFICIAL_VERIFIED', 'OFFICIAL_PRELIMINARY', 'OFFICIAL_RECTIFIED', 'SECONDARY', 'INCOMPLETE', 'SUPERSEDED'))
);
--> statement-breakpoint
CREATE TABLE "contest_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"contest_id" uuid NOT NULL,
	"source_category" text NOT NULL,
	"title" text NOT NULL,
	"url" text,
	"publisher" text,
	"published_at" date,
	"consulted_at" date,
	"page_or_section" text,
	"document_version" text,
	"extraction_notes" text,
	"availability_status" text DEFAULT 'VERIFIED_AVAILABLE' NOT NULL,
	"import_batch_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contest_sources_category_check" CHECK ("contest_sources"."source_category" IN ('OFFICIAL_DEFINITIVE', 'OFFICIAL_PRELIMINARY', 'OFFICIAL_RECTIFIED', 'SECONDARY', 'ESTIMATED', 'PENDING_VERIFICATION')),
	CONSTRAINT "contest_sources_availability_check" CHECK ("contest_sources"."availability_status" IN ('NOT_RESEARCHED', 'SEARCHED_NOT_FOUND', 'NOT_PUBLISHED', 'DOCUMENT_INACCESSIBLE', 'INSUFFICIENT_DOCUMENT', 'VERIFIED_AVAILABLE'))
);
--> statement-breakpoint
CREATE TABLE "contest_summons_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"contest_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"locality_id" uuid NOT NULL,
	"modality_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"event_date" date NOT NULL,
	"label" text NOT NULL,
	"reached_rank_position" integer,
	"reached_score" numeric(10, 4),
	"summoned_count" integer,
	"additional_vacancies_count" integer,
	"alternation_note" text,
	"verification_status" text DEFAULT 'PENDING_REVIEW' NOT NULL,
	"source_id" uuid,
	"import_batch_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contest_summons_events_type_check" CHECK ("contest_summons_events"."event_type" IN ('SUMMONS', 'STAGE_SUMMONS', 'INTEREST_CONFIRMATION', 'APPOINTMENT', 'SWEARING_IN', 'WITHDRAWAL', 'ELIMINATION', 'RECLASSIFICATION', 'VACANCY_EXPANSION', 'ADDITIONAL_PROVISION', 'VALIDITY_EXTENSION', 'OTHER')),
	CONSTRAINT "contest_summons_events_verification_check" CHECK ("contest_summons_events"."verification_status" IN ('PENDING_REVIEW', 'OFFICIAL_VERIFIED', 'OFFICIAL_PRELIMINARY', 'OFFICIAL_RECTIFIED', 'SECONDARY', 'INCOMPLETE', 'SUPERSEDED')),
	CONSTRAINT "contest_summons_events_rank_check" CHECK ("contest_summons_events"."reached_rank_position" IS NULL OR "contest_summons_events"."reached_rank_position" > 0)
);
--> statement-breakpoint
CREATE TABLE "contest_vacancies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"contest_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"locality_id" uuid NOT NULL,
	"modality_id" uuid NOT NULL,
	"immediate_vacancies" integer,
	"reserved_vacancies" integer,
	"reserve_list_limit" integer,
	"max_ranked_count" integer,
	"availability_status" text DEFAULT 'VERIFIED_AVAILABLE' NOT NULL,
	"source_id" uuid,
	"import_batch_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contest_vacancies_counts_check" CHECK (("contest_vacancies"."immediate_vacancies" IS NULL OR "contest_vacancies"."immediate_vacancies" >= 0) AND ("contest_vacancies"."reserved_vacancies" IS NULL OR "contest_vacancies"."reserved_vacancies" >= 0) AND ("contest_vacancies"."reserve_list_limit" IS NULL OR "contest_vacancies"."reserve_list_limit" >= 0) AND ("contest_vacancies"."max_ranked_count" IS NULL OR "contest_vacancies"."max_ranked_count" >= 0)),
	CONSTRAINT "contest_vacancies_availability_check" CHECK ("contest_vacancies"."availability_status" IN ('NOT_RESEARCHED', 'SEARCHED_NOT_FOUND', 'NOT_PUBLISHED', 'DOCUMENT_INACCESSIBLE', 'INSUFFICIENT_DOCUMENT', 'VERIFIED_AVAILABLE'))
);
--> statement-breakpoint
CREATE TABLE "historical_contests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"institution" text NOT NULL,
	"institution_acronym" text,
	"administrative_sphere" text DEFAULT 'FEDERAL' NOT NULL,
	"board" text,
	"edital_number" text,
	"edital_year" integer,
	"exam_year" integer NOT NULL,
	"exam_date" date,
	"homologation_date" date,
	"status" text DEFAULT 'UNKNOWN' NOT NULL,
	"validity_months" integer,
	"extension_date" date,
	"original_edital_url" text,
	"notes" text,
	"linked_exam_id" uuid,
	"import_batch_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "historical_contests_sphere_check" CHECK ("historical_contests"."administrative_sphere" IN ('FEDERAL', 'STATE', 'MUNICIPAL', 'DISTRICT', 'OTHER')),
	CONSTRAINT "historical_contests_status_check" CHECK ("historical_contests"."status" IN ('OPEN', 'IN_PROGRESS', 'HOMOLOGATED', 'EXTENDED', 'EXPIRED', 'SUSPENDED', 'UNKNOWN')),
	CONSTRAINT "historical_contests_exam_year_check" CHECK ("historical_contests"."exam_year" >= 1980 AND "historical_contests"."exam_year" <= 2100),
	CONSTRAINT "historical_contests_validity_check" CHECK ("historical_contests"."validity_months" IS NULL OR "historical_contests"."validity_months" > 0)
);
--> statement-breakpoint
CREATE TABLE "historical_import_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"schema_version" text NOT NULL,
	"prompt_version" text,
	"source_origin" text DEFAULT 'MANUAL_AI_RESEARCH' NOT NULL,
	"researched_at" date,
	"source_hash" text NOT NULL,
	"status" text DEFAULT 'PREVIEWED' NOT NULL,
	"raw_payload" jsonb NOT NULL,
	"summary_json" jsonb,
	"error_log" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"committed_at" timestamp with time zone,
	CONSTRAINT "historical_import_batches_status_check" CHECK ("historical_import_batches"."status" IN ('PREVIEWED', 'COMMITTING', 'COMMITTED', 'FAILED', 'CANCELLED'))
);
--> statement-breakpoint
ALTER TABLE "contest_cutoff_observations" ADD CONSTRAINT "contest_cutoff_observations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_cutoff_observations" ADD CONSTRAINT "contest_cutoff_observations_contest_id_historical_contests_id_fk" FOREIGN KEY ("contest_id") REFERENCES "public"."historical_contests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_cutoff_observations" ADD CONSTRAINT "contest_cutoff_observations_role_id_contest_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."contest_roles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_cutoff_observations" ADD CONSTRAINT "contest_cutoff_observations_locality_id_contest_localities_id_fk" FOREIGN KEY ("locality_id") REFERENCES "public"."contest_localities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_cutoff_observations" ADD CONSTRAINT "contest_cutoff_observations_modality_id_contest_modalities_id_fk" FOREIGN KEY ("modality_id") REFERENCES "public"."contest_modalities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_cutoff_observations" ADD CONSTRAINT "contest_cutoff_observations_source_id_contest_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."contest_sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_cutoff_observations" ADD CONSTRAINT "contest_cutoff_observations_import_batch_id_historical_import_batches_id_fk" FOREIGN KEY ("import_batch_id") REFERENCES "public"."historical_import_batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_localities" ADD CONSTRAINT "contest_localities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_localities" ADD CONSTRAINT "contest_localities_contest_id_historical_contests_id_fk" FOREIGN KEY ("contest_id") REFERENCES "public"."historical_contests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_modalities" ADD CONSTRAINT "contest_modalities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_modalities" ADD CONSTRAINT "contest_modalities_contest_id_historical_contests_id_fk" FOREIGN KEY ("contest_id") REFERENCES "public"."historical_contests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_roles" ADD CONSTRAINT "contest_roles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_roles" ADD CONSTRAINT "contest_roles_contest_id_historical_contests_id_fk" FOREIGN KEY ("contest_id") REFERENCES "public"."historical_contests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_score_distributions" ADD CONSTRAINT "contest_score_distributions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_score_distributions" ADD CONSTRAINT "contest_score_distributions_contest_id_historical_contests_id_fk" FOREIGN KEY ("contest_id") REFERENCES "public"."historical_contests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_score_distributions" ADD CONSTRAINT "contest_score_distributions_role_id_contest_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."contest_roles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_score_distributions" ADD CONSTRAINT "contest_score_distributions_locality_id_contest_localities_id_fk" FOREIGN KEY ("locality_id") REFERENCES "public"."contest_localities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_score_distributions" ADD CONSTRAINT "contest_score_distributions_modality_id_contest_modalities_id_fk" FOREIGN KEY ("modality_id") REFERENCES "public"."contest_modalities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_score_distributions" ADD CONSTRAINT "contest_score_distributions_source_id_contest_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."contest_sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_score_distributions" ADD CONSTRAINT "contest_score_distributions_import_batch_id_historical_import_batches_id_fk" FOREIGN KEY ("import_batch_id") REFERENCES "public"."historical_import_batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_sources" ADD CONSTRAINT "contest_sources_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_sources" ADD CONSTRAINT "contest_sources_contest_id_historical_contests_id_fk" FOREIGN KEY ("contest_id") REFERENCES "public"."historical_contests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_sources" ADD CONSTRAINT "contest_sources_import_batch_id_historical_import_batches_id_fk" FOREIGN KEY ("import_batch_id") REFERENCES "public"."historical_import_batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_summons_events" ADD CONSTRAINT "contest_summons_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_summons_events" ADD CONSTRAINT "contest_summons_events_contest_id_historical_contests_id_fk" FOREIGN KEY ("contest_id") REFERENCES "public"."historical_contests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_summons_events" ADD CONSTRAINT "contest_summons_events_role_id_contest_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."contest_roles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_summons_events" ADD CONSTRAINT "contest_summons_events_locality_id_contest_localities_id_fk" FOREIGN KEY ("locality_id") REFERENCES "public"."contest_localities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_summons_events" ADD CONSTRAINT "contest_summons_events_modality_id_contest_modalities_id_fk" FOREIGN KEY ("modality_id") REFERENCES "public"."contest_modalities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_summons_events" ADD CONSTRAINT "contest_summons_events_source_id_contest_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."contest_sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_summons_events" ADD CONSTRAINT "contest_summons_events_import_batch_id_historical_import_batches_id_fk" FOREIGN KEY ("import_batch_id") REFERENCES "public"."historical_import_batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_vacancies" ADD CONSTRAINT "contest_vacancies_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_vacancies" ADD CONSTRAINT "contest_vacancies_contest_id_historical_contests_id_fk" FOREIGN KEY ("contest_id") REFERENCES "public"."historical_contests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_vacancies" ADD CONSTRAINT "contest_vacancies_role_id_contest_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."contest_roles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_vacancies" ADD CONSTRAINT "contest_vacancies_locality_id_contest_localities_id_fk" FOREIGN KEY ("locality_id") REFERENCES "public"."contest_localities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_vacancies" ADD CONSTRAINT "contest_vacancies_modality_id_contest_modalities_id_fk" FOREIGN KEY ("modality_id") REFERENCES "public"."contest_modalities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_vacancies" ADD CONSTRAINT "contest_vacancies_source_id_contest_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."contest_sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_vacancies" ADD CONSTRAINT "contest_vacancies_import_batch_id_historical_import_batches_id_fk" FOREIGN KEY ("import_batch_id") REFERENCES "public"."historical_import_batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "historical_contests" ADD CONSTRAINT "historical_contests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "historical_contests" ADD CONSTRAINT "historical_contests_linked_exam_id_exams_id_fk" FOREIGN KEY ("linked_exam_id") REFERENCES "public"."exams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "historical_contests" ADD CONSTRAINT "historical_contests_import_batch_id_historical_import_batches_id_fk" FOREIGN KEY ("import_batch_id") REFERENCES "public"."historical_import_batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "historical_import_batches" ADD CONSTRAINT "historical_import_batches_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contest_cutoff_obs_lookup_idx" ON "contest_cutoff_observations" USING btree ("user_id","contest_id","role_id","locality_id","modality_id","is_current");--> statement-breakpoint
CREATE INDEX "contest_localities_user_contest_idx" ON "contest_localities" USING btree ("user_id","contest_id");--> statement-breakpoint
CREATE INDEX "contest_modalities_user_contest_idx" ON "contest_modalities" USING btree ("user_id","contest_id");--> statement-breakpoint
CREATE INDEX "contest_roles_user_contest_idx" ON "contest_roles" USING btree ("user_id","contest_id");--> statement-breakpoint
CREATE INDEX "contest_score_dist_lookup_idx" ON "contest_score_distributions" USING btree ("user_id","contest_id","role_id","locality_id","modality_id","score_scope");--> statement-breakpoint
CREATE INDEX "contest_sources_user_contest_idx" ON "contest_sources" USING btree ("user_id","contest_id");--> statement-breakpoint
CREATE INDEX "contest_summons_events_lookup_idx" ON "contest_summons_events" USING btree ("user_id","contest_id","role_id","locality_id","modality_id","event_date");--> statement-breakpoint
CREATE INDEX "contest_vacancies_lookup_idx" ON "contest_vacancies" USING btree ("user_id","contest_id","role_id","locality_id","modality_id");--> statement-breakpoint
CREATE INDEX "historical_contests_user_year_idx" ON "historical_contests" USING btree ("user_id","exam_year");--> statement-breakpoint
CREATE INDEX "historical_contests_user_inst_board_idx" ON "historical_contests" USING btree ("user_id","institution","board");--> statement-breakpoint
CREATE INDEX "historical_import_batches_user_hash_idx" ON "historical_import_batches" USING btree ("user_id","source_hash");--> statement-breakpoint
CREATE INDEX "historical_import_batches_user_created_idx" ON "historical_import_batches" USING btree ("user_id","created_at");