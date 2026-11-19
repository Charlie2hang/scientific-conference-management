
import { and, eq, inArray } from "drizzle-orm";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { reviews } from "@/db/review-schema";
import { reviewAssignments } from "@/db/review-assignment-schema";
import { paperFiles } from "@/db/paper-file-schema";
import { submissions } from "@/db/submission-schema";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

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

  console.error("Submit Review failed:", error);

  return jsonResponse(
    { error: "Failed to submit Review." },
    500
  );
}

function validOrigin(request: Request): boolean {
  const expectedOrigin = new URL(
    process.env.BETTER_AUTH_URL ??
      "http://localhost:3000"
  ).origin;

  return (
    request.headers.get("origin") === expectedOrigin
  );
}

function isValidScore(
  value: number | null
): boolean {
  return (
    value !== null &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 5
  );
}

// --------------------------------------------------
// POST — Submit Review permanently.
// --------------------------------------------------

export async function POST(
  request: Request,
  context: RouteContext
) {
  // 1. Same-origin check.
  if (!validOrigin(request)) {
    return jsonResponse(
      { error: "Invalid origin." },
      403
    );
  }

  try {
    // 2. Authenticate.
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

    // 3. Validate Assignment ID.
    const { id } = await context.params;

    if (!UUID_PATTERN.test(id)) {
      return jsonResponse(
        { error: "Assignment not found." },
        404
      );
    }

    // 4. Submit inside one database transaction.
    const result = await db.transaction(async (tx) => {
      // Lock the current Review Assignment.
      // This prevents a concurrent Draft save
      // from changing the assignment mid-submit.
      const [assignment] = await tx
        .select({
          id: reviewAssignments.id,
          paperFileId: reviewAssignments.paperFileId,
          status: reviewAssignments.status,
        })
        .from(reviewAssignments)
        .where(
          and(
            eq(reviewAssignments.id, id),
            eq(
              reviewAssignments.reviewerId,
              session.user.id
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

      if (assignment.status === "COMPLETED") {
        throw new ApiError(
          409,
          "This Review has already been submitted."
        );
      }

      if (assignment.status !== "IN_PROGRESS") {
        throw new ApiError(
          409,
          "Please save a Draft Review before submitting."
        );
      }

      // Lock the submission using the same
      // assignment -> submission order as
      // the Save Draft Review API.
      const [paper] = await tx
        .select({
          submissionId: submissions.id,
          paperStatus: submissions.status,
          currentVersion: submissions.currentVersion,
          pdfVersion: paperFiles.version,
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

      // Do not submit a review for an older PDF.
      if (paper.pdfVersion !== paper.currentVersion) {
        throw new ApiError(
          409,
          "This assignment is not for the current PDF version."
        );
      }

      // Lock and load the Draft Review.
      const [review] = await tx
        .select({
          id: reviews.id,
          status: reviews.status,
          originalityScore: reviews.originalityScore,
          technicalQualityScore:
            reviews.technicalQualityScore,
          clarityScore: reviews.clarityScore,
          overallComments: reviews.overallComments,
          feedbackToAuthor: reviews.feedbackToAuthor,
          recommendation: reviews.recommendation,
        })
        .from(reviews)
        .where(
          eq(
            reviews.reviewAssignmentId,
            assignment.id
          )
        )
        .for("update");

      if (!review) {
        throw new ApiError(
          409,
          "No Draft Review found."
        );
      }

      if (review.status !== "DRAFT") {
        throw new ApiError(
          409,
          "This Review has already been submitted."
        );
      }

      // 5. Check all required fields.
      const complete =
        isValidScore(review.originalityScore) &&
        isValidScore(review.technicalQualityScore) &&
        isValidScore(review.clarityScore) &&
        review.overallComments.trim().length > 0 &&
        review.feedbackToAuthor.trim().length > 0 &&
        (
          review.recommendation === "ACCEPT" ||
          review.recommendation === "REJECT"
        );

      if (!complete) {
        throw new ApiError(
          400,
          "Complete all three scores, Overall Comments, Feedback to Author, and Recommendation before submitting."
        );
      }

      const now = new Date();

      // 6. Submit the review.
      const submittedReviews = await tx
        .update(reviews)
        .set({
          status: "SUBMITTED",
          submittedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(reviews.id, review.id),
            eq(reviews.status, "DRAFT")
          )
        )
        .returning({
          id: reviews.id,
          status: reviews.status,
          submittedAt: reviews.submittedAt,
        });

      if (submittedReviews.length !== 1) {
        throw new ApiError(
          409,
          "Review submission conflict."
        );
      }

      // 7. Mark this assignment COMPLETED.
      const completedAssignments = await tx
        .update(reviewAssignments)
        .set({
          status: "COMPLETED",
          completedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(reviewAssignments.id, assignment.id),
            eq(
              reviewAssignments.status,
              "IN_PROGRESS"
            )
          )
        )
        .returning({
          id: reviewAssignments.id,
        });

      if (completedAssignments.length !== 1) {
        throw new ApiError(
          409,
          "Assignment completion conflict."
        );
      }

      // 8. Inspect the two assignments
      // belonging to this exact PDF version.
      const allAssignments = await tx
        .select({
          id: reviewAssignments.id,
          slot: reviewAssignments.slot,
          status: reviewAssignments.status,
        })
        .from(reviewAssignments)
        .where(
          eq(
            reviewAssignments.paperFileId,
            assignment.paperFileId
          )
        );

      if (
        allAssignments.length !== 2 ||
        !allAssignments.some((item) => item.slot === 1) ||
        !allAssignments.some((item) => item.slot === 2)
      ) {
        throw new ApiError(
          409,
          "Expected exactly two review assignments."
        );
      }

      const allCompleted = allAssignments.every(
        (item) => item.status === "COMPLETED"
      );

      let paperStatus:
        | "UNDER_REVIEW"
        | "REVIEWS_COMPLETED" = "UNDER_REVIEW";

      if (allCompleted) {
        // Check that both reviews are really submitted.
        const submittedRecords = await tx
          .select({
            assignmentId: reviews.reviewAssignmentId,
            status: reviews.status,
          })
          .from(reviews)
          .where(
            inArray(
              reviews.reviewAssignmentId,
              allAssignments.map((item) => item.id)
            )
          );

        const bothReviewsSubmitted =
          submittedRecords.length === 2 &&
          submittedRecords.every(
            (item) => item.status === "SUBMITTED"
          );

        if (!bothReviewsSubmitted) {
          throw new ApiError(
            409,
            "Assignment and Review statuses are inconsistent."
          );
        }

        // 9. Both reviewers finished.
        // The Chair may now make a decision.
        const updatedPapers = await tx
          .update(submissions)
          .set({
            status: "REVIEWS_COMPLETED",
            updatedAt: now,
          })
          .where(
            and(
              eq(
                submissions.id,
                paper.submissionId
              ),
              eq(
                submissions.status,
                "UNDER_REVIEW"
              )
            )
          )
          .returning({
            id: submissions.id,
          });

        if (updatedPapers.length !== 1) {
          throw new ApiError(
            409,
            "Paper status update conflict."
          );
        }

        paperStatus = "REVIEWS_COMPLETED";
      }

      return {
        reviewId: submittedReviews[0].id,
        submittedAt: submittedReviews[0].submittedAt,
        paperStatus,
      };
    });

    return jsonResponse({
      ok: true,
      reviewStatus: "SUBMITTED",
      assignmentStatus: "COMPLETED",
      paperStatus: result.paperStatus,
      reviewId: result.reviewId,
      submittedAt: result.submittedAt,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
