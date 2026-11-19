CREATE TYPE "public"."chair_decision_type" AS ENUM('ACCEPT', 'REJECT');--> statement-breakpoint
CREATE TABLE "chair_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"paper_file_id" uuid NOT NULL,
	"decided_by_id" text NOT NULL,
	"decision" "chair_decision_type" NOT NULL,
	"feedback_to_author" text NOT NULL,
	"confidential_notes" text DEFAULT '' NOT NULL,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chair_decisions_feedback_required" CHECK (length(btrim("chair_decisions"."feedback_to_author")) > 0)
);
--> statement-breakpoint
ALTER TABLE "chair_decisions" ADD CONSTRAINT "chair_decisions_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chair_decisions" ADD CONSTRAINT "chair_decisions_paper_file_id_paper_files_id_fk" FOREIGN KEY ("paper_file_id") REFERENCES "public"."paper_files"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chair_decisions" ADD CONSTRAINT "chair_decisions_decided_by_id_user_id_fk" FOREIGN KEY ("decided_by_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chair_decisions_submission_unique" ON "chair_decisions" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "chair_decisions_paper_file_idx" ON "chair_decisions" USING btree ("paper_file_id");--> statement-breakpoint
CREATE INDEX "chair_decisions_decided_by_idx" ON "chair_decisions" USING btree ("decided_by_id");