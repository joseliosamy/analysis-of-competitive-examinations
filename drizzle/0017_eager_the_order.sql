CREATE TABLE "filter_catalog_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category" text NOT NULL,
	"parent_id" uuid,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"is_folder" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "filter_catalog_items_category_slug_unique" UNIQUE("category","slug"),
	CONSTRAINT "filter_catalog_items_category_check" CHECK ("filter_catalog_items"."category" IN ('AREA', 'EDUCATION', 'DEGREE', 'REGION', 'BOARD'))
);
--> statement-breakpoint
CREATE TABLE "saved_filter_presets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"filters_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "study_folders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"icon" text,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "study_notebook_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"notebook_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "study_notebook_items_notebook_position_unique" UNIQUE("notebook_id","position"),
	CONSTRAINT "study_notebook_items_notebook_question_unique" UNIQUE("notebook_id","question_id"),
	CONSTRAINT "study_notebook_items_position_check" CHECK ("study_notebook_items"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "study_notebooks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"folder_id" uuid NOT NULL,
	"name" text NOT NULL,
	"filters_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"total_questions" integer DEFAULT 0 NOT NULL,
	"current_index" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "study_notebooks_total_questions_check" CHECK ("study_notebooks"."total_questions" >= 0),
	CONSTRAINT "study_notebooks_current_index_check" CHECK ("study_notebooks"."current_index" >= 0)
);
--> statement-breakpoint
CREATE TABLE "user_question_states" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"is_favorite" boolean DEFAULT false NOT NULL,
	"attempts_count" integer DEFAULT 0 NOT NULL,
	"correct_count" integer DEFAULT 0 NOT NULL,
	"last_answer" varchar(32),
	"last_is_correct" boolean,
	"personal_note" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_question_states_tenant_user_question_unique" UNIQUE("tenant_id","user_id","question_id"),
	CONSTRAINT "user_question_states_attempts_check" CHECK ("user_question_states"."attempts_count" >= 0),
	CONSTRAINT "user_question_states_correct_check" CHECK ("user_question_states"."correct_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "area_slug" text;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "education_level" text;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "degree_slug" text;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "sphere" text;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "state_uf" varchar(2);--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "municipality" text;--> statement-breakpoint
ALTER TABLE "qb_questions" ADD COLUMN "is_outdated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "qb_questions" ADD COLUMN "difficulty_level" text;--> statement-breakpoint
ALTER TABLE "qb_questions" ADD COLUMN "ai_commentary" text;--> statement-breakpoint
ALTER TABLE "filter_catalog_items" ADD CONSTRAINT "filter_catalog_items_parent_id_filter_catalog_items_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."filter_catalog_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_filter_presets" ADD CONSTRAINT "saved_filter_presets_tenant_id_users_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_filter_presets" ADD CONSTRAINT "saved_filter_presets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "study_folders" ADD CONSTRAINT "study_folders_tenant_id_users_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "study_folders" ADD CONSTRAINT "study_folders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "study_notebook_items" ADD CONSTRAINT "study_notebook_items_notebook_id_study_notebooks_id_fk" FOREIGN KEY ("notebook_id") REFERENCES "public"."study_notebooks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "study_notebook_items" ADD CONSTRAINT "study_notebook_items_question_id_qb_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."qb_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "study_notebooks" ADD CONSTRAINT "study_notebooks_tenant_id_users_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "study_notebooks" ADD CONSTRAINT "study_notebooks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "study_notebooks" ADD CONSTRAINT "study_notebooks_folder_id_study_folders_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."study_folders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_question_states" ADD CONSTRAINT "user_question_states_tenant_id_users_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_question_states" ADD CONSTRAINT "user_question_states_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_question_states" ADD CONSTRAINT "user_question_states_question_id_qb_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."qb_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "filter_catalog_items_tree_idx" ON "filter_catalog_items" USING btree ("category","parent_id","sort_order");--> statement-breakpoint
CREATE INDEX "saved_filter_presets_tenant_user_created_idx" ON "saved_filter_presets" USING btree ("tenant_id","user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "study_folders_tenant_user_deleted_idx" ON "study_folders" USING btree ("tenant_id","user_id","deleted_at");--> statement-breakpoint
CREATE INDEX "study_notebooks_tenant_folder_deleted_idx" ON "study_notebooks" USING btree ("tenant_id","folder_id","deleted_at");--> statement-breakpoint
CREATE INDEX "study_notebooks_tenant_user_deleted_idx" ON "study_notebooks" USING btree ("tenant_id","user_id","deleted_at");--> statement-breakpoint
CREATE INDEX "user_question_states_tenant_user_favorite_idx" ON "user_question_states" USING btree ("tenant_id","user_id","is_favorite");--> statement-breakpoint
CREATE INDEX "exams_area_slug_idx" ON "exams" USING btree ("area_slug");--> statement-breakpoint
CREATE INDEX "exams_education_level_idx" ON "exams" USING btree ("education_level");--> statement-breakpoint
CREATE INDEX "exams_sphere_state_uf_idx" ON "exams" USING btree ("sphere","state_uf");--> statement-breakpoint
CREATE INDEX "qb_questions_difficulty_idx" ON "qb_questions" USING btree ("difficulty_level");--> statement-breakpoint
CREATE INDEX "qb_questions_outdated_idx" ON "qb_questions" USING btree ("is_outdated");--> statement-breakpoint
ALTER TABLE "exams" ADD CONSTRAINT "exams_sphere_check" CHECK ("exams"."sphere" IS NULL OR "exams"."sphere" IN ('FEDERAL', 'ESTADUAL', 'MUNICIPAL'));--> statement-breakpoint
ALTER TABLE "qb_questions" ADD CONSTRAINT "qb_questions_difficulty_check" CHECK ("qb_questions"."difficulty_level" IS NULL OR "qb_questions"."difficulty_level" IN ('VERY_EASY', 'EASY', 'MEDIUM', 'HARD', 'VERY_HARD'));