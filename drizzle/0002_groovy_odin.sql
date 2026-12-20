ALTER TABLE "import_batches" ADD COLUMN "prompt_version" text;--> statement-breakpoint
ALTER TABLE "import_batches" ADD COLUMN "input_method" text DEFAULT 'DIRECT_PASTE' NOT NULL;--> statement-breakpoint
ALTER TABLE "import_batches" ADD COLUMN "file_name" text;--> statement-breakpoint
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_input_method_check" CHECK ("import_batches"."input_method" IN ('FILE_UPLOAD', 'DIRECT_PASTE'));