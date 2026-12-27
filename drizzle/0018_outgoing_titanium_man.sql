CREATE TABLE "question_comment_votes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"comment_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"vote" smallint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "question_comment_votes_comment_user_unique" UNIQUE("comment_id","user_id"),
	CONSTRAINT "question_comment_votes_value_check" CHECK ("question_comment_votes"."vote" IN (-1, 1))
);
--> statement-breakpoint
CREATE TABLE "question_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"question_id" uuid NOT NULL,
	"question_fingerprint" varchar(64) NOT NULL,
	"author_user_id" uuid NOT NULL,
	"author_display_name" varchar(120) NOT NULL,
	"content" text NOT NULL,
	"upvotes_count" integer DEFAULT 0 NOT NULL,
	"downvotes_count" integer DEFAULT 0 NOT NULL,
	"score" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "question_comments_upvotes_check" CHECK ("question_comments"."upvotes_count" >= 0),
	CONSTRAINT "question_comments_downvotes_check" CHECK ("question_comments"."downvotes_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "shared_question_ai_commentaries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"question_fingerprint" varchar(64) NOT NULL,
	"question_id" uuid,
	"content" text NOT NULL,
	"model_used" varchar(120),
	"generated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shared_question_ai_commentaries_fp_unique" UNIQUE("question_fingerprint")
);
--> statement-breakpoint
ALTER TABLE "question_comment_votes" ADD CONSTRAINT "question_comment_votes_comment_id_question_comments_id_fk" FOREIGN KEY ("comment_id") REFERENCES "public"."question_comments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_comment_votes" ADD CONSTRAINT "question_comment_votes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_comments" ADD CONSTRAINT "question_comments_question_id_qb_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."qb_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_comments" ADD CONSTRAINT "question_comments_author_user_id_users_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_question_ai_commentaries" ADD CONSTRAINT "shared_question_ai_commentaries_question_id_qb_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."qb_questions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "question_comment_votes_user_idx" ON "question_comment_votes" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "question_comments_qid_rank_idx" ON "question_comments" USING btree ("question_id","deleted_at","score" DESC NULLS LAST,"created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "question_comments_fp_rank_idx" ON "question_comments" USING btree ("question_fingerprint","deleted_at","score" DESC NULLS LAST,"created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "shared_question_ai_commentaries_qid_idx" ON "shared_question_ai_commentaries" USING btree ("question_id");