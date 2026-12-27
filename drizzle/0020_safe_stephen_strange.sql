CREATE TABLE "ingestor_remote_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"worker_id" text,
	"command" text NOT NULL,
	"args_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"requested_by" uuid,
	"exit_code" integer,
	"log_tail" text DEFAULT '' NOT NULL,
	"log_truncated" boolean DEFAULT false NOT NULL,
	"summary_json" jsonb,
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"last_log_at" timestamp with time zone,
	CONSTRAINT "ingestor_remote_runs_command_check" CHECK ("ingestor_remote_runs"."command" IN ('RUN_CYCLE', 'SPIDER_CANARY', 'PROMOTE_MEDIA', 'RECONCILE_TAXONOMY', 'SPIDER_RESUME', 'REPORT_SNAPSHOT')),
	CONSTRAINT "ingestor_remote_runs_status_check" CHECK ("ingestor_remote_runs"."status" IN ('PENDING', 'RUNNING', 'CANCEL_REQUESTED', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'TIMED_OUT'))
);
--> statement-breakpoint
CREATE TABLE "ingestor_workers" (
	"id" text PRIMARY KEY NOT NULL,
	"hostname" text NOT NULL,
	"app_version" text,
	"lake_root" text,
	"status" text DEFAULT 'ONLINE' NOT NULL,
	"current_run_id" uuid,
	"last_heartbeat_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_report_json" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ingestor_workers_status_check" CHECK ("ingestor_workers"."status" IN ('ONLINE', 'BUSY', 'OFFLINE'))
);
--> statement-breakpoint
ALTER TABLE "ingestor_remote_runs" ADD CONSTRAINT "ingestor_remote_runs_worker_id_ingestor_workers_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."ingestor_workers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingestor_remote_runs" ADD CONSTRAINT "ingestor_remote_runs_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ingestor_remote_runs_status_created_idx" ON "ingestor_remote_runs" USING btree ("status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ingestor_remote_runs_created_idx" ON "ingestor_remote_runs" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ingestor_workers_last_heartbeat_idx" ON "ingestor_workers" USING btree ("last_heartbeat_at" DESC NULLS LAST);