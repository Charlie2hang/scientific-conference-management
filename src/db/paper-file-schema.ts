
import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { submissions } from "./submission-schema";

export const paperFiles = pgTable(
  "paper_files",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    // The submission this PDF belongs to
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, {
        onDelete: "restrict",
      }),

    // PDF version: 1, 2, ...
    version: integer("version").notNull().default(1),

    // Private S3 object key
    storageKey: text("storage_key").notNull(),

    // Original uploaded filename
    originalFilename: text("original_filename").notNull(),

    // File validation information
    sizeBytes: integer("size_bytes").notNull(),
    mimeType: text("mime_type")
      .notNull()
      .default("application/pdf"),
    pageCount: integer("page_count").notNull(),
    hasSelectableText: boolean("has_selectable_text").notNull(),

    // PDF metadata for anonymity checks
    metadataAuthor: text("metadata_author"),
    metadataCreator: text("metadata_creator"),
    metadataProducer: text("metadata_producer"),

    // Author confirms the PDF is anonymized
    anonymityConfirmed: boolean("anonymity_confirmed")
      .notNull()
      .default(false),

    uploadedAt: timestamp("uploaded_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("paper_files_submission_id_idx").on(
      table.submissionId
    ),

    uniqueIndex("paper_files_submission_version_unique").on(
      table.submissionId,
      table.version
    ),

    uniqueIndex("paper_files_storage_key_unique").on(
      table.storageKey
    ),
  ]
);
