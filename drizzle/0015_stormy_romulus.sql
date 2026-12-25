CREATE INDEX "exams_user_created_desc_idx" ON "exams" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "exam_questions_user_exam_number_idx" ON "exam_questions" USING btree ("user_id","exam_id","question_number");--> statement-breakpoint
CREATE INDEX "question_classifications_user_primary_q_idx" ON "question_classifications" USING btree ("user_id","is_primary","exam_question_id");--> statement-breakpoint
CREATE INDEX "qb_answer_key_versions_exam_current_idx" ON "qb_answer_key_versions" USING btree ("exam_id","is_current");--> statement-breakpoint
CREATE INDEX "qb_question_occurrences_exam_number_idx" ON "qb_question_occurrences" USING btree ("exam_id","question_number");--> statement-breakpoint
CREATE INDEX "qb_user_attempts_user_started_desc_idx" ON "qb_user_attempts" USING btree ("user_id","started_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "user_question_responses_question_key_idx" ON "user_question_responses" USING btree ("question_key");--> statement-breakpoint
CREATE INDEX "user_question_responses_user_source_q_idx" ON "user_question_responses" USING btree ("user_id","source_question_id");--> statement-breakpoint
CREATE INDEX "processing_jobs_user_created_desc_idx" ON "processing_jobs" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "taxonomy_suggestions_status_created_desc_idx" ON "taxonomy_suggestions" USING btree ("status","created_at" DESC NULLS LAST);