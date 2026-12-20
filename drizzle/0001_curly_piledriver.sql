ALTER TABLE "subjects" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "subjects" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "topic_nodes" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "topic_nodes" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "subjects_user_sort_idx" ON "subjects" USING btree ("user_id","sort_order");--> statement-breakpoint
CREATE INDEX "topic_nodes_sibling_sort_idx" ON "topic_nodes" USING btree ("user_id","subject_id","parent_id","sort_order");--> statement-breakpoint
ALTER TABLE "subjects" ADD CONSTRAINT "subjects_sort_order_check" CHECK ("subjects"."sort_order" >= 0);--> statement-breakpoint
ALTER TABLE "topic_nodes" ADD CONSTRAINT "topic_nodes_sort_order_check" CHECK ("topic_nodes"."sort_order" >= 0);