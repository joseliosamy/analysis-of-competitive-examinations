CREATE TABLE "ai_quota_reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text DEFAULT 'GEMINI' NOT NULL,
	"job_id" uuid,
	"user_id" uuid,
	"operation" text NOT NULL,
	"reserved_requests" integer DEFAULT 1 NOT NULL,
	"reserved_tokens" integer DEFAULT 2000 NOT NULL,
	"actual_requests" integer,
	"actual_tokens" integer,
	"status" text DEFAULT 'RESERVED' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_quota_reservations_status_check" CHECK ("ai_quota_reservations"."status" IN ('RESERVED', 'COMMITTED', 'RELEASED', 'EXPIRED')),
	CONSTRAINT "ai_quota_reservations_positive_check" CHECK ("ai_quota_reservations"."reserved_requests" >= 0 AND "ai_quota_reservations"."reserved_tokens" >= 0)
);
--> statement-breakpoint
CREATE TABLE "board_scoring_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"board_key" text NOT NULL,
	"evaluation_mode" text NOT NULL,
	"scope" text DEFAULT 'BOARD_DEFAULT' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"points_correct" text DEFAULT '1.0000' NOT NULL,
	"points_wrong" text DEFAULT '0.0000' NOT NULL,
	"points_blank" text DEFAULT '0.0000' NOT NULL,
	"void_policy" text DEFAULT 'AWARD_ALL' NOT NULL,
	"allow_negative" boolean DEFAULT false NOT NULL,
	"source" text DEFAULT 'SYSTEM_CANONICAL' NOT NULL,
	"evidence" text,
	"verified" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "board_scoring_rules_eval_mode_check" CHECK ("board_scoring_rules"."evaluation_mode" IN ('TRUE_FALSE', 'SINGLE_CHOICE')),
	CONSTRAINT "board_scoring_rules_void_policy_check" CHECK ("board_scoring_rules"."void_policy" IN ('EXCLUDE_FROM_TOTAL', 'AWARD_ALL', 'CUSTOM_POINTS')),
	CONSTRAINT "board_scoring_rules_source_check" CHECK ("board_scoring_rules"."source" IN ('SYSTEM_CANONICAL', 'EXAM_INSTRUCTIONS', 'BOARD_DB', 'AI_INFERRED', 'ADMIN_VERIFIED'))
);
--> statement-breakpoint
CREATE TABLE "verified_ai_analyses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"analysis_type" text NOT NULL,
	"content_hash" text NOT NULL,
	"context_hash" text NOT NULL,
	"result_json" jsonb NOT NULL,
	"ai_confidence" text DEFAULT 'MEDIUM' NOT NULL,
	"verification_status" text DEFAULT 'UNVERIFIED' NOT NULL,
	"evidence_json" jsonb,
	"model_used" text,
	"hit_count" integer DEFAULT 0 NOT NULL,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "verified_ai_analyses_type_check" CHECK ("verified_ai_analyses"."analysis_type" IN ('SCORING_RULE', 'GAP_RECOVERY', 'DOUBT_RESOLUTION', 'BOOKLET_IDENTIFICATION')),
	CONSTRAINT "verified_ai_analyses_confidence_check" CHECK ("verified_ai_analyses"."ai_confidence" IN ('HIGH', 'MEDIUM', 'LOW')),
	CONSTRAINT "verified_ai_analyses_status_check" CHECK ("verified_ai_analyses"."verification_status" IN ('UNVERIFIED', 'AUTO_VERIFIED', 'HUMAN_VERIFIED', 'REJECTED'))
);
--> statement-breakpoint
ALTER TABLE "ai_quota_reservations" ADD CONSTRAINT "ai_quota_reservations_job_id_processing_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."processing_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_quota_reservations" ADD CONSTRAINT "ai_quota_reservations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_quota_reservations_active_idx" ON "ai_quota_reservations" USING btree ("provider","status","expires_at");--> statement-breakpoint
CREATE INDEX "ai_quota_reservations_job_idx" ON "ai_quota_reservations" USING btree ("job_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "board_scoring_rules_unique_key_idx" ON "board_scoring_rules" USING btree ("board_key","evaluation_mode","scope","version");--> statement-breakpoint
CREATE INDEX "board_scoring_rules_lookup_idx" ON "board_scoring_rules" USING btree ("board_key","evaluation_mode","verified");--> statement-breakpoint
CREATE UNIQUE INDEX "verified_ai_analyses_unique_hash_idx" ON "verified_ai_analyses" USING btree ("analysis_type","content_hash","context_hash");--> statement-breakpoint
CREATE INDEX "verified_ai_analyses_status_idx" ON "verified_ai_analyses" USING btree ("analysis_type","verification_status");