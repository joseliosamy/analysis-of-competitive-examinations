CREATE TABLE "contest_scoring_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"contest_id" uuid NOT NULL,
	"role_id" uuid,
	"external_key" text,
	"stage_name" text NOT NULL,
	"score_type" text NOT NULL,
	"max_score" numeric(10, 4),
	"min_score" numeric(10, 4),
	"question_count" integer,
	"formula" text,
	"weights_json" jsonb,
	"wrong_answer_handling" text,
	"blank_answer_handling" text,
	"comparability_class" text,
	"source_id" uuid,
	"import_batch_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "historical_staging_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"import_batch_id" uuid,
	"record_kind" text NOT NULL,
	"external_key" text,
	"status" text DEFAULT 'PENDING_REVIEW' NOT NULL,
	"reason" text,
	"raw_payload_json" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "historical_staging_kind_check" CHECK ("historical_staging_records"."record_kind" IN ('AGGREGATE_CLASSIFICATION', 'PENDING_ITEM', 'INCONSISTENCY', 'DUPLICATE', 'CONFLICT', 'REJECTED')),
	CONSTRAINT "historical_staging_status_check" CHECK ("historical_staging_records"."status" IN ('PENDING_REVIEW', 'RESOLVED', 'IGNORED', 'WAITING_OFFICIAL_SOURCE'))
);
--> statement-breakpoint
ALTER TABLE "contest_cutoff_observations" DROP CONSTRAINT "contest_cutoff_obs_type_check";--> statement-breakpoint
ALTER TABLE "contest_summons_events" ALTER COLUMN "role_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "contest_summons_events" ALTER COLUMN "event_date" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "contest_vacancies" ALTER COLUMN "role_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "contest_cutoff_observations" ADD COLUMN "external_key" text;--> statement-breakpoint
ALTER TABLE "contest_cutoff_observations" ADD COLUMN "scoring_key" text;--> statement-breakpoint
ALTER TABLE "contest_cutoff_observations" ADD COLUMN "original_component" text;--> statement-breakpoint
ALTER TABLE "contest_localities" ADD COLUMN "external_key" text;--> statement-breakpoint
ALTER TABLE "contest_localities" ADD COLUMN "original_location_type" text;--> statement-breakpoint
ALTER TABLE "contest_localities" ADD COLUMN "municipality" text;--> statement-breakpoint
ALTER TABLE "contest_localities" ADD COLUMN "ibge_code" text;--> statement-breakpoint
ALTER TABLE "contest_localities" ADD COLUMN "gerencia_executiva" text;--> statement-breakpoint
ALTER TABLE "contest_roles" ADD COLUMN "external_key" text;--> statement-breakpoint
ALTER TABLE "contest_roles" ADD COLUMN "equivalence_group" text;--> statement-breakpoint
ALTER TABLE "contest_sources" ADD COLUMN "external_key" text;--> statement-breakpoint
ALTER TABLE "contest_sources" ADD COLUMN "document_type" text;--> statement-breakpoint
ALTER TABLE "contest_sources" ADD COLUMN "original_publication_date" text;--> statement-breakpoint
ALTER TABLE "contest_summons_events" ADD COLUMN "external_key" text;--> statement-breakpoint
ALTER TABLE "contest_summons_events" ADD COLUMN "original_event_type" text;--> statement-breakpoint
ALTER TABLE "contest_summons_events" ADD COLUMN "document_ref" text;--> statement-breakpoint
ALTER TABLE "contest_summons_events" ADD COLUMN "published_at" date;--> statement-breakpoint
ALTER TABLE "contest_vacancies" ADD COLUMN "external_key" text;--> statement-breakpoint
ALTER TABLE "contest_vacancies" ADD COLUMN "vacancy_scope" text;--> statement-breakpoint
ALTER TABLE "contest_vacancies" ADD COLUMN "additional_authorized_vacancies" integer;--> statement-breakpoint
ALTER TABLE "historical_contests" ADD COLUMN "external_key" text;--> statement-breakpoint
ALTER TABLE "historical_contests" ADD COLUMN "board_key" text;--> statement-breakpoint
ALTER TABLE "historical_contests" ADD COLUMN "institution_key" text;--> statement-breakpoint
ALTER TABLE "historical_contests" ADD COLUMN "domain_category" text;--> statement-breakpoint
ALTER TABLE "historical_contests" ADD COLUMN "original_status" text;--> statement-breakpoint
ALTER TABLE "contest_scoring_rules" ADD CONSTRAINT "contest_scoring_rules_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_scoring_rules" ADD CONSTRAINT "contest_scoring_rules_contest_id_historical_contests_id_fk" FOREIGN KEY ("contest_id") REFERENCES "public"."historical_contests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_scoring_rules" ADD CONSTRAINT "contest_scoring_rules_role_id_contest_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."contest_roles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_scoring_rules" ADD CONSTRAINT "contest_scoring_rules_source_id_contest_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."contest_sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_scoring_rules" ADD CONSTRAINT "contest_scoring_rules_import_batch_id_historical_import_batches_id_fk" FOREIGN KEY ("import_batch_id") REFERENCES "public"."historical_import_batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "historical_staging_records" ADD CONSTRAINT "historical_staging_records_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "historical_staging_records" ADD CONSTRAINT "historical_staging_records_import_batch_id_historical_import_batches_id_fk" FOREIGN KEY ("import_batch_id") REFERENCES "public"."historical_import_batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contest_scoring_rules_lookup_idx" ON "contest_scoring_rules" USING btree ("user_id","contest_id","external_key");--> statement-breakpoint
CREATE INDEX "historical_staging_user_kind_idx" ON "historical_staging_records" USING btree ("user_id","record_kind","status");--> statement-breakpoint
ALTER TABLE "contest_cutoff_observations" ADD CONSTRAINT "contest_cutoff_obs_type_check" CHECK ("contest_cutoff_observations"."observation_type" IN ('MINIMUM_PASSING_SCORE', 'IMMEDIATE_VACANCIES_CUTOFF', 'RESERVE_LIST_CUTOFF', 'LAST_RANKED', 'LAST_SUMMONED', 'LAST_APPOINTED', 'LAST_SWORN_IN', 'STAGE_REFERENCE', 'RANKED_COUNT', 'STATE_SUMMARY_CUTOFF', 'HISTORICAL_REFERENCE_SCORE'));