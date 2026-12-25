ALTER TABLE "integration_usage_events" DROP CONSTRAINT "integration_usage_events_provider_check";--> statement-breakpoint
ALTER TABLE "integration_limits_config" ADD COLUMN "vision_monthly_pages_limit" integer DEFAULT 1000 NOT NULL;--> statement-breakpoint
ALTER TABLE "integration_limits_config" ADD COLUMN "vision_circuit_breaker_pct" integer DEFAULT 90 NOT NULL;--> statement-breakpoint
ALTER TABLE "integration_usage_events" ADD CONSTRAINT "integration_usage_events_provider_check" CHECK ("integration_usage_events"."provider" IN ('GEMINI', 'GOOGLE_VISION', 'R2', 'RENDER', 'VERCEL'));