
import { sql } from "drizzle-orm";

import {
  check,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./auth-schema";
import { submissions } from "./submission-schema";
import { paperFiles } from "./paper-file-schema";

// Final Chair decisions for the initial
// single-round review workflow.
export const chairDecisionTypeEnum = pgEnum(
  "chair_decision_type",
  ["ACCEPT", "REJECT"]
);

export const chairDecisions = pgTable(
  "chair_decisions",
  {
    id: uuid("id")
      .defaultRandom()
      .primaryKey(),

    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, {
        onDelete: "restrict",
      }),

    // Pin the decision to the exact PDF version.
    paperFileId: uuid("paper_file_id")
      .notNull()
      .references(() => paperFiles.id, {
        onDelete: "restrict",
      }),

    decidedById: text("decided_by_id")
      .notNull()
      .references(() => user.id, {
        onDelete: "restrict",
      }),

    decision: chairDecisionTypeEnum("decision")
      .notNull(),

    // Official feedback released to the Author.
    feedbackToAuthor: text("feedback_to_author")
      .notNull(),

    // Internal Chair notes; never expose to Author.
    confidentialNotes: text("confidential_notes")
      .notNull()
      .default(""),

    decidedAt: timestamp("decided_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // One final decision per submission
    // in the initial one-round workflow.
    uniqueIndex(
      "chair_decisions_submission_unique"
    ).on(table.submissionId),

    index("chair_decisions_paper_file_idx").on(
      table.paperFileId
    ),

    index("chair_decisions_decided_by_idx").on(
      table.decidedById
    ),

    // Chair must provide an explanation for Author.
    check(
      "chair_decisions_feedback_required",
      sql`length(btrim(${table.feedbackToAuthor})) > 0`
    ),
  ]
);
