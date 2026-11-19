
import { connection } from "next/server";
import { and, eq } from "drizzle-orm";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { reviews } from "@/db/review-schema";
import { reviewAssignments } from "@/db/review-assignment-schema";
import { paperFiles } from "@/db/paper-file-schema";
import { submissions } from "@/db/submission-schema";

type RouteContext = {
  params: Promise<{ id: string }>;
};

type DraftReviewInput = {
  originalityScore: number | null;
  technicalQualityScore: number | null;
  clarityScore: number | null;
  overallComments: string;
  feedbackToAuthor: string;
  confidentialCommentsToChair: string;
  recommendation: "ACCEPT" | "REJECT" | null;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

const MAX_BODY_BYTES = 32 * 1024;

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

  console.error("Review API error:", error);

  return jsonResponse(
    { error: "Failed to process review." },
    500
  );
}

function validOrigin(request: Request): boolean {
  const expected = new URL(
    process.env.BETTER_AUTH_URL ??
      "http://localhost:3000"
  ).origin;

  return request.headers.get("origin") === expected;
}

async function authenticateReviewer(
  request: Request,
  context: RouteContext
): Promise<
  | { userId: string; assignmentId: string }
  | Response
> {
  const session = await auth.api.getSession({
    headers: request.headers,
  });

  if (!session) {
    return jsonResponse(
      { error: "Unauthorized." },
      401
    );
  }

  if (session.user.role !== "REVIEWER") {
    return jsonResponse(
      { error: "Forbidden." },
      403
    );
  }

  const { id } = await context.params;

  if (!UUID_PATTERN.test(id)) {
    return jsonResponse(
      { error: "Assignment not found." },
      404
    );
  }

  return {
    userId: session.user.id,
    assignmentId: id,
  };
}

function validScore(
  value: unknown
): value is number | null {
  return (
    value === null ||
    (
      typeof value === "number" &&
      Number.isInteger(value) &&
      value >= 1 &&
      value <= 5
    )
  );
}

function validateDraft(
  body: unknown
): DraftReviewInput | null {
  if (
    typeof body !== "object" ||
    body === null ||
    Array.isArray(body)
  ) {
    return null;
  }

  const input = body as Record<string, unknown>;

  if (
    !validScore(input.originalityScore) ||
    !validScore(input.technicalQualityScore) ||
    !validScore(input.clarityScore)
  ) {
    return null;
  }

  const textFields = [
    "overallComments",
    "feedbackToAuthor",
    "confidentialCommentsToChair",
  ] as const;

  for (const field of textFields) {
    const value = input[field];

    if (
      typeof value !== "string" ||
      value.length > 6000
    ) {
      return null;
    }
  }

  if (
    input.recommendation !== null &&
    input.recommendation !== "ACCEPT" &&
    input.recommendation !== "REJECT"
  ) {
    return null;
  }

  return {
    originalityScore: input.originalityScore,
    technicalQualityScore: input.technicalQualityScore,
    clarityScore: input.clarityScore,
    overallComments:
      (input.overallComments as string).trim(),
    feedbackToAuthor:
      (input.feedbackToAuthor as string).trim(),
    confidentialCommentsToChair:
      (input.confidentialCommentsToChair as string).trim(),
    recommendation: input.recommendation,
  } as DraftReviewInput;
}

async function readJson(request: Request): Promise<unknown> {
  const contentLength = request.headers.get(
    "content-length"
  );

  if (contentLength !== null) {
    const length = Number(contentLength);

    if (
      !Number.isFinite(length) ||
      length < 0 ||
      length > MAX_BODY_BYTES
    ) {
      throw new ApiError(
        413,
        "Review request is too large."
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
      "Review request is too large."
    );
  }

  try {
    return JSON.parse(rawBody) as unknown;
  } catch {
    throw new ApiError(400, "Invalid JSON.");
  }
}

// --------------------------------------------------
// GET — Load only the current Reviewer's review.
// --------------------------------------------------

export async function GET(
  request: Request,
  context: RouteContext
) {
  await connection();

  try {
    const access = await authenticateReviewer(
      request,
      context
    );

    if (access instanceof Response) {
      return access;
    }

    const [assignment] = await db
      .select({
        status: reviewAssignments.status,
        paperStatus: submissions.status,
      })
      .from(reviewAssignments)
      .innerJoin(
        paperFiles,
        eq(
          reviewAssignments.paperFileId,
          paperFiles.id
        )
      )
      .innerJoin(
        submissions,
        eq(
          paperFiles.submissionId,
          submissions.id
        )
      )
      .where(
        and(
          eq(
            reviewAssignments.id,
            access.assignmentId
          ),
          eq(
            reviewAssignments.reviewerId,
            access.userId
          )
        )
      )
      .limit(1);

    if (!assignment) {
      return jsonResponse(
        { error: "Assignment not found." },
        404
      );
    }

    const [review] = await db
      .select({
        id: reviews.id,
        originalityScore: reviews.originalityScore,
        technicalQualityScore:
          reviews.technicalQualityScore,
        clarityScore: reviews.clarityScore,
        overallComments: reviews.overallComments,
        feedbackToAuthor: reviews.feedbackToAuthor,
        confidentialCommentsToChair:
          reviews.confidentialCommentsToChair,
        recommendation: reviews.recommendation,
        status: reviews.status,
        updatedAt: reviews.updatedAt,
        submittedAt: reviews.submittedAt,
      })
      .from(reviews)
      .where(
        eq(
          reviews.reviewAssignmentId,
          access.assignmentId
        )
      )
      .limit(1);

    const canEdit =
      assignment.paperStatus === "UNDER_REVIEW" &&
      (
        assignment.status === "ASSIGNED" ||
        assignment.status === "IN_PROGRESS"
      ) &&
      review?.status !== "SUBMITTED";

    return jsonResponse({
      review: review ?? null,
      assignmentStatus: assignment.status,
      canEdit,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

// --------------------------------------------------
// PUT — Create or update a Draft Review.
// Never allow a Reviewer to modify a submitted review.
// --------------------------------------------------

export async function PUT(
  request: Request,
  context: RouteContext
) {
  if (!validOrigin(request)) {
    return jsonResponse(
      { error: "Invalid origin." },
      403
    );
  }

  try {
    const access = await authenticateReviewer(
      request,
      context
    );

    if (access instanceof Response) {
      return access;
    }

    const body = await readJson(request);
    const input = validateDraft(body);

    if (!input) {
      return jsonResponse(
        { error: "Invalid review data." },
        400
      );
    }

    const saved = await db.transaction(async (tx) => {
      // Lock this assignment while checking and
      // saving the draft.
      const [assignment] = await tx
        .select({
          id: reviewAssignments.id,
          paperFileId: reviewAssignments.paperFileId,
          status: reviewAssignments.status,
        })
        .from(reviewAssignments)
        .where(
          and(
            eq(
              reviewAssignments.id,
              access.assignmentId
            ),
            eq(
              reviewAssignments.reviewerId,
              access.userId
            )
          )
        )
        .for("update");

      if (!assignment) {
        throw new ApiError(
          404,
          "Assignment not found."
        );
      }

      if (
        assignment.status !== "ASSIGNED" &&
        assignment.status !== "IN_PROGRESS"
      ) {
        throw new ApiError(
          409,
          "This review is no longer editable."
        );
      }

      // Lock the submission while verifying
      // that its review period is still active.
      const [paper] = await tx
        .select({
          paperStatus: submissions.status,
        })
        .from(paperFiles)
        .innerJoin(
          submissions,
          eq(
            paperFiles.submissionId,
            submissions.id
          )
        )
        .where(
          eq(
            paperFiles.id,
            assignment.paperFileId
          )
        )
        .for("update", {
          of: submissions,
        });

      if (
        !paper ||
        paper.paperStatus !== "UNDER_REVIEW"
      ) {
        throw new ApiError(
          409,
          "The paper is not accepting reviews."
        );
      }

      // Insert on first save, update on later saves.
      // The WHERE clause prevents overwriting
      // an already submitted review.
      const [draft] = await tx
        .insert(reviews)
        .values({
          reviewAssignmentId: access.assignmentId,
          status: "DRAFT",
          ...input,
        })
        .onConflictDoUpdate({
          target: reviews.reviewAssignmentId,
          set: {
            ...input,
            updatedAt: new Date(),
          },
          setWhere: eq(reviews.status, "DRAFT"),
        })
        .returning({
          id: reviews.id,
          status: reviews.status,
          originalityScore: reviews.originalityScore,
          technicalQualityScore:
            reviews.technicalQualityScore,
          clarityScore: reviews.clarityScore,
          overallComments: reviews.overallComments,
          feedbackToAuthor: reviews.feedbackToAuthor,
          confidentialCommentsToChair:
            reviews.confidentialCommentsToChair,
          recommendation: reviews.recommendation,
          updatedAt: reviews.updatedAt,
        });

      if (!draft) {
        throw new ApiError(
          409,
          "Submitted reviews cannot be modified."
        );
      }

      // The first draft save changes
      // ASSIGNED -> IN_PROGRESS.
      if (assignment.status === "ASSIGNED") {
        await tx
          .update(reviewAssignments)
          .set({
            status: "IN_PROGRESS",
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(
                reviewAssignments.id,
                access.assignmentId
              ),
              eq(
                reviewAssignments.status,
                "ASSIGNED"
              )
            )
          );
      }

      return draft;
    });

    return jsonResponse({
      ok: true,
      review: saved,
      assignmentStatus: "IN_PROGRESS",
    });
  } catch (error) {
    return errorResponse(error);
  }
}
