
import { Suspense } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { and, asc, eq, inArray } from "drizzle-orm";

import { auth } from "@/lib/auth";
import { db } from "@/db";

import { user } from "@/db/auth-schema";
import { submissions } from "@/db/submission-schema";
import { paperFiles } from "@/db/paper-file-schema";
import { reviewAssignments } from "@/db/review-assignment-schema";
import { reviews } from "@/db/review-schema";
import { annotations } from "@/db/annotation-schema";
import { chairDecisions } from "@/db/chair-decision-schema";

import ChairDecisionForm from "./chair-decision-form";

const UUID_PATTERN =
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

type PageProps = {
  params: Promise<{ id: string }>;
};

// --------------------------------------------------
// Reusable score display.
// --------------------------------------------------

function ScoreDisplay({
  label,
  value,
}: {
  label: string;
  value: number | null;
}) {
  return (
    <div className="rounded-lg border bg-gray-50 p-4">
      <p className="text-sm text-gray-600">
        {label}
      </p>

      <p className="mt-2 text-2xl font-bold">
        {value === null ? "—" : `${value} / 5`}
      </p>
    </div>
  );
}

// --------------------------------------------------
// Reusable review comment display.
// --------------------------------------------------

function ReviewText({
  title,
  content,
}: {
  title: string;
  content: string | null;
}) {
  return (
    <div>
      <h3 className="text-sm font-semibold">
        {title}
      </h3>

      <div className="mt-2 whitespace-pre-wrap rounded-md border bg-gray-50 p-4 text-sm text-gray-800">
        {content?.trim() || "No comments provided."}
      </div>
    </div>
  );
}

// --------------------------------------------------
// Chair-only Review Details page.
// --------------------------------------------------

async function ChairReviewsContent({
  params,
}: PageProps) {
  // ----------------------------------------------
  // 1. Authenticate the Chair.
  // ----------------------------------------------

  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect("/login");
  }

  if (session.user.role !== "CHAIR") {
    notFound();
  }

  const { id } = await params;

  if (!UUID_PATTERN.test(id)) {
    notFound();
  }

  // ----------------------------------------------
  // 2. Load submission and current PDF.
  // ----------------------------------------------

  const [paper] = await db
    .select({
      submissionId: submissions.id,
      title: submissions.title,
      status: submissions.status,
      currentVersion: submissions.currentVersion,
      paperFileId: paperFiles.id,
      pdfVersion: paperFiles.version,
    })
    .from(submissions)
    .innerJoin(
      paperFiles,
      and(
        eq(
          paperFiles.submissionId,
          submissions.id
        ),
        eq(
          paperFiles.version,
          submissions.currentVersion
        )
      )
    )
    .where(eq(submissions.id, id))
    .limit(1);

  if (!paper) {
    notFound();
  }

  // No review details for papers that have
  // not entered the review process.
  if (
    paper.status === "DRAFT" ||
    paper.status === "SUBMITTED" ||
    paper.status === "RESUBMITTED"
  ) {
    notFound();
  }

  // ----------------------------------------------
  // 3. Load reviewer assignments and reviews.
  // ----------------------------------------------

  // Only SUBMITTED review contents are joined.
  // Draft review contents remain private.

  const assignmentRows = await db
    .select({
      assignmentId: reviewAssignments.id,
      slot: reviewAssignments.slot,
      assignmentStatus: reviewAssignments.status,

      reviewerName: user.name,
      reviewerEmail: user.email,

      reviewId: reviews.id,
      reviewStatus: reviews.status,

      originalityScore: reviews.originalityScore,

      technicalQualityScore:
        reviews.technicalQualityScore,

      clarityScore: reviews.clarityScore,

      overallComments: reviews.overallComments,

      feedbackToAuthor: reviews.feedbackToAuthor,

      confidentialCommentsToChair:
        reviews.confidentialCommentsToChair,

      recommendation: reviews.recommendation,

      submittedAt: reviews.submittedAt,
    })
    .from(reviewAssignments)
    .innerJoin(
      user,
      eq(reviewAssignments.reviewerId, user.id)
    )
    .leftJoin(
      reviews,
      and(
        eq(
          reviews.reviewAssignmentId,
          reviewAssignments.id
        ),
        eq(reviews.status, "SUBMITTED")
      )
    )
    .where(
      eq(
        reviewAssignments.paperFileId,
        paper.paperFileId
      )
    )
    .orderBy(asc(reviewAssignments.slot));

  // ----------------------------------------------
  // 4. Load annotations for submitted Reviews.
  // ----------------------------------------------

  const submittedAssignmentIds = assignmentRows
    .filter(
      (row) => row.reviewStatus === "SUBMITTED"
    )
    .map((row) => row.assignmentId);

  const annotationRows =
    submittedAssignmentIds.length > 0
      ? await db
          .select({
            id: annotations.id,

            reviewAssignmentId:
              annotations.reviewAssignmentId,

            pageNumber: annotations.pageNumber,

            selectedText: annotations.selectedText,

            comment: annotations.comment,
          })
          .from(annotations)
          .where(
            and(
              eq(
                annotations.paperFileId,
                paper.paperFileId
              ),

              eq(
                annotations.scope,
                "REVIEW"
              ),

              inArray(
                annotations.reviewAssignmentId,
                submittedAssignmentIds
              )
            )
          )
          .orderBy(
            asc(annotations.pageNumber)
          )
      : [];

  // ----------------------------------------------
  // 5. Count completed Reviews.
  // ----------------------------------------------

  const submittedCount = assignmentRows.filter(
    (row) => row.reviewStatus === "SUBMITTED"
  ).length;

  // ----------------------------------------------
  // 6. Load an existing final Chair Decision.
  // ----------------------------------------------

  // Only Chair accounts reach this query.
  // The decision may not exist yet.

  const [existingDecision] = await db
    .select({
      decision: chairDecisions.decision,

      feedbackToAuthor:
        chairDecisions.feedbackToAuthor,

      confidentialNotes:
        chairDecisions.confidentialNotes,

      decidedAt: chairDecisions.decidedAt,
    })
    .from(chairDecisions)
    .where(
      eq(
        chairDecisions.submissionId,
        paper.submissionId
      )
    )
    .limit(1);

  // ----------------------------------------------
  // 7. Determine whether Chair can decide.
  // ----------------------------------------------

  const readyForDecision =
    paper.status === "REVIEWS_COMPLETED" &&
    assignmentRows.length === 2 &&
    assignmentRows.every(
      (row) =>
        row.assignmentStatus === "COMPLETED"
    ) &&
    submittedCount === 2 &&
    !existingDecision;

  // ----------------------------------------------
  // 8. Render Chair Review Details.
  // ----------------------------------------------

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-8 text-gray-900">
      <div className="mx-auto max-w-5xl">

        {/* Back navigation */}

        <Link
          href="/chair"
          className="text-sm text-blue-700 hover:underline"
        >
          Back to Chair Dashboard
        </Link>

        <h1 className="mt-5 text-2xl font-bold">
          Chair — Review Details
        </h1>

        {/* ---------------------------------- */}
        {/* Paper overview */}
        {/* ---------------------------------- */}

        <section className="mt-6 rounded-lg border bg-white p-6">
          <h2 className="text-xl font-semibold">
            {paper.title}
          </h2>

          <div className="mt-3 space-y-2 text-sm text-gray-700">
            <p>
              <strong>Paper Status:</strong>{" "}
              {paper.status}
            </p>

            <p>
              <strong>PDF Version:</strong>{" "}
              {paper.pdfVersion}
            </p>

            <p>
              <strong>Reviews Submitted:</strong>{" "}
              {submittedCount} / 2
            </p>
          </div>

          <div className="mt-5 rounded-md border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
            {existingDecision
              ? "A final Chair Decision has already been recorded."
              : readyForDecision
                ? "Both reviews are submitted. This paper is ready for a Chair Decision."
                : "This paper is not yet ready for a Chair Decision."}
          </div>

          {readyForDecision && (
            <a
              href="#chair-decision-form"
              className="mt-4 inline-block text-sm font-medium text-blue-700 hover:underline"
            >
              Jump to Final Decision Form
            </a>
          )}
        </section>

        {/* ---------------------------------- */}
        {/* Reviewer details */}
        {/* ---------------------------------- */}

        <div className="mt-8 space-y-6">

          {assignmentRows.length === 0 && (
            <p className="rounded-lg border bg-white p-6 text-gray-600">
              No reviewers have been assigned.
            </p>
          )}

          {assignmentRows.map((assignment) => {
            const submitted =
              assignment.reviewStatus === "SUBMITTED";

            const reviewerAnnotations =
              annotationRows.filter(
                (annotation) =>
                  annotation.reviewAssignmentId ===
                  assignment.assignmentId
              );

            return (
              <section
                key={assignment.assignmentId}
                className="rounded-lg border bg-white p-6"
              >

                {/* Reviewer header */}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-xl font-bold">
                    Reviewer {assignment.slot}
                  </h2>

                  <span className="rounded-md bg-gray-100 px-3 py-1 text-sm font-medium">
                    {submitted
                      ? "SUBMITTED"
                      : assignment.assignmentStatus}
                  </span>
                </div>

                {/* Chair-only reviewer identity */}

                <div className="mt-3 space-y-1 text-sm text-gray-600">
                  <p>
                    <strong>Name:</strong>{" "}
                    {assignment.reviewerName}
                  </p>

                  <p>
                    <strong>Email:</strong>{" "}
                    {assignment.reviewerEmail}
                  </p>
                </div>

                {!submitted ? (
                  <p className="mt-6 rounded-md border bg-gray-50 p-4 text-sm text-gray-600">
                    This Reviewer has not submitted
                    a final review yet.
                  </p>
                ) : (
                  <div className="mt-6 space-y-7">

                    {/* ------------------------ */}
                    {/* Quality scores */}
                    {/* ------------------------ */}

                    <div>
                      <h3 className="text-lg font-semibold">
                        Quality Scores
                      </h3>

                      <div className="mt-4 grid gap-4 md:grid-cols-3">
                        <ScoreDisplay
                          label="Originality"
                          value={
                            assignment.originalityScore
                          }
                        />

                        <ScoreDisplay
                          label="Technical Quality"
                          value={
                            assignment.technicalQualityScore
                          }
                        />

                        <ScoreDisplay
                          label="Clarity"
                          value={
                            assignment.clarityScore
                          }
                        />
                      </div>
                    </div>

                    {/* ------------------------ */}
                    {/* Recommendation */}
                    {/* ------------------------ */}

                    <div>
                      <h3 className="text-lg font-semibold">
                        Reviewer Recommendation
                      </h3>

                      <p className="mt-2 inline-block rounded-md border bg-gray-50 px-4 py-2 font-semibold">
                        {assignment.recommendation ===
                        "ACCEPT"
                          ? "Recommend Accept"
                          : assignment.recommendation ===
                              "REJECT"
                            ? "Recommend Reject"
                            : "No Recommendation"}
                      </p>

                      <p className="mt-2 text-xs text-gray-500">
                        The recommendation is advisory.
                        The Chair makes the final decision.
                      </p>
                    </div>

                    {/* ------------------------ */}
                    {/* Review comments */}
                    {/* ------------------------ */}

                    <ReviewText
                      title="Overall Comments"
                      content={
                        assignment.overallComments
                      }
                    />

                    <ReviewText
                      title="Feedback to Author"
                      content={
                        assignment.feedbackToAuthor
                      }
                    />

                    {/* Confidential information */}

                    <div className="rounded-lg border border-gray-300 p-4">
                      <ReviewText
                        title="Confidential Comments to Chair"
                        content={
                          assignment.confidentialCommentsToChair
                        }
                      />

                      <p className="mt-3 text-xs text-gray-600">
                        Chair-only information.
                        Do not release these comments
                        to Authors.
                      </p>
                    </div>

                    {/* ------------------------ */}
                    {/* PDF highlights */}
                    {/* ------------------------ */}

                    <div className="border-t pt-5">
                      <h3 className="text-lg font-semibold">
                        PDF Highlights and Comments (
                        {reviewerAnnotations.length})
                      </h3>

                      {reviewerAnnotations.length === 0 ? (
                        <p className="mt-3 text-sm text-gray-500">
                          No saved annotations.
                        </p>
                      ) : (
                        <div className="mt-4 space-y-3">
                          {reviewerAnnotations.map(
                            (annotation) => (
                              <div
                                key={annotation.id}
                                className="rounded-md border border-yellow-200 bg-yellow-50 p-4"
                              >

                                <p className="text-xs font-medium text-gray-600">
                                  Page{" "}
                                  {annotation.pageNumber}
                                </p>

                                <p className="mt-2 whitespace-pre-wrap text-sm">
                                  {annotation.selectedText}
                                </p>

                                {annotation.comment && (
                                  <div className="mt-3 rounded-md bg-white p-3">
                                    <p className="text-xs font-semibold">
                                      Reviewer Comment
                                    </p>

                                    <p className="mt-1 whitespace-pre-wrap text-sm">
                                      {annotation.comment}
                                    </p>
                                  </div>
                                )}
                              </div>
                            )
                          )}
                        </div>
                      )}
                    </div>

                    {/* ------------------------ */}
                    {/* Submission timestamp */}
                    {/* ------------------------ */}

                    {assignment.submittedAt && (
                      <p className="border-t pt-4 text-xs text-gray-500">
                        Submitted:{" "}
                        {assignment.submittedAt.toLocaleString(
                          "en-CA",
                          {
                            timeZone: "America/Toronto",
                          }
                        )}
                      </p>
                    )}

                  </div>
                )}
              </section>
            );
          })}
        </div>

        {/* ---------------------------------- */}
        {/* Final Chair Decision */}
        {/* ---------------------------------- */}

        <div className="mt-8">
          <ChairDecisionForm
            submissionId={paper.submissionId}
            canDecide={readyForDecision}
            existingDecision={
              existingDecision
                ? {
                    decision:
                      existingDecision.decision,

                    feedbackToAuthor:
                      existingDecision.feedbackToAuthor,

                    confidentialNotes:
                      existingDecision.confidentialNotes,

                    decidedAt:
                      existingDecision.decidedAt.toISOString(),
                  }
                : null
            }
          />
        </div>

      </div>
    </main>
  );
}

// --------------------------------------------------
// Page export with Suspense.
// --------------------------------------------------

export default function ChairReviewsPage({
  params,
}: PageProps) {
  return (
    <Suspense
      fallback={
        <main className="p-8">
          Loading Chair Review Details...
        </main>
      }
    >
      <ChairReviewsContent params={params} />
    </Suspense>
  );
}
