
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

const MAX_BODY_BYTES = 32 * 1024;
const MAX_TEXT_LENGTH = 6000;

class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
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

function errorResponse(error: unknown): Response {
  if (error instanceof ApiError) {
    return jsonResponse(
      { error: error.message },
      error.status
    );
  }

  console.error("Chair Decision API failed:", error);

  return jsonResponse(
    { error: "Failed to save Chair Decision." },
    500
  );
}

// --------------------------------------------------
// Check same-origin requests.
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
// Validate the Chair Decision form.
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

  if (typeof data.feedbackToAuthor !== "string") {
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

  if (confidentialNotes.length > MAX_TEXT_LENGTH) {
    return null;
  }

  return {
    decision: data.decision,
    feedbackToAuthor,
    confidentialNotes,
  };
}

// --------------------------------------------------
// Read a small JSON request.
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

  const text = await request.text();

  if (
    new TextEncoder().encode(text).byteLength >
    MAX_BODY_BYTES
  ) {
    throw new ApiError(
      413,
      "Request body is too large."
    );
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ApiError(400, "Invalid JSON.");
  }
}

// --------------------------------------------------
// POST — Make a final Chair Decision.
// --------------------------------------------------

export async function POST(
  request: Request,
  context: RouteContext
) {
  try {
    // 1. Protect against cross-origin requests.
    if (!hasValidOrigin(request)) {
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

    // Only Chair accounts may decide.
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

    // 4. Validate request body.
    const rawBody = await readRequestBody(request);
    const input = validateDecision(rawBody);

    if (!input) {
      return jsonResponse(
        { error: "Invalid Chair Decision data." },
        400
      );
    }

    // 5. Perform all database changes atomically.
    const result = await db.transaction(async (tx) => {
      // Lock the paper to prevent concurrent
      // or duplicate final decisions.
      const [paper] = await tx
        .select({
          id: submissions.id,
          status: submissions.status,
          currentVersion: submissions.currentVersion,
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

      // Chair may decide only after both reviews.
      if (paper.status !== "REVIEWS_COMPLETED") {
        throw new ApiError(
          409,
          "This paper is not ready for a Chair Decision."
        );
      }

      // 6. Resolve the exact current PDF version.
      const [currentPdf] = await tx
        .select({
          id: paperFiles.id,
        })
        .from(paperFiles)
        .where(
          and(
            eq(paperFiles.submissionId, paper.id),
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

      // 7. Verify exactly two assignments,
      // both belonging to this PDF version.
      const assignments = await tx
        .select({
          id: reviewAssignments.id,
          slot: reviewAssignments.slot,
          reviewerId: reviewAssignments.reviewerId,
          status: reviewAssignments.status,
        })
        .from(reviewAssignments)
        .where(
          eq(
            reviewAssignments.paperFileId,
            currentPdf.id
          )
        );

      const validAssignments =
        assignments.length === 2 &&
        assignments.some((item) => item.slot === 1) &&
        assignments.some((item) => item.slot === 2) &&
        assignments[0].reviewerId !==
          assignments[1].reviewerId &&
        assignments.every(
          (item) => item.status === "COMPLETED"
        );

      if (!validAssignments) {
        throw new ApiError(
          409,
          "Both reviewer assignments must be completed."
        );
      }

      // 8. Confirm both formal Reviews
      // are actually SUBMITTED.
      const reviewRows = await tx
        .select({
          assignmentId: reviews.reviewAssignmentId,
          status: reviews.status,
        })
        .from(reviews)
        .where(
          inArray(
            reviews.reviewAssignmentId,
            assignments.map((item) => item.id)
          )
        );

      const bothSubmitted =
        reviewRows.length === 2 &&
        reviewRows.every(
          (item) => item.status === "SUBMITTED"
        );

      if (!bothSubmitted) {
        throw new ApiError(
          409,
          "Both formal Reviews must be submitted."
        );
      }

      // 9. Defend against duplicate decisions.
      const [existingDecision] = await tx
        .select({
          id: chairDecisions.id,
        })
        .from(chairDecisions)
        .where(
          eq(chairDecisions.submissionId, paper.id)
        )
        .limit(1);

      if (existingDecision) {
        throw new ApiError(
          409,
          "A final Chair Decision already exists."
        );
      }

      const now = new Date();

      const nextPaperStatus =
        input.decision === "ACCEPT"
          ? "ACCEPTED"
          : "REJECTED";

      // 10. Save the permanent Chair Decision.
      // Identity comes from the authenticated session,
      // not from the browser request body.
      const [savedDecision] = await tx
        .insert(chairDecisions)
        .values({
          submissionId: paper.id,
          paperFileId: currentPdf.id,
          decidedById: session.user.id,
          decision: input.decision,
          feedbackToAuthor: input.feedbackToAuthor,
          confidentialNotes: input.confidentialNotes,
          decidedAt: now,
        })
        .returning({
          id: chairDecisions.id,
          decision: chairDecisions.decision,
          decidedAt: chairDecisions.decidedAt,
        });

      // 11. Update paper status
      // inside the SAME transaction.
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

      return {
        decisionId: savedDecision.id,
        decision: savedDecision.decision,
        paperStatus: updatedPapers[0].status,
        decidedAt: savedDecision.decidedAt,
      };
    });

    // Never return confidential Chair notes
    // or other private data unnecessarily.
    return jsonResponse({
      ok: true,
      ...result,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
