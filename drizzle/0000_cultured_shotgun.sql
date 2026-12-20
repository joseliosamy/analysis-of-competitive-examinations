CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"id_token" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"account_status" text DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_account_status_check" CHECK ("users"."account_status" IN ('ACTIVE', 'SUSPENDED'))
);
--> statement-breakpoint
CREATE TABLE "verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subjects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"normalized_name" text NOT NULL,
	"color_token" text,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subjects_user_normalized_name_unique" UNIQUE("user_id","normalized_name")
);
--> statement-breakpoint
CREATE TABLE "topic_node_closure" (
	"ancestor_id" uuid NOT NULL,
	"descendant_id" uuid NOT NULL,
	"depth" integer NOT NULL,
	CONSTRAINT "topic_node_closure_pk" PRIMARY KEY("ancestor_id","descendant_id"),
	CONSTRAINT "topic_node_closure_depth_check" CHECK ("topic_node_closure"."depth" >= 0)
);
--> statement-breakpoint
CREATE TABLE "topic_nodes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"subject_id" uuid NOT NULL,
	"parent_id" uuid,
	"name" text NOT NULL,
	"normalized_name" text NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "topic_nodes_sibling_unique" UNIQUE NULLS NOT DISTINCT("user_id","subject_id","parent_id","normalized_name"),
	CONSTRAINT "topic_nodes_no_self_parent_check" CHECK ("topic_nodes"."id" <> "topic_nodes"."parent_id")
);
--> statement-breakpoint
CREATE TABLE "exam_subject_weights" (
	"exam_id" uuid NOT NULL,
	"subject_id" uuid NOT NULL,
	"weight" numeric(8, 4) DEFAULT '1.0000' NOT NULL,
	CONSTRAINT "exam_subject_weights_pk" PRIMARY KEY("exam_id","subject_id"),
	CONSTRAINT "exam_subject_weights_positive_check" CHECK ("exam_subject_weights"."weight" > 0)
);
--> statement-breakpoint
CREATE TABLE "exams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"contest_name" text,
	"board" text,
	"taken_at" date NOT NULL,
	"description" text,
	"expected_question_count" integer,
	"origin_type" text DEFAULT 'OWN_SIMULATED' NOT NULL,
	"evaluation_mode" text DEFAULT 'MULTIPLE_CHOICE' NOT NULL,
	"points_per_correct" numeric(8, 4) DEFAULT '1.0000' NOT NULL,
	"points_per_wrong" numeric(8, 4) DEFAULT '0.0000' NOT NULL,
	"points_per_blank" numeric(8, 4) DEFAULT '0.0000' NOT NULL,
	"void_policy" text DEFAULT 'EXCLUDE_FROM_TOTAL' NOT NULL,
	"allow_negative_score" boolean DEFAULT true NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exams_expected_count_check" CHECK ("exams"."expected_question_count" IS NULL OR "exams"."expected_question_count" > 0),
	CONSTRAINT "exams_origin_type_check" CHECK ("exams"."origin_type" IN ('OFFICIAL_CONTEST', 'OWN_SIMULATED', 'THIRD_PARTY_SIMULATED', 'PAST_EXAM', 'CUSTOM_EXAM')),
	CONSTRAINT "exams_evaluation_mode_check" CHECK ("exams"."evaluation_mode" IN ('MULTIPLE_CHOICE', 'TRUE_FALSE', 'MIXED')),
	CONSTRAINT "exams_points_correct_check" CHECK ("exams"."points_per_correct" >= 0),
	CONSTRAINT "exams_void_policy_check" CHECK ("exams"."void_policy" IN ('EXCLUDE_FROM_TOTAL', 'AWARD_ALL', 'CUSTOM_POINTS')),
	CONSTRAINT "exams_status_check" CHECK ("exams"."status" IN ('DRAFT', 'INCOMPLETE', 'ANALYZED', 'CORRECTED'))
);
--> statement-breakpoint
CREATE TABLE "scoring_presets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"points_per_correct" numeric(8, 4) DEFAULT '1.0000' NOT NULL,
	"points_per_wrong" numeric(8, 4) DEFAULT '0.0000' NOT NULL,
	"points_per_blank" numeric(8, 4) DEFAULT '0.0000' NOT NULL,
	"void_policy" text DEFAULT 'EXCLUDE_FROM_TOTAL' NOT NULL,
	"allow_negative_score" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "scoring_presets_points_correct_check" CHECK ("scoring_presets"."points_per_correct" >= 0),
	CONSTRAINT "scoring_presets_void_policy_check" CHECK ("scoring_presets"."void_policy" IN ('EXCLUDE_FROM_TOTAL', 'AWARD_ALL', 'CUSTOM_POINTS'))
);
--> statement-breakpoint
CREATE TABLE "import_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"exam_id" uuid,
	"schema_version" text NOT NULL,
	"source_hash" text NOT NULL,
	"import_mode" text DEFAULT 'CREATE_EXAM' NOT NULL,
	"status" text DEFAULT 'PREVIEWED' NOT NULL,
	"raw_payload" jsonb NOT NULL,
	"summary_json" jsonb,
	"error_log" jsonb,
	"question_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"committed_at" timestamp with time zone,
	CONSTRAINT "import_batches_mode_check" CHECK ("import_batches"."import_mode" IN ('CREATE_EXAM', 'UPDATE_EXISTING', 'APPEND')),
	CONSTRAINT "import_batches_status_check" CHECK ("import_batches"."status" IN ('PREVIEWED', 'COMMITTING', 'COMMITTED', 'FAILED', 'CANCELLED')),
	CONSTRAINT "import_batches_question_count_check" CHECK ("import_batches"."question_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "exam_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"exam_id" uuid NOT NULL,
	"question_number" integer NOT NULL,
	"question_type" text NOT NULL,
	"statement" text,
	"options_json" jsonb,
	"answer_state" text NOT NULL,
	"selected_answer" text,
	"official_answer" text,
	"is_void" boolean DEFAULT false NOT NULL,
	"void_custom_points" numeric(8, 4),
	"weight" numeric(8, 4) DEFAULT '1.0000' NOT NULL,
	"additional_info" jsonb,
	"needs_review" boolean DEFAULT false NOT NULL,
	"review_reason" text,
	"data_source" text DEFAULT 'MANUAL_ENTRY' NOT NULL,
	"import_batch_id" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exam_questions_exam_number_unique" UNIQUE("exam_id","question_number"),
	CONSTRAINT "exam_questions_number_positive_check" CHECK ("exam_questions"."question_number" > 0),
	CONSTRAINT "exam_questions_type_check" CHECK ("exam_questions"."question_type" IN ('MULTIPLE_CHOICE', 'TRUE_FALSE')),
	CONSTRAINT "exam_questions_answer_state_check" CHECK ("exam_questions"."answer_state" IN ('ANSWERED', 'BLANK', 'MISSING')),
	CONSTRAINT "exam_questions_answer_consistency_check" CHECK (("exam_questions"."answer_state" = 'ANSWERED' AND "exam_questions"."selected_answer" IS NOT NULL) OR ("exam_questions"."answer_state" IN ('BLANK', 'MISSING') AND "exam_questions"."selected_answer" IS NULL)),
	CONSTRAINT "exam_questions_weight_positive_check" CHECK ("exam_questions"."weight" > 0),
	CONSTRAINT "exam_questions_data_source_check" CHECK ("exam_questions"."data_source" IN ('JSON_IMPORT', 'MANUAL_ENTRY', 'MANUAL_EDIT'))
);
--> statement-breakpoint
CREATE TABLE "import_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_id" uuid NOT NULL,
	"question_number" integer NOT NULL,
	"validation_status" text NOT NULL,
	"validation_messages" jsonb,
	"raw_subject_name" text,
	"raw_topic_path" jsonb,
	"resolved_subject_id" uuid,
	"resolved_topic_node_id" uuid,
	"resolution_action" text DEFAULT 'UNCLASSIFIED' NOT NULL,
	"exam_question_id" uuid,
	CONSTRAINT "import_items_validation_status_check" CHECK ("import_items"."validation_status" IN ('VALID', 'WARNING', 'ERROR')),
	CONSTRAINT "import_items_resolution_action_check" CHECK ("import_items"."resolution_action" IN ('MATCHED', 'MAPPED_EXISTING', 'CREATED_NEW', 'UNCLASSIFIED'))
);
--> statement-breakpoint
CREATE TABLE "question_classifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"exam_question_id" uuid NOT NULL,
	"subject_id" uuid NOT NULL,
	"topic_node_id" uuid,
	"is_primary" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "question_classifications_exact_unique" UNIQUE NULLS NOT DISTINCT("exam_question_id","subject_id","topic_node_id")
);
--> statement-breakpoint
CREATE TABLE "audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"action" text NOT NULL,
	"before_json" jsonb,
	"after_json" jsonb,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subjects" ADD CONSTRAINT "subjects_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_node_closure" ADD CONSTRAINT "topic_node_closure_ancestor_id_topic_nodes_id_fk" FOREIGN KEY ("ancestor_id") REFERENCES "public"."topic_nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_node_closure" ADD CONSTRAINT "topic_node_closure_descendant_id_topic_nodes_id_fk" FOREIGN KEY ("descendant_id") REFERENCES "public"."topic_nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_nodes" ADD CONSTRAINT "topic_nodes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_nodes" ADD CONSTRAINT "topic_nodes_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_nodes" ADD CONSTRAINT "topic_nodes_parent_id_topic_nodes_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."topic_nodes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_subject_weights" ADD CONSTRAINT "exam_subject_weights_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_subject_weights" ADD CONSTRAINT "exam_subject_weights_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exams" ADD CONSTRAINT "exams_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scoring_presets" ADD CONSTRAINT "scoring_presets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_questions" ADD CONSTRAINT "exam_questions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_questions" ADD CONSTRAINT "exam_questions_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_questions" ADD CONSTRAINT "exam_questions_import_batch_id_import_batches_id_fk" FOREIGN KEY ("import_batch_id") REFERENCES "public"."import_batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_items" ADD CONSTRAINT "import_items_batch_id_import_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."import_batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_items" ADD CONSTRAINT "import_items_exam_question_id_exam_questions_id_fk" FOREIGN KEY ("exam_question_id") REFERENCES "public"."exam_questions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_classifications" ADD CONSTRAINT "question_classifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_classifications" ADD CONSTRAINT "question_classifications_exam_question_id_exam_questions_id_fk" FOREIGN KEY ("exam_question_id") REFERENCES "public"."exam_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_classifications" ADD CONSTRAINT "question_classifications_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_classifications" ADD CONSTRAINT "question_classifications_topic_node_id_topic_nodes_id_fk" FOREIGN KEY ("topic_node_id") REFERENCES "public"."topic_nodes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "accounts_user_id_idx" ON "accounts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_user_id_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_expires_at_idx" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "verifications_identifier_idx" ON "verifications" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "subjects_user_id_idx" ON "subjects" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "topic_node_closure_ancestor_depth_idx" ON "topic_node_closure" USING btree ("ancestor_id","depth","descendant_id");--> statement-breakpoint
CREATE INDEX "topic_node_closure_descendant_idx" ON "topic_node_closure" USING btree ("descendant_id","ancestor_id");--> statement-breakpoint
CREATE INDEX "topic_nodes_tree_idx" ON "topic_nodes" USING btree ("user_id","subject_id","parent_id");--> statement-breakpoint
CREATE INDEX "exams_user_taken_at_idx" ON "exams" USING btree ("user_id","taken_at");--> statement-breakpoint
CREATE INDEX "exams_user_board_contest_idx" ON "exams" USING btree ("user_id","board","contest_name");--> statement-breakpoint
CREATE INDEX "scoring_presets_user_id_idx" ON "scoring_presets" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "import_batches_user_hash_idx" ON "import_batches" USING btree ("user_id","source_hash");--> statement-breakpoint
CREATE INDEX "import_batches_user_created_idx" ON "import_batches" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "exam_questions_user_exam_idx" ON "exam_questions" USING btree ("user_id","exam_id");--> statement-breakpoint
CREATE INDEX "import_items_batch_id_idx" ON "import_items" USING btree ("batch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "question_classifications_primary_unique_idx" ON "question_classifications" USING btree ("exam_question_id") WHERE "question_classifications"."is_primary" = true;--> statement-breakpoint
CREATE INDEX "question_classifications_analytics_idx" ON "question_classifications" USING btree ("user_id","subject_id","topic_node_id","exam_question_id");--> statement-breakpoint
CREATE INDEX "audit_events_user_entity_idx" ON "audit_events" USING btree ("user_id","entity_type","entity_id","created_at");