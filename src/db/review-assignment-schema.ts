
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

import { user } from "./auth-schema";
import { paperFiles } from "./paper-file-schema";

// Status of an individual review assignment.
export const reviewAssignmentStatusEnum = pgEnum(
  "review_assignment_status",
  [
    "ASSIGNED",
    "IN_PROGRESS",
    "COMPLETED",
  ]
);

export const reviewAssignments = pgTable(
  "review_assignments",
  {
    // Unique assignment ID.
    id: uuid("id")
      .defaultRandom()
      .primaryKey(),

    // The exact PDF file/version to review.
    paperFileId: uuid("paper_file_id")
      .notNull()
      .references(() => paperFiles.id, {
        onDelete: "restrict",
      }),

    // Reviewer assigned to this paper.
    reviewerId: text("reviewer_id")
      .notNull()
      .references(() => user.id, {
        onDelete: "restrict",
      }),

    // Chair who created the assignment.
    assignedById: text("assigned_by_id")
      .notNull()
      .references(() => user.id, {
        onDelete: "restrict",
      }),

    // Reviewer position within this PDF version.
    // Supports 1, 2, 3, 4, ... instead of only 1 or 2.
    slot: integer("slot").notNull(),

    status: reviewAssignmentStatusEnum("status")
      .notNull()
      .default("ASSIGNED"),

    assignedAt: timestamp("assigned_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),

    updatedAt: timestamp("updated_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),

    completedAt: timestamp("completed_at", {
      withTimezone: true,
    }),
  },
  (table) => [
    // The same reviewer cannot be assigned
    // more than once to the same PDF version.
    uniqueIndex(
      "review_assignments_file_reviewer_unique"
    ).on(
      table.paperFileId,
      table.reviewerId
    ),

    // Each PDF version can have only one
    // reviewer per position (slot).
    uniqueIndex(
      "review_assignments_file_slot_unique"
    ).on(
      table.paperFileId,
      table.slot
    ),

    // Efficient lookup by reviewer.
    index(
      "review_assignments_reviewer_id_idx"
    ).on(table.reviewerId),

    // Efficient lookup by assignment status.
    index(
      "review_assignments_status_idx"
    ).on(table.status),

    // Slots must be positive integers.
    // The minimum total of TWO reviewers
    // will be enforced by the assignment API.
    check(
      "review_assignments_slot_check",
      sql`${table.slot} >= 1`
    ),
  ]
);
