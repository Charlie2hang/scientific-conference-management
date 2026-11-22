
import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { user } from "@/db/auth-schema";
import { submissions } from "@/db/submission-schema";
import { paperFiles } from "@/db/paper-file-schema";
import { reviewAssignments } from "@/db/review-assignment-schema";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

// A reasonable safety limit for one paper.
// The minimum is 2; the maximum can be adjusted.
const MIN_REVIEWERS = 2;
const MAX_REVIEWERS = 20;

const MAX_BODY_BYTES = 16 * 1024;

class AssignmentError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "AssignmentError";
  }
}

function jsonResponse(
  data: unknown,
  status = 200
): Response {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
    },
  });
}

// --------------------------------------------------
// Validate Reviewer IDs.
//
// New format:
// { reviewerIds: ["id1", "id2", "id3"] }
//
// Temporarily also support the original format:
// { reviewer1Id: "id1", reviewer2Id: "id2" }
//
// This keeps the existing two-reviewer UI working
// until we replace it with the new Combobox.
// --------------------------------------------------

function validateReviewerIds(
  value: unknown
): string[] | null {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    return null;
  }

  const data = value as Record<string, unknown>;

  let rawIds: unknown;

  if ("reviewerIds" in data) {
    rawIds = data.reviewerIds;
  } else {
    rawIds = [
      data.reviewer1Id,
      data.reviewer2Id,
    ];
  }

  if (
    !Array.isArray(rawIds) ||
    rawIds.length < MIN_REVIEWERS ||
    rawIds.length > MAX_REVIEWERS
  ) {
    return null;
  }

  // Every ID must be a nonempty string.
  if (
    !rawIds.every(
      (id): id is string =>
        typeof id === "string" &&
        id.trim().length > 0 &&
        id.trim().length <= 255
    )
  ) {
    return null;
  }

  const reviewerIds = rawIds.map(
    (id: string) => id.trim()
  );

  // Reject duplicate Reviewers.
  if (
    new Set(reviewerIds).size !==
    reviewerIds.length
  ) {
    return null;
  }

  return reviewerIds;
}

// --------------------------------------------------
// Read and validate a small JSON request.
// --------------------------------------------------

async function readRequestBody(
  request: Request
): Promise<unknown> {
  const contentLength =
    request.headers.get("content-length");

  if (contentLength !== null) {
    const length = Number(contentLength);

    if (
      !Number.isFinite(length) ||
      length < 0 ||
      length > MAX_BODY_BYTES
    ) {
      throw new AssignmentError(
        413,
        "Request body is too large."
      );
    }
  }

  const rawBody = await request.text();

  if (
    new TextEncoder().encode(rawBody).byteLength >
    MAX_BODY_BYTES
  ) {
    throw new AssignmentError(
      413,
      "Request body is too large."
    );
  }

  try {
    return JSON.parse(rawBody) as unknown;
  } catch {
    throw new AssignmentError(
      400,
      "Invalid JSON."
    );
  }
}

// --------------------------------------------------
// POST — Assign 2 or more Reviewers to a paper.
// --------------------------------------------------

export async function POST(
  request: Request,
  context: RouteContext
) {
  // 1. Same-origin protection.
  const expectedOrigin = new URL(
    process.env.BETTER_AUTH_URL ??
      "http://localhost:3000"
  ).origin;

  if (
    request.headers.get("origin") !==
    expectedOrigin
  ) {
    return jsonResponse(
      { error: "Invalid origin." },
      403
    );
  }

  // 2. Authenticate the current user.
  const session = await auth.api.getSession({
    headers: request.headers,
  });

  if (!session) {
    return jsonResponse(
      { error: "Unauthorized." },
      401
    );
  }

  if (session.user.role !== "CHAIR") {
    return jsonResponse(
      { error: "Forbidden." },
      403
    );
  }

  // 3. Validate Submission ID.
  const { id } = await context.params;

  if (!UUID_PATTERN.test(id)) {
    return jsonResponse(
      { error: "Submission not found." },
      404
    );
  }

  try {
    // 4. Validate requested Reviewers.
    const body = await readRequestBody(request);

    const reviewerIds =
      validateReviewerIds(body);

    if (!reviewerIds) {
      throw new AssignmentError(
        400,
        "Select between 2 and 20 different valid reviewers."
      );
    }

    // 5. Create all assignments atomically.
    const result = await db.transaction(
      async (tx) => {
        // Lock the paper before checking its state.
        // Concurrent assignment attempts will
        // not create duplicate review rounds.
        const [paper] = await tx
          .select({
            id: submissions.id,
            authorId: submissions.authorId,
            status: submissions.status,
            currentVersion:
              submissions.currentVersion,
          })
          .from(submissions)
          .where(eq(submissions.id, id))
          .for("update");

        if (!paper) {
          throw new AssignmentError(
            404,
            "Submission not found."
          );
        }

        // Reviewers can only be assigned
        // after formal submission.
        if (paper.status !== "SUBMITTED") {
          throw new AssignmentError(
            409,
            "This paper is not awaiting reviewer assignment."
          );
        }

        if (paper.currentVersion < 1) {
          throw new AssignmentError(
            422,
            "The submission has no PDF version."
          );
        }

        // The author must not review
        // their own submission.
        if (
          reviewerIds.includes(paper.authorId)
        ) {
          throw new AssignmentError(
            422,
            "An author cannot review their own paper."
          );
        }

        // 6. Verify every selected user exists
        // and currently has the REVIEWER role.
        const selectedUsers = await tx
          .select({
            id: user.id,
            role: user.role,
          })
          .from(user)
          .where(
            inArray(user.id, reviewerIds)
          );

        const allValidReviewers =
          selectedUsers.length ===
            reviewerIds.length &&
          selectedUsers.every(
            (item) => item.role === "REVIEWER"
          );

        if (!allValidReviewers) {
          throw new AssignmentError(
            422,
            "All selected users must have the REVIEWER role."
          );
        }

        // 7. Locate the current PDF version.
        const [file] = await tx
          .select({
            id: paperFiles.id,
            anonymityConfirmed:
              paperFiles.anonymityConfirmed,
            hasSelectableText:
              paperFiles.hasSelectableText,
          })
          .from(paperFiles)
          .where(
            and(
              eq(
                paperFiles.submissionId,
                paper.id
              ),
              eq(
                paperFiles.version,
                paper.currentVersion
              )
            )
          )
          .limit(1);

        if (
          !file ||
          !file.anonymityConfirmed ||
          !file.hasSelectableText
        ) {
          throw new AssignmentError(
            422,
            "A validated anonymous PDF is required."
          );
        }

        // 8. Prevent assigning the same PDF
        // more than once.
        const [existing] = await tx
          .select({
            id: reviewAssignments.id,
          })
          .from(reviewAssignments)
          .where(
            eq(
              reviewAssignments.paperFileId,
              file.id
            )
          )
          .limit(1);

        if (existing) {
          throw new AssignmentError(
            409,
            "Reviewers have already been assigned."
          );
        }

        // 9. Claim the paper for review.
        const now = new Date();

        const [updated] = await tx
          .update(submissions)
          .set({
            status: "UNDER_REVIEW",
            updatedAt: now,
          })
          .where(
            and(
              eq(submissions.id, paper.id),
              eq(
                submissions.status,
                "SUBMITTED"
              )
            )
          )
          .returning({
            id: submissions.id,
            status: submissions.status,
          });

        if (!updated) {
          throw new AssignmentError(
            409,
            "The submission status has changed. Please refresh."
          );
        }

        // 10. Insert all Reviewer assignments.
        // Slots are assigned as 1, 2, 3, ... N.
        const assignmentValues =
          reviewerIds.map(
            (reviewerId, index) => ({
              paperFileId: file.id,
              reviewerId,
              assignedById: session.user.id,
              slot: index + 1,
              status: "ASSIGNED" as const,
            })
          );

        const created = await tx
          .insert(reviewAssignments)
          .values(assignmentValues)
          .returning({
            id: reviewAssignments.id,
            slot: reviewAssignments.slot,
            reviewerId:
              reviewAssignments.reviewerId,
            status: reviewAssignments.status,
          });

        if (
          created.length !== reviewerIds.length
        ) {
          throw new AssignmentError(
            409,
            "Not all reviewer assignments were created."
          );
        }

        return {
          submissionId: updated.id,
          status: updated.status,
          reviewerCount: created.length,
          assignments: created.sort(
            (a, b) => a.slot - b.slot
          ),
        };
      }
    );

    // 11. Refresh dashboards after commit.
    revalidatePath("/chair");
    revalidatePath("/reviewer");

    return jsonResponse(
      {
        ok: true,
        ...result,
      },
      201
    );
  } catch (error) {
    if (error instanceof AssignmentError) {
      return jsonResponse(
        { error: error.message },
        error.status
      );
    }

    console.error(
      "Reviewer assignment failed:",
      error
    );

    return jsonResponse(
      {
        error: "Failed to assign reviewers.",
      },
      500
    );
  }
}
