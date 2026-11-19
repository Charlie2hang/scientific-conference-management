CREATE TYPE "public"."review_recommendation" AS ENUM('ACCEPT', 'REJECT');--> statement-breakpoint
CREATE TYPE "public"."review_status" AS ENUM('DRAFT', 'SUBMITTED');--> statement-breakpoint
CREATE TABLE "reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"review_assignment_id" uuid NOT NULL,
	"originality_score" integer,
	"technical_quality_score" integer,
	"clarity_score" integer,
	"overall_comments" text DEFAULT '' NOT NULL,
	"feedback_to_author" text DEFAULT '' NOT NULL,
	"confidential_comments_to_chair" text DEFAULT '' NOT NULL,
	"recommendation" "review_recommendation",
	"status" "review_status" DEFAULT 'DRAFT' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"submitted_at" timestamp with time zone,
	CONSTRAINT "reviews_scores_range_check" CHECK ((
        (
          "reviews"."originality_score" IS NULL
          OR "reviews"."originality_score" BETWEEN 1 AND 5
        )
        AND
        (
          "reviews"."technical_quality_score" IS NULL
          OR "reviews"."technical_quality_score" BETWEEN 1 AND 5
        )
        AND
        (
          "reviews"."clarity_score" IS NULL
          OR "reviews"."clarity_score" BETWEEN 1 AND 5
        )
      )),
	CONSTRAINT "reviews_submission_complete_check" CHECK ((
        (
          "reviews"."status" = 'DRAFT'
          AND "reviews"."submitted_at" IS NULL
        )
        OR
        (
          "reviews"."status" = 'SUBMITTED'
          AND "reviews"."submitted_at" IS NOT NULL
          AND "reviews"."originality_score" IS NOT NULL
          AND "reviews"."technical_quality_score" IS NOT NULL
          AND "reviews"."clarity_score" IS NOT NULL
          AND "reviews"."recommendation" IS NOT NULL
          AND length(btrim("reviews"."overall_comments")) > 0
          AND length(btrim("reviews"."feedback_to_author")) > 0
        )
      ))
);
--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_review_assignment_id_review_assignments_id_fk" FOREIGN KEY ("review_assignment_id") REFERENCES "public"."review_assignments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "reviews_assignment_unique" ON "reviews" USING btree ("review_assignment_id");--> statement-breakpoint
CREATE INDEX "reviews_status_idx" ON "reviews" USING btree ("status");