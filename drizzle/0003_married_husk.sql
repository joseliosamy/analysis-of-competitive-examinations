CREATE TABLE "exam_evaluations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"exam_id" uuid NOT NULL,
	"engine_version" text NOT NULL,
	"exam_version" integer NOT NULL,
	"trigger_reason" text DEFAULT 'MANUAL_EVALUATION' NOT NULL,
	"official_answers_hash" text NOT NULL,
	"scoring_snapshot_json" jsonb NOT NULL,
	"summary_json" jsonb NOT NULL,
	"evaluated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exam_evaluations_exam_version_check" CHECK ("exam_evaluations"."exam_version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "exam_evaluations" ADD CONSTRAINT "exam_evaluations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_evaluations" ADD CONSTRAINT "exam_evaluations_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "exam_evaluations_user_exam_idx" ON "exam_evaluations" USING btree ("user_id","exam_id","evaluated_at");