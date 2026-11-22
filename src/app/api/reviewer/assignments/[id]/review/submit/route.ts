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

const MIN_REVIEWERS = 2;
const MAX_REVIEWERS = 20;

class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "ApiError";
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

  console.error(
    "Submit Review failed:",
    error
  );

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
// POST - Submit one Review permanently.
//
// Supports any valid number of assignments
// between MIN_REVIEWERS and MAX_REVIEWERS.
//
// The paper becomes REVIEWS_COMPLETED only
// when ALL assigned Reviewers have submitted.
// --------------------------------------------------

export async function POST(
  request: Request,
  context: RouteContext
) {
  // 1. Same-origin protection.
  if (!validOrigin(request)) {
    return jsonResponse(
      { error: "Invalid origin." },
      403
    );
  }

  try {
    // 2. Authenticate the Reviewer.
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

    // 3. Validate the Assignment ID.
    const { id } = await context.params;

    if (!UUID_PATTERN.test(id)) {
      return jsonResponse(
        { error: "Assignment not found." },
        404
      );
    }

    // 4. Perform the submission transaction.
    const result = await db.transaction(
      async (tx) => {
        // Lock the current assignment.
        // This keeps the same lock ordering
        // as our Save Draft Review API.
        const [assignment] = await tx
          .select({
            id: reviewAssignments.id,
            paperFileId:
              reviewAssignments.paperFileId,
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

        // 5. Lock and verify the associated paper.
        const [paper] = await tx
          .select({
            submissionId: submissions.id,
            paperStatus: submissions.status,
            currentVersion:
              submissions.currentVersion,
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

        if (
          paper.pdfVersion !== paper.currentVersion
        ) {
          throw new ApiError(
            409,
            "This assignment does not match the current PDF version."
          );
        }

        // 6. Lock and validate this Reviewer's draft.
        const [review] = await tx
          .select({
            id: reviews.id,
            status: reviews.status,

            originalityScore:
              reviews.originalityScore,

            technicalQualityScore:
              reviews.technicalQualityScore,

            clarityScore: reviews.clarityScore,

            overallComments:
              reviews.overallComments,

            feedbackToAuthor:
              reviews.feedbackToAuthor,

            recommendation:
              reviews.recommendation,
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

        // 7. Require complete Review information.
        const complete =
          isValidScore(review.originalityScore) &&
          isValidScore(
            review.technicalQualityScore
          ) &&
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

        // 8. Submit this Review.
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

        // 9. Mark this assignment COMPLETED.
        const completedAssignments = await tx
          .update(reviewAssignments)
          .set({
            status: "COMPLETED",
            completedAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(
                reviewAssignments.id,
                assignment.id
              ),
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

        // 10. Load ALL Reviewer assignments
        // for this exact PDF version.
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

        const totalReviewers =
          allAssignments.length;

        // There must be at least two Reviewers.
        if (
          totalReviewers < MIN_REVIEWERS ||
          totalReviewers > MAX_REVIEWERS
        ) {
          throw new ApiError(
            409,
            "Invalid number of Reviewer assignments."
          );
        }

        // Verify slots are exactly 1 through N.
        // For example: [1, 2, 3], not [1, 3, 4].
        const sortedSlots = allAssignments
          .map((item) => item.slot)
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

        // 11. Count completed assignments.
        const completedCount =
          allAssignments.filter(
            (item) => item.status === "COMPLETED"
          ).length;

        const allCompleted =
          completedCount === totalReviewers;

        let paperStatus:
          | "UNDER_REVIEW"
          | "REVIEWS_COMPLETED" = "UNDER_REVIEW";

        // 12. Only the LAST Reviewer can
        // finish the paper's review stage.
        if (allCompleted) {
          const allAssignmentIds =
            allAssignments.map(
              (item) => item.id
            );

          // Check that every completed assignment
          // has a formally submitted Review.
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
                allAssignmentIds
              )
            );

          const assignmentIdSet = new Set(
            allAssignmentIds
          );

          const allReviewsSubmitted =
            reviewRows.length === totalReviewers &&
            reviewRows.every(
              (item) =>
                item.status === "SUBMITTED" &&
                assignmentIdSet.has(
                  item.assignmentId
                )
            );

          if (!allReviewsSubmitted) {
            throw new ApiError(
              409,
              "Reviewer assignment and Review statuses are inconsistent."
            );
          }

          // Every Reviewer has finished.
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

        // Return only the reviewer's own submission result.
        // Aggregate review progress stays within the transaction
        // and is available to Chair via Chair-only pages.
        return {
          reviewId: submittedReviews[0].id,
          submittedAt:
            submittedReviews[0].submittedAt,
          paperStatus,
        };
      }
    );

    return jsonResponse({
      ok: true,

      reviewStatus: "SUBMITTED",
      assignmentStatus: "COMPLETED",

      paperStatus: result.paperStatus,

      // Do not disclose the other reviewers' progress.
      reviewId: result.reviewId,
      submittedAt: result.submittedAt,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
