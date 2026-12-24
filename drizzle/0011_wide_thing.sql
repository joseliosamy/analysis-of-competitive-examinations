ALTER TABLE "taxonomy_suggestions" ADD COLUMN "target_canonical_node_id" uuid;--> statement-breakpoint
ALTER TABLE "taxonomy_suggestions" ADD COLUMN "rejection_reason" text;--> statement-breakpoint
ALTER TABLE "taxonomy_suggestions" ADD CONSTRAINT "taxonomy_suggestions_target_canonical_node_id_canonical_topic_nodes_id_fk" FOREIGN KEY ("target_canonical_node_id") REFERENCES "public"."canonical_topic_nodes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "qb_answer_key_items_question_idx" ON "qb_answer_key_items" USING btree ("question_id");--> statement-breakpoint
CREATE INDEX "qb_question_occurrences_question_only_idx" ON "qb_question_occurrences" USING btree ("question_id");--> statement-breakpoint
CREATE INDEX "qb_question_occurrences_legacy_q_idx" ON "qb_question_occurrences" USING btree ("legacy_exam_question_id");--> statement-breakpoint
CREATE INDEX "qb_questions_global_filter_idx" ON "qb_questions" USING btree ("board","exam_year","question_type");--> statement-breakpoint
CREATE INDEX "qb_questions_content_hash_idx" ON "qb_questions" USING btree ("content_hash");--> statement-breakpoint
CREATE INDEX "qb_source_documents_exam_idx" ON "qb_source_documents" USING btree ("exam_id");