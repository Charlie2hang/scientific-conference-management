
import { sql } from "drizzle-orm";

import {
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./auth-schema";
import { paperFiles } from "./paper-file-schema";
import { reviewAssignments } from "./review-assignment-schema";

export type PdfHighlightRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

// Separate author draft annotations from reviewer annotations.
export const annotationScopeEnum = pgEnum(
  "annotation_scope",
  ["AUTHOR_DRAFT", "REVIEW"]
);

export const annotations = pgTable(
  "annotations",
  {
    id: uuid("id")
      .defaultRandom()
      .primaryKey(),

    // The exact PDF file version.
    paperFileId: uuid("paper_file_id")
      .notNull()
      .references(() => paperFiles.id, {
        onDelete: "restrict",
      }),

    // User who created the annotation.
    createdById: text("created_by_id")
      .notNull()
      .references(() => user.id, {
        onDelete: "restrict",
      }),

    // AUTHOR_DRAFT or REVIEW.
    scope: annotationScopeEnum("scope")
      .notNull()
      .default("AUTHOR_DRAFT"),

    // Null for author-draft annotations.
    // Required for reviewer annotations.
    reviewAssignmentId: uuid("review_assignment_id")
      .references(() => reviewAssignments.id, {
        onDelete: "restrict",
      }),

    pageNumber: integer("page_number").notNull(),

    selectedText: text("selected_text").notNull(),

    // Coordinates normalized to the PDF page dimensions.
    rects: jsonb("rects")
      .$type<PdfHighlightRect[]>()
      .notNull(),

    comment: text("comment"),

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
  },
  (table) => [
    index("annotations_paper_file_id_idx").on(
      table.paperFileId
    ),

    index("annotations_created_by_id_idx").on(
      table.createdById
    ),

    index("annotations_review_assignment_id_idx").on(
      table.reviewAssignmentId
    ),

    check(
      "annotations_page_number_positive",
      sql`${table.pageNumber} > 0`
    ),

    // Author annotations must not reference a review assignment.
    // Reviewer annotations must reference one.
    check(
      "annotations_scope_assignment_check",
      sql`(
        (
          ${table.scope} = 'AUTHOR_DRAFT'
          AND ${table.reviewAssignmentId} IS NULL
        )
        OR
        (
          ${table.scope} = 'REVIEW'
          AND ${table.reviewAssignmentId} IS NOT NULL
        )
      )`
    ),
  ]
);
