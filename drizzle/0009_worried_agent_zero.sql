CREATE TABLE "system_maintenance" (
	"id" text PRIMARY KEY DEFAULT 'default' NOT NULL,
	"global_maintenance" boolean DEFAULT false NOT NULL,
	"global_message" text,
	"sections_maintenance" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "role" text DEFAULT 'USER' NOT NULL;--> statement-breakpoint
ALTER TABLE "system_maintenance" ADD CONSTRAINT "system_maintenance_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_role_check" CHECK ("users"."role" IN ('USER', 'ADMIN'));