
import { sql } from "drizzle-orm";

import {
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { reviewAssignments } from "./review-assignment-schema";

// Review lifecycle.
export const reviewStatusEnum = pgEnum(
  "review_status",
  ["DRAFT", "SUBMITTED"]
);

// Reviewer recommendation, not the Chair's decision.
export const reviewRecommendationEnum = pgEnum(
  "review_recommendation",
  ["ACCEPT", "REJECT"]
);

export const reviews = pgTable(
  "reviews",
  {
    id: uuid("id")
      .defaultRandom()
      .primaryKey(),

    // Exactly one review record per assignment.
    reviewAssignmentId: uuid("review_assignment_id")
      .notNull()
      .references(() => reviewAssignments.id, {
        onDelete: "restrict",
      }),

    // Nullable while the review is a draft.
    originalityScore: integer("originality_score"),

    technicalQualityScore: integer(
      "technical_quality_score"
    ),

    clarityScore: integer("clarity_score"),

    overallComments: text("overall_comments")
      .notNull()
      .default(""),

    feedbackToAuthor: text("feedback_to_author")
      .notNull()
      .default(""),

    confidentialCommentsToChair: text(
      "confidential_comments_to_chair"
    )
      .notNull()
      .default(""),

    recommendation: reviewRecommendationEnum(
      "recommendation"
    ),

    status: reviewStatusEnum("status")
      .notNull()
      .default("DRAFT"),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),

    updatedAt: timestamp("updated_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),

    submittedAt: timestamp("submitted_at", {
      withTimezone: true,
    }),
  },
  (table) => [
    // A Review Assignment can have only one review.
    uniqueIndex(
      "reviews_assignment_unique"
    ).on(table.reviewAssignmentId),

    index("reviews_status_idx").on(table.status),

    // Every supplied score must be 1 through 5.
    check(
      "reviews_scores_range_check",
      sql`(
        (
          ${table.originalityScore} IS NULL
          OR ${table.originalityScore} BETWEEN 1 AND 5
        )
        AND
        (
          ${table.technicalQualityScore} IS NULL
          OR ${table.technicalQualityScore} BETWEEN 1 AND 5
        )
        AND
        (
          ${table.clarityScore} IS NULL
          OR ${table.clarityScore} BETWEEN 1 AND 5
        )
      )`
    ),

    // A formally submitted review must be complete.
    check(
      "reviews_submission_complete_check",
      sql`(
        (
          ${table.status} = 'DRAFT'
          AND ${table.submittedAt} IS NULL
        )
        OR
        (
          ${table.status} = 'SUBMITTED'
          AND ${table.submittedAt} IS NOT NULL
          AND ${table.originalityScore} IS NOT NULL
          AND ${table.technicalQualityScore} IS NOT NULL
          AND ${table.clarityScore} IS NOT NULL
          AND ${table.recommendation} IS NOT NULL
          AND length(btrim(${table.overallComments})) > 0
          AND length(btrim(${table.feedbackToAuthor})) > 0
        )
      )`
    ),
  ]
);
