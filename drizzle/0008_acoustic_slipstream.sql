CREATE TABLE "user_question_responses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"question_key" text NOT NULL,
	"source_question_id" uuid,
	"answer_state" text NOT NULL,
	"selected_answer" text,
	"outcome" text NOT NULL,
	"attempts_count" integer DEFAULT 1 NOT NULL,
	"correct_count" integer DEFAULT 0 NOT NULL,
	"incorrect_count" integer DEFAULT 0 NOT NULL,
	"answered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_question_responses_user_key_unique" UNIQUE("user_id","question_key"),
	CONSTRAINT "user_question_responses_state_check" CHECK ("user_question_responses"."answer_state" IN ('ANSWERED', 'BLANK')),
	CONSTRAINT "user_question_responses_outcome_check" CHECK ("user_question_responses"."outcome" IN ('CORRECT', 'INCORRECT', 'BLANK', 'VOID'))
);
--> statement-breakpoint
ALTER TABLE "user_question_responses" ADD CONSTRAINT "user_question_responses_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_question_responses" ADD CONSTRAINT "user_question_responses_source_question_id_exam_questions_id_fk" FOREIGN KEY ("source_question_id") REFERENCES "public"."exam_questions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_question_responses_user_outcome_idx" ON "user_question_responses" USING btree ("user_id","outcome");--> statement-breakpoint
CREATE INDEX "user_question_responses_user_updated_idx" ON "user_question_responses" USING btree ("user_id","updated_at");