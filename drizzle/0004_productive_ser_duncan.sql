ALTER TABLE "exam_evaluations" ADD COLUMN "details_snapshot_json" jsonb;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "institution" text;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "exam_year" integer;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "exams_user_archived_taken_idx" ON "exams" USING btree ("user_id","archived_at","taken_at");--> statement-breakpoint
ALTER TABLE "exams" ADD CONSTRAINT "exams_exam_year_check" CHECK ("exams"."exam_year" IS NULL OR ("exams"."exam_year" >= 1980 AND "exams"."exam_year" <= 2100));