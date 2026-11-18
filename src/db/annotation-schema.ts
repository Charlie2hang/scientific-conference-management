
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

export type PdfHighlightRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export const annotationScopeEnum = pgEnum(
  "annotation_scope",
  ["AUTHOR_DRAFT", "REVIEW"]
);

export const annotations = pgTable(
  "annotations",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    // The exact PDF file and version being annotated.
    paperFileId: uuid("paper_file_id")
      .notNull()
      .references(() => paperFiles.id, {
        onDelete: "restrict",
      }),

    // The user who created this annotation.
    createdById: text("created_by_id")
      .notNull()
      .references(() => user.id, {
        onDelete: "restrict",
      }),

    // Keep author prototype notes separate from reviews.
    scope: annotationScopeEnum("scope")
      .notNull()
      .default("AUTHOR_DRAFT"),

    pageNumber: integer("page_number").notNull(),

    selectedText: text("selected_text").notNull(),

    // Coordinates relative to page dimensions (0 to 1).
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

    check(
      "annotations_page_number_positive",
      sql`${table.pageNumber} > 0`
    ),
  ]
);
