ALTER TABLE "annotations" ADD COLUMN "review_assignment_id" uuid;--> statement-breakpoint
ALTER TABLE "annotations" ADD CONSTRAINT "annotations_review_assignment_id_review_assignments_id_fk" FOREIGN KEY ("review_assignment_id") REFERENCES "public"."review_assignments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "annotations_review_assignment_id_idx" ON "annotations" USING btree ("review_assignment_id");--> statement-breakpoint
ALTER TABLE "annotations" ADD CONSTRAINT "annotations_scope_assignment_check" CHECK ((
        (
          "annotations"."scope" = 'AUTHOR_DRAFT'
          AND "annotations"."review_assignment_id" IS NULL
        )
        OR
        (
          "annotations"."scope" = 'REVIEW'
          AND "annotations"."review_assignment_id" IS NOT NULL
        )
      ));