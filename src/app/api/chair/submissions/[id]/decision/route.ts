
import { and, eq, inArray } from "drizzle-orm";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { submissions } from "@/db/submission-schema";
import { paperFiles } from "@/db/paper-file-schema";
import { reviewAssignments } from "@/db/review-assignment-schema";
import { reviews } from "@/db/review-schema";
import { chairDecisions } from "@/db/chair-decision-schema";

type RouteContext = {
  params: Promise<{ id: string }>;
};

type DecisionInput = {
  decision: "ACCEPT" | "REJECT";
  feedbackToAuthor: string;
  confidentialNotes: string;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

const MIN_REVIEWERS = 2;
const MAX_REVIEWERS = 20;

const MAX_BODY_BYTES = 32 * 1024;
const MAX_TEXT_LENGTH = 6000;

class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

// --------------------------------------------------
// Response helpers
// --------------------------------------------------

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

function errorResponse(error: unknown): Response {
  if (error instanceof ApiError) {
    return jsonResponse(
      { error: error.message },
      error.status
    );
  }

  console.error(
    "Chair Decision API failed:",
    error
  );

  return jsonResponse(
    { error: "Failed to save Chair Decision." },
    500
  );
}

// --------------------------------------------------
// Same-origin protection
// --------------------------------------------------

function hasValidOrigin(request: Request): boolean {
  const expectedOrigin = new URL(
    process.env.BETTER_AUTH_URL ??
      "http://localhost:3000"
  ).origin;

  return (
    request.headers.get("origin") === expectedOrigin
  );
}

// --------------------------------------------------
// Validate the submitted decision
// --------------------------------------------------

function validateDecision(
  value: unknown
): DecisionInput | null {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    return null;
  }

  const data = value as Record<string, unknown>;

  if (
    data.decision !== "ACCEPT" &&
    data.decision !== "REJECT"
  ) {
    return null;
  }

  if (
    typeof data.feedbackToAuthor !== "string"
  ) {
    return null;
  }

  const feedbackToAuthor =
    data.feedbackToAuthor.trim();

  if (
    feedbackToAuthor.length === 0 ||
    feedbackToAuthor.length > MAX_TEXT_LENGTH
  ) {
    return null;
  }

  if (
    data.confidentialNotes !== undefined &&
    typeof data.confidentialNotes !== "string"
  ) {
    return null;
  }

  const confidentialNotes =
    typeof data.confidentialNotes === "string"
      ? data.confidentialNotes.trim()
      : "";

  if (
    confidentialNotes.length > MAX_TEXT_LENGTH
  ) {
    return null;
  }

  return {
    decision: data.decision,
    feedbackToAuthor,
    confidentialNotes,
  };
}

// --------------------------------------------------
// Parse a small JSON body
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
      throw new ApiError(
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
    throw new ApiError(
      413,
      "Request body is too large."
    );
  }

  try {
    return JSON.parse(rawBody) as unknown;
  } catch {
    throw new ApiError(
      400,
      "Invalid JSON."
    );
  }
}

// --------------------------------------------------
// POST - Final Chair Decision
//
// Supports between 2 and 20 assigned Reviewers.
//
// Every assigned Reviewer must have:
// - Assignment status COMPLETED
// - Formal Review status SUBMITTED
//
// Only then can Chair ACCEPT or REJECT.
// --------------------------------------------------

export async function POST(
  request: Request,
  context: RouteContext
) {
  try {
    // 1. Validate request origin.
    if (!hasValidOrigin(request)) {
      return jsonResponse(
        { error: "Invalid origin." },
        403
      );
    }

    // 2. Authenticate user.
    const session = await auth.api.getSession({
      headers: request.headers,
    });

    if (!session) {
      return jsonResponse(
        { error: "Unauthorized." },
        401
      );
    }

    // Only Chair accounts can make final decisions.
    if (session.user.role !== "CHAIR") {
      return jsonResponse(
        { error: "Forbidden." },
        403
      );
    }

    // 3. Validate submission ID.
    const { id } = await context.params;

    if (!UUID_PATTERN.test(id)) {
      return jsonResponse(
        { error: "Submission not found." },
        404
      );
    }

    // 4. Validate decision data.
    const rawBody = await readRequestBody(request);

    const input = validateDecision(rawBody);

    if (!input) {
      return jsonResponse(
        { error: "Invalid Chair Decision data." },
        400
      );
    }

    // 5. Save the decision and update the
    // paper in ONE database transaction.
    const result = await db.transaction(
      async (tx) => {
        // Lock this paper against concurrent
        // or repeated Chair Decisions.
        const [paper] = await tx
          .select({
            id: submissions.id,
            status: submissions.status,
            currentVersion:
              submissions.currentVersion,
          })
          .from(submissions)
          .where(eq(submissions.id, id))
          .for("update");

        if (!paper) {
          throw new ApiError(
            404,
            "Submission not found."
          );
        }

        // Reviewer recommendations do not
        // automatically decide the paper.
        //
        // Chair can decide only after every
        // assigned Reviewer has submitted.
        if (
          paper.status !== "REVIEWS_COMPLETED"
        ) {
          throw new ApiError(
            409,
            "This paper is not ready for a Chair Decision."
          );
        }

        // 6. Find the exact current PDF version.
        const [currentPdf] = await tx
          .select({
            id: paperFiles.id,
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

        if (!currentPdf) {
          throw new ApiError(
            409,
            "Current PDF version not found."
          );
        }

        // 7. Load ALL assignments belonging
        // to the current PDF version.
        const assignments = await tx
          .select({
            id: reviewAssignments.id,
            slot: reviewAssignments.slot,
            reviewerId:
              reviewAssignments.reviewerId,
            status: reviewAssignments.status,
          })
          .from(reviewAssignments)
          .where(
            eq(
              reviewAssignments.paperFileId,
              currentPdf.id
            )
          );

        const totalReviewers = assignments.length;

        // Require a valid number of reviewers.
        if (
          totalReviewers < MIN_REVIEWERS ||
          totalReviewers > MAX_REVIEWERS
        ) {
          throw new ApiError(
            409,
            "Invalid number of Reviewer assignments."
          );
        }

        // 8. Validate unique Reviewer identities.
        const reviewerIds = assignments.map(
          (assignment) => assignment.reviewerId
        );

        const uniqueReviewers =
          new Set(reviewerIds).size ===
          totalReviewers;

        if (!uniqueReviewers) {
          throw new ApiError(
            409,
            "Duplicate Reviewer assignments detected."
          );
        }

        // 9. Validate consecutive positions:
        // 1, 2, 3, ... N
        const sortedSlots = assignments
          .map((assignment) => assignment.slot)
          .sort((a, b) => a - b);

        const validSlots = sortedSlots.every(
          (slot, index) => slot === index + 1
        );

        if (!validSlots) {
          throw new ApiError(
            409,
            "Reviewer assignment positions are inconsistent."
          );
        }

        // 10. Every Reviewer must have completed
        // their own assignment.
        const allAssignmentsCompleted =
          assignments.every(
            (assignment) =>
              assignment.status === "COMPLETED"
          );

        if (!allAssignmentsCompleted) {
          throw new ApiError(
            409,
            "All Reviewer assignments must be completed before a final decision."
          );
        }

        // 11. Fetch every formal Review.
        const assignmentIds = assignments.map(
          (assignment) => assignment.id
        );

        const reviewRows = await tx
          .select({
            assignmentId:
              reviews.reviewAssignmentId,
            status: reviews.status,
          })
          .from(reviews)
          .where(
            inArray(
              reviews.reviewAssignmentId,
              assignmentIds
            )
          );

        // All assignments must have exactly
        // one formally submitted Review.
        const assignmentIdSet =
          new Set(assignmentIds);

        const submittedAssignmentIds =
          new Set(
            reviewRows.map(
              (review) => review.assignmentId
            )
          );

        const allReviewsSubmitted =
          reviewRows.length === totalReviewers &&
          submittedAssignmentIds.size ===
            totalReviewers &&
          reviewRows.every(
            (review) =>
              review.status === "SUBMITTED" &&
              assignmentIdSet.has(
                review.assignmentId
              )
          );

        if (!allReviewsSubmitted) {
          throw new ApiError(
            409,
            "All formal Reviews must be submitted before a final decision."
          );
        }

        // 12. Reject duplicate final decisions.
        const [existingDecision] = await tx
          .select({
            id: chairDecisions.id,
          })
          .from(chairDecisions)
          .where(
            eq(
              chairDecisions.submissionId,
              paper.id
            )
          )
          .limit(1);

        if (existingDecision) {
          throw new ApiError(
            409,
            "A final Chair Decision already exists."
          );
        }

        // 13. Determine the final paper status.
        const now = new Date();

        const nextPaperStatus =
          input.decision === "ACCEPT"
            ? "ACCEPTED"
            : "REJECTED";

        // 14. Save the permanent Chair Decision.
        //
        // Chair ID comes from the authenticated
        // session, never from the browser body.
        const [savedDecision] = await tx
          .insert(chairDecisions)
          .values({
            submissionId: paper.id,
            paperFileId: currentPdf.id,
            decidedById: session.user.id,

            decision: input.decision,

            feedbackToAuthor:
              input.feedbackToAuthor,

            confidentialNotes:
              input.confidentialNotes,

            decidedAt: now,
          })
          .returning({
            id: chairDecisions.id,
            decision: chairDecisions.decision,
            decidedAt: chairDecisions.decidedAt,
          });

        // 15. Update submission status
        // in the SAME transaction.
        const updatedPapers = await tx
          .update(submissions)
          .set({
            status: nextPaperStatus,
            updatedAt: now,
          })
          .where(
            and(
              eq(submissions.id, paper.id),
              eq(
                submissions.status,
                "REVIEWS_COMPLETED"
              )
            )
          )
          .returning({
            id: submissions.id,
            status: submissions.status,
          });

        if (updatedPapers.length !== 1) {
          throw new ApiError(
            409,
            "Paper status update conflict."
          );
        }

        // 16. Return the final result.
        return {
          decisionId: savedDecision.id,
          decision: savedDecision.decision,
          paperStatus: updatedPapers[0].status,

          totalReviewers,

          decidedAt: savedDecision.decidedAt,
        };
      }
    );

    // Do not expose confidential Chair notes
    // or any private Reviewer information.
    return jsonResponse({
      ok: true,
      ...result,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
