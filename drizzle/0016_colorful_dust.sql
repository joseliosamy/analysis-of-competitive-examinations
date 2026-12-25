CREATE TABLE "page_access_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"path" varchar(160) NOT NULL,
	"user_id" uuid,
	"visitor_key" varchar(64) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "page_access_events" ADD CONSTRAINT "page_access_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "page_access_events_created_desc_idx" ON "page_access_events" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "page_access_events_path_created_desc_idx" ON "page_access_events" USING btree ("path","created_at" DESC NULLS LAST);