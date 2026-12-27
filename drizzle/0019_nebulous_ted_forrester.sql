ALTER TABLE "exams" ADD COLUMN "exam_key" text;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "source_url" text;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "collected_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "source_hash" text;--> statement-breakpoint
ALTER TABLE "exams" ADD CONSTRAINT "exams_exam_key_unique" UNIQUE("exam_key");