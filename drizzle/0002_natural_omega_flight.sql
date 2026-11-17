CREATE TABLE "paper_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"storage_key" text NOT NULL,
	"original_filename" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"mime_type" text DEFAULT 'application/pdf' NOT NULL,
	"page_count" integer NOT NULL,
	"has_selectable_text" boolean NOT NULL,
	"metadata_author" text,
	"metadata_creator" text,
	"metadata_producer" text,
	"anonymity_confirmed" boolean DEFAULT false NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "paper_files" ADD CONSTRAINT "paper_files_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "paper_files_submission_id_idx" ON "paper_files" USING btree ("submission_id");--> statement-breakpoint
CREATE UNIQUE INDEX "paper_files_submission_version_unique" ON "paper_files" USING btree ("submission_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "paper_files_storage_key_unique" ON "paper_files" USING btree ("storage_key");