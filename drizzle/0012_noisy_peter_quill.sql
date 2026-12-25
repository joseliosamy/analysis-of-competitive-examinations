CREATE TABLE "integration_limits_config" (
	"id" text PRIMARY KEY DEFAULT 'default' NOT NULL,
	"gemini_daily_request_limit" integer DEFAULT 1000 NOT NULL,
	"gemini_daily_token_limit" integer DEFAULT 1000000 NOT NULL,
	"gemini_circuit_breaker_pct" integer DEFAULT 90 NOT NULL,
	"gemini_circuit_breaker_enabled" boolean DEFAULT true NOT NULL,
	"neon_storage_limit_mb" integer DEFAULT 512 NOT NULL,
	"r2_storage_limit_mb" integer DEFAULT 10240 NOT NULL,
	"r2_monthly_class_a_limit" integer DEFAULT 1000000 NOT NULL,
	"r2_monthly_class_b_limit" integer DEFAULT 10000000 NOT NULL,
	"render_monthly_hours_limit" integer DEFAULT 750 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid
);
--> statement-breakpoint
CREATE TABLE "integration_usage_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"operation" text NOT NULL,
	"status" text DEFAULT 'SUCCESS' NOT NULL,
	"requests_count" integer DEFAULT 1 NOT NULL,
	"input_tokens" integer,
	"output_tokens" integer,
	"bytes_delta" bigint,
	"duration_ms" integer,
	"metadata_json" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "integration_usage_events_provider_check" CHECK ("integration_usage_events"."provider" IN ('GEMINI', 'R2', 'RENDER', 'VERCEL')),
	CONSTRAINT "integration_usage_events_status_check" CHECK ("integration_usage_events"."status" IN ('SUCCESS', 'ERROR', 'RATE_LIMITED', 'BLOCKED_BY_LIMIT'))
);
--> statement-breakpoint
ALTER TABLE "integration_limits_config" ADD CONSTRAINT "integration_limits_config_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "integration_usage_events_provider_created_idx" ON "integration_usage_events" USING btree ("provider","created_at");--> statement-breakpoint
CREATE INDEX "integration_usage_events_created_idx" ON "integration_usage_events" USING btree ("created_at");