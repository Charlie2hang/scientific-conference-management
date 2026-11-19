CREATE TYPE "public"."review_assignment_status" AS ENUM('ASSIGNED', 'IN_PROGRESS', 'COMPLETED');--> statement-breakpoint
CREATE TABLE "review_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"paper_file_id" uuid NOT NULL,
	"reviewer_id" text NOT NULL,
	"assigned_by_id" text NOT NULL,
	"slot" integer NOT NULL,
	"status" "review_assignment_status" DEFAULT 'ASSIGNED' NOT NULL,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "review_assignments_slot_check" CHECK ("review_assignments"."slot" IN (1, 2))
);
--> statement-breakpoint
ALTER TABLE "review_assignments" ADD CONSTRAINT "review_assignments_paper_file_id_paper_files_id_fk" FOREIGN KEY ("paper_file_id") REFERENCES "public"."paper_files"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_assignments" ADD CONSTRAINT "review_assignments_reviewer_id_user_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_assignments" ADD CONSTRAINT "review_assignments_assigned_by_id_user_id_fk" FOREIGN KEY ("assigned_by_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "review_assignments_file_reviewer_unique" ON "review_assignments" USING btree ("paper_file_id","reviewer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "review_assignments_file_slot_unique" ON "review_assignments" USING btree ("paper_file_id","slot");--> statement-breakpoint
CREATE INDEX "review_assignments_reviewer_id_idx" ON "review_assignments" USING btree ("reviewer_id");--> statement-breakpoint
CREATE INDEX "review_assignments_status_idx" ON "review_assignments" USING btree ("status");