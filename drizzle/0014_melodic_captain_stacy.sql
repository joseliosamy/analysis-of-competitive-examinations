ALTER TABLE "integration_usage_events" DROP CONSTRAINT "integration_usage_events_provider_check";--> statement-breakpoint
ALTER TABLE "integration_limits_config" ADD COLUMN "ocr_space_daily_request_limit" integer DEFAULT 500 NOT NULL;--> statement-breakpoint
ALTER TABLE "integration_limits_config" ADD COLUMN "ocr_space_monthly_request_limit" integer DEFAULT 25000 NOT NULL;--> statement-breakpoint
ALTER TABLE "integration_limits_config" ADD COLUMN "ocr_space_circuit_breaker_pct" integer DEFAULT 90 NOT NULL;--> statement-breakpoint
ALTER TABLE "integration_usage_events" ADD CONSTRAINT "integration_usage_events_provider_check" CHECK ("integration_usage_events"."provider" IN ('GEMINI', 'GOOGLE_VISION', 'OCR_SPACE', 'R2', 'RENDER', 'VERCEL'));