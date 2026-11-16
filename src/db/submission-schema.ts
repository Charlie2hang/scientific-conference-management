
import { sql } from "drizzle-orm";
import {
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth-schema";

export const submissionStatusEnum = pgEnum("submission_status", [
  "DRAFT",
  "SUBMITTED",
  "UNDER_REVIEW",
  "REVIEWS_COMPLETED",
  "ACCEPTED",
  "REJECTED",
  "REVISION_REQUESTED",
  "RESUBMITTED",
]);

export const submissions = pgTable(
  "submissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    authorId: text("author_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),

    title: text("title").notNull().default(""),

    abstract: text("abstract").notNull().default(""),

    keywords: text("keywords")
      .array()
      .notNull()
      .default(sql`ARRAY[]::text[]`),

    status: submissionStatusEnum("status")
      .notNull()
      .default("DRAFT"),

    currentVersion: integer("current_version")
      .notNull()
      .default(0),

    revisionCount: integer("revision_count")
      .notNull()
      .default(0),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    }).notNull().defaultNow(),

    updatedAt: timestamp("updated_at", {
      withTimezone: true,
    }).notNull().defaultNow(),
  },
  (table) => [
    index("submissions_author_id_idx").on(table.authorId),
    index("submissions_status_idx").on(table.status),
  ]
);
