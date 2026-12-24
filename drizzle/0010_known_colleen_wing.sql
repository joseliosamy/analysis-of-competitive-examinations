CREATE TABLE "canonical_subjects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"normalized_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "canonical_subjects_normalized_name_unique" UNIQUE("normalized_name")
);
--> statement-breakpoint
CREATE TABLE "canonical_topic_nodes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subject_id" uuid NOT NULL,
	"parent_id" uuid,
	"name" text NOT NULL,
	"normalized_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "canonical_topic_nodes_unique_path" UNIQUE NULLS NOT DISTINCT("subject_id","parent_id","normalized_name")
);
--> statement-breakpoint
CREATE TABLE "processing_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"exam_id" uuid,
	"status" text DEFAULT 'UPLOADED' NOT NULL,
	"answer_input_mode" text DEFAULT 'MANUAL' NOT NULL,
	"exam_file_sha256" text,
	"key_file_sha256" text,
	"reused_exam_source" boolean DEFAULT false NOT NULL,
	"storage_keys_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"progress_json" jsonb DEFAULT '{"stage":"UPLOADED","completedSteps":[]}'::jsonb NOT NULL,
	"draft_payload_json" jsonb,
	"omr_crops_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"warnings_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"error_log" text,
	"retry_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "processing_jobs_status_check" CHECK ("processing_jobs"."status" IN ('UPLOADED', 'EXTRACTING_PDF', 'EXTRACTING_KEY', 'READING_OMR', 'CLASSIFYING', 'READY_FOR_REVIEW', 'COMMITTED', 'FAILED')),
	CONSTRAINT "processing_jobs_answer_mode_check" CHECK ("processing_jobs"."answer_input_mode" IN ('OMR', 'TEXT', 'MANUAL')),
	CONSTRAINT "processing_jobs_retry_non_negative_check" CHECK ("processing_jobs"."retry_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "taxonomy_suggestions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"question_number" integer NOT NULL,
	"suggested_subject" text NOT NULL,
	"suggested_path_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"confidence" text DEFAULT 'MEDIUM' NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"reviewed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "taxonomy_suggestions_confidence_check" CHECK ("taxonomy_suggestions"."confidence" IN ('HIGH', 'MEDIUM', 'LOW')),
	CONSTRAINT "taxonomy_suggestions_status_check" CHECK ("taxonomy_suggestions"."status" IN ('PENDING', 'APPROVED', 'MERGED', 'REJECTED'))
);
--> statement-breakpoint
ALTER TABLE "qb_source_documents" ADD COLUMN "file_sha256" text;--> statement-breakpoint
ALTER TABLE "canonical_topic_nodes" ADD CONSTRAINT "canonical_topic_nodes_subject_id_canonical_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."canonical_subjects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "canonical_topic_nodes" ADD CONSTRAINT "canonical_topic_nodes_parent_id_canonical_topic_nodes_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."canonical_topic_nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "processing_jobs" ADD CONSTRAINT "processing_jobs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "processing_jobs" ADD CONSTRAINT "processing_jobs_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "taxonomy_suggestions" ADD CONSTRAINT "taxonomy_suggestions_job_id_processing_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."processing_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "taxonomy_suggestions" ADD CONSTRAINT "taxonomy_suggestions_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "canonical_subjects_normalized_idx" ON "canonical_subjects" USING btree ("normalized_name");--> statement-breakpoint
CREATE INDEX "canonical_topic_nodes_subject_idx" ON "canonical_topic_nodes" USING btree ("subject_id","parent_id");--> statement-breakpoint
CREATE INDEX "processing_jobs_user_created_idx" ON "processing_jobs" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "processing_jobs_user_status_idx" ON "processing_jobs" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "processing_jobs_exam_sha_idx" ON "processing_jobs" USING btree ("exam_file_sha256");--> statement-breakpoint
CREATE INDEX "taxonomy_suggestions_job_idx" ON "taxonomy_suggestions" USING btree ("job_id","question_number");--> statement-breakpoint
CREATE INDEX "taxonomy_suggestions_status_idx" ON "taxonomy_suggestions" USING btree ("status");--> statement-breakpoint
CREATE INDEX "qb_source_documents_file_sha_idx" ON "qb_source_documents" USING btree ("file_sha256");