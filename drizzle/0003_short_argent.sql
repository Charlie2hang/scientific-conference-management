CREATE TYPE "public"."annotation_scope" AS ENUM('AUTHOR_DRAFT', 'REVIEW');--> statement-breakpoint
CREATE TABLE "annotations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"paper_file_id" uuid NOT NULL,
	"created_by_id" text NOT NULL,
	"scope" "annotation_scope" DEFAULT 'AUTHOR_DRAFT' NOT NULL,
	"page_number" integer NOT NULL,
	"selected_text" text NOT NULL,
	"rects" jsonb NOT NULL,
	"comment" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "annotations_page_number_positive" CHECK ("annotations"."page_number" > 0)
);
--> statement-breakpoint
ALTER TABLE "annotations" ADD CONSTRAINT "annotations_paper_file_id_paper_files_id_fk" FOREIGN KEY ("paper_file_id") REFERENCES "public"."paper_files"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "annotations" ADD CONSTRAINT "annotations_created_by_id_user_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "annotations_paper_file_id_idx" ON "annotations" USING btree ("paper_file_id");--> statement-breakpoint
CREATE INDEX "annotations_created_by_id_idx" ON "annotations" USING btree ("created_by_id");