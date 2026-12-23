CREATE TABLE "qb_answer_key_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"answer_key_version_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"accepted_answer_json" jsonb,
	"is_void" boolean DEFAULT false NOT NULL,
	"void_reason" text,
	"notes" text,
	CONSTRAINT "qb_answer_key_items_version_question_unique" UNIQUE("answer_key_version_id","question_id")
);
--> statement-breakpoint
CREATE TABLE "qb_answer_key_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"exam_id" uuid NOT NULL,
	"version_type" text DEFAULT 'DEFINITIVE' NOT NULL,
	"label" text NOT NULL,
	"published_at" date,
	"is_current" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qb_answer_key_versions_type_check" CHECK ("qb_answer_key_versions"."version_type" IN ('PRELIMINARY', 'DEFINITIVE', 'RECTIFIED', 'FINAL'))
);
--> statement-breakpoint
CREATE TABLE "qb_booklets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"exam_id" uuid NOT NULL,
	"code" text NOT NULL,
	"label" text NOT NULL,
	"color" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qb_booklets_exam_code_unique" UNIQUE("exam_id","code")
);
--> statement-breakpoint
CREATE TABLE "qb_materials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"exam_id" uuid,
	"material_key" text NOT NULL,
	"material_type" text DEFAULT 'TEXT' NOT NULL,
	"title" text,
	"content" text NOT NULL,
	"content_hash" text NOT NULL,
	"source_document_id" uuid,
	"page_range" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qb_materials_type_check" CHECK ("qb_materials"."material_type" IN ('TEXT', 'HYPOTHETICAL', 'INSTRUCTION', 'TABLE', 'IMAGE_REF', 'FORMULA', 'OTHER'))
);
--> statement-breakpoint
CREATE TABLE "qb_question_materials" (
	"question_id" uuid NOT NULL,
	"material_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "qb_question_materials_pk" PRIMARY KEY("question_id","material_id")
);
--> statement-breakpoint
CREATE TABLE "qb_question_occurrences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"exam_id" uuid NOT NULL,
	"booklet_id" uuid,
	"source_document_id" uuid,
	"legacy_exam_question_id" uuid,
	"import_batch_id" uuid,
	"question_number" integer NOT NULL,
	"page_reference" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qb_question_occurrences_number_positive_check" CHECK ("qb_question_occurrences"."question_number" > 0)
);
--> statement-breakpoint
CREATE TABLE "qb_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"question_type" text NOT NULL,
	"statement" text NOT NULL,
	"options_json" jsonb,
	"complementary_json" jsonb,
	"board" text,
	"institution" text,
	"contest_name" text,
	"position_name" text,
	"exam_year" integer,
	"content_hash" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qb_questions_type_check" CHECK ("qb_questions"."question_type" IN ('TRUE_FALSE', 'SINGLE_CHOICE', 'MULTIPLE_SELECT', 'NUMERIC', 'DISCURSIVE', 'MATCHING', 'ORDERING', 'FILL_IN', 'OTHER'))
);
--> statement-breakpoint
CREATE TABLE "qb_source_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"exam_id" uuid,
	"doc_key" text NOT NULL,
	"doc_type" text DEFAULT 'OTHER' NOT NULL,
	"file_name" text NOT NULL,
	"page_count" integer,
	"storage_ref" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qb_source_documents_type_check" CHECK ("qb_source_documents"."doc_type" IN ('BOOKLET', 'OFFICIAL_KEY', 'USER_ANSWERS', 'OTHER'))
);
--> statement-breakpoint
CREATE TABLE "qb_user_attempt_answers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"attempt_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"answer_state" text DEFAULT 'MISSING' NOT NULL,
	"response_json" jsonb,
	"outcome" text,
	"awarded_points" numeric(10, 4),
	"answered_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qb_user_attempt_answers_unique" UNIQUE("attempt_id","question_id"),
	CONSTRAINT "qb_user_attempt_answers_state_check" CHECK ("qb_user_attempt_answers"."answer_state" IN ('ANSWERED', 'BLANK', 'MISSING', 'ILLEGIBLE'))
);
--> statement-breakpoint
CREATE TABLE "qb_user_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"exam_id" uuid NOT NULL,
	"booklet_id" uuid,
	"answer_key_version_id" uuid,
	"status" text DEFAULT 'IN_PROGRESS' NOT NULL,
	"net_score" numeric(10, 4),
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "qb_user_attempts_status_check" CHECK ("qb_user_attempts"."status" IN ('IN_PROGRESS', 'COMPLETED', 'ARCHIVED'))
);
--> statement-breakpoint
ALTER TABLE "qb_answer_key_items" ADD CONSTRAINT "qb_answer_key_items_answer_key_version_id_qb_answer_key_versions_id_fk" FOREIGN KEY ("answer_key_version_id") REFERENCES "public"."qb_answer_key_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_answer_key_items" ADD CONSTRAINT "qb_answer_key_items_question_id_qb_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."qb_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_answer_key_versions" ADD CONSTRAINT "qb_answer_key_versions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_answer_key_versions" ADD CONSTRAINT "qb_answer_key_versions_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_booklets" ADD CONSTRAINT "qb_booklets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_booklets" ADD CONSTRAINT "qb_booklets_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_materials" ADD CONSTRAINT "qb_materials_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_materials" ADD CONSTRAINT "qb_materials_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_materials" ADD CONSTRAINT "qb_materials_source_document_id_qb_source_documents_id_fk" FOREIGN KEY ("source_document_id") REFERENCES "public"."qb_source_documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_question_materials" ADD CONSTRAINT "qb_question_materials_question_id_qb_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."qb_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_question_materials" ADD CONSTRAINT "qb_question_materials_material_id_qb_materials_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."qb_materials"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_question_occurrences" ADD CONSTRAINT "qb_question_occurrences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_question_occurrences" ADD CONSTRAINT "qb_question_occurrences_question_id_qb_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."qb_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_question_occurrences" ADD CONSTRAINT "qb_question_occurrences_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_question_occurrences" ADD CONSTRAINT "qb_question_occurrences_booklet_id_qb_booklets_id_fk" FOREIGN KEY ("booklet_id") REFERENCES "public"."qb_booklets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_question_occurrences" ADD CONSTRAINT "qb_question_occurrences_source_document_id_qb_source_documents_id_fk" FOREIGN KEY ("source_document_id") REFERENCES "public"."qb_source_documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_question_occurrences" ADD CONSTRAINT "qb_question_occurrences_legacy_exam_question_id_exam_questions_id_fk" FOREIGN KEY ("legacy_exam_question_id") REFERENCES "public"."exam_questions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_question_occurrences" ADD CONSTRAINT "qb_question_occurrences_import_batch_id_import_batches_id_fk" FOREIGN KEY ("import_batch_id") REFERENCES "public"."import_batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_questions" ADD CONSTRAINT "qb_questions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_source_documents" ADD CONSTRAINT "qb_source_documents_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_source_documents" ADD CONSTRAINT "qb_source_documents_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_user_attempt_answers" ADD CONSTRAINT "qb_user_attempt_answers_attempt_id_qb_user_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."qb_user_attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_user_attempt_answers" ADD CONSTRAINT "qb_user_attempt_answers_question_id_qb_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."qb_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_user_attempts" ADD CONSTRAINT "qb_user_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_user_attempts" ADD CONSTRAINT "qb_user_attempts_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_user_attempts" ADD CONSTRAINT "qb_user_attempts_booklet_id_qb_booklets_id_fk" FOREIGN KEY ("booklet_id") REFERENCES "public"."qb_booklets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qb_user_attempts" ADD CONSTRAINT "qb_user_attempts_answer_key_version_id_qb_answer_key_versions_id_fk" FOREIGN KEY ("answer_key_version_id") REFERENCES "public"."qb_answer_key_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "qb_answer_key_versions_exam_idx" ON "qb_answer_key_versions" USING btree ("user_id","exam_id","is_current");--> statement-breakpoint
CREATE INDEX "qb_booklets_user_exam_idx" ON "qb_booklets" USING btree ("user_id","exam_id");--> statement-breakpoint
CREATE INDEX "qb_materials_user_hash_idx" ON "qb_materials" USING btree ("user_id","content_hash");--> statement-breakpoint
CREATE INDEX "qb_materials_user_exam_idx" ON "qb_materials" USING btree ("user_id","exam_id");--> statement-breakpoint
CREATE INDEX "qb_question_occurrences_exam_idx" ON "qb_question_occurrences" USING btree ("user_id","exam_id","question_number");--> statement-breakpoint
CREATE INDEX "qb_question_occurrences_question_idx" ON "qb_question_occurrences" USING btree ("user_id","question_id");--> statement-breakpoint
CREATE INDEX "qb_questions_user_hash_idx" ON "qb_questions" USING btree ("user_id","content_hash");--> statement-breakpoint
CREATE INDEX "qb_questions_filter_idx" ON "qb_questions" USING btree ("user_id","board","exam_year","question_type");--> statement-breakpoint
CREATE INDEX "qb_source_documents_user_exam_idx" ON "qb_source_documents" USING btree ("user_id","exam_id");--> statement-breakpoint
CREATE INDEX "qb_user_attempts_user_exam_idx" ON "qb_user_attempts" USING btree ("user_id","exam_id");