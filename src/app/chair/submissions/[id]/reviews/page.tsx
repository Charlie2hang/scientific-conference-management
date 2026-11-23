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

import ChairDecisionForm, { AddToOfficialFeedback } from "./chair-decision-form";

const UUID_PATTERN =
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

const MIN_REVIEWERS = 2;
const MAX_REVIEWERS = 20;

type PageProps = {
  params: Promise<{ id: string }>;
};

function ScoreDisplay({
  label,
  value,
}: {
  label: string;
  value: number | null;
}) {
  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50 p-4">
      <p className="text-sm text-gray-600">{label}</p>
      <p className="mt-2 text-2xl font-bold">
        {value === null ? "—" : `${value} / 5`}
      </p>
    </div>
  );
}

function ReviewText({
  title,
  content,
}: {
  title: string;
  content: string | null;
}) {
  return (
    <div>
      <h3 className="text-sm font-semibold">{title}</h3>
      <div className="mt-2 whitespace-pre-wrap rounded-md border border-gray-200 bg-gray-50 p-4 text-sm text-gray-800">
        {content?.trim() || "No comments provided."}
      </div>
    </div>
  );
}

async function ChairReviewsContent({ params }: PageProps) {
  // Only an authenticated Chair can see reviewer identities,
  // submitted reviews, confidential feedback and highlights.
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) redirect("/login");
  if (session.user.role !== "CHAIR") notFound();

  const { id } = await params;
  if (!UUID_PATTERN.test(id)) notFound();

  // Always work with the paper's CURRENT PDF version.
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
        eq(paperFiles.submissionId, submissions.id),
        eq(paperFiles.version, submissions.currentVersion)
      )
    )
    .where(eq(submissions.id, id))
    .limit(1);

  if (!paper) notFound();

  if (
    paper.status === "DRAFT" ||
    paper.status === "SUBMITTED" ||
    paper.status === "RESUBMITTED"
  ) {
    notFound();
  }

  // LEFT JOIN only SUBMITTED reviews. Draft review content
  // is intentionally not disclosed on this Chair page.
  const assignmentRows = await db
    .select({
      assignmentId: reviewAssignments.id,
      slot: reviewAssignments.slot,
      reviewerId: reviewAssignments.reviewerId,
      assignmentStatus: reviewAssignments.status,
      reviewerName: user.name,
      reviewerEmail: user.email,
      reviewId: reviews.id,
      reviewStatus: reviews.status,
      originalityScore: reviews.originalityScore,
      technicalQualityScore: reviews.technicalQualityScore,
      clarityScore: reviews.clarityScore,
      overallComments: reviews.overallComments,
      feedbackToAuthor: reviews.feedbackToAuthor,
      confidentialCommentsToChair: reviews.confidentialCommentsToChair,
      recommendation: reviews.recommendation,
      submittedAt: reviews.submittedAt,
    })
    .from(reviewAssignments)
    .innerJoin(user, eq(reviewAssignments.reviewerId, user.id))
    .leftJoin(
      reviews,
      and(
        eq(reviews.reviewAssignmentId, reviewAssignments.id),
        eq(reviews.status, "SUBMITTED")
      )
    )
    .where(eq(reviewAssignments.paperFileId, paper.paperFileId))
    .orderBy(asc(reviewAssignments.slot));

  const totalReviewers = assignmentRows.length;
  const submittedCount = assignmentRows.filter(
    (row) =>
      row.reviewStatus === "SUBMITTED" &&
      row.assignmentStatus === "COMPLETED"
  ).length;

  const remainingCount = Math.max(0, totalReviewers - submittedCount);
  const progressPercent =
    totalReviewers > 0
      ? Math.round((submittedCount / totalReviewers) * 100)
      : 0;

  const submittedAssignmentIds = assignmentRows
    .filter(
      (row) =>
        row.reviewStatus === "SUBMITTED" &&
        row.assignmentStatus === "COMPLETED"
    )
    .map((row) => row.assignmentId);

  // Highlights remain visible to the Chair only after the
  // corresponding reviewer has formally submitted the Review.
  const annotationRows =
    submittedAssignmentIds.length > 0
      ? await db
          .select({
            id: annotations.id,
            reviewAssignmentId: annotations.reviewAssignmentId,
            pageNumber: annotations.pageNumber,
            selectedText: annotations.selectedText,
            comment: annotations.comment,
          })
          .from(annotations)
          .where(
            and(
              eq(annotations.paperFileId, paper.paperFileId),
              eq(annotations.scope, "REVIEW"),
              inArray(
                annotations.reviewAssignmentId,
                submittedAssignmentIds
              )
            )
          )
          .orderBy(asc(annotations.pageNumber))
      : [];

  const [existingDecision] = await db
    .select({
      decision: chairDecisions.decision,
      feedbackToAuthor: chairDecisions.feedbackToAuthor,
      confidentialNotes: chairDecisions.confidentialNotes,
      decidedAt: chairDecisions.decidedAt,
    })
    .from(chairDecisions)
    .where(eq(chairDecisions.submissionId, paper.submissionId))
    .limit(1);

  // Match the server-side Chair Decision API's N-reviewer rules.
  const orderedSlots = assignmentRows
    .map((row) => row.slot)
    .sort((a, b) => a - b);

  const validSlots = orderedSlots.every(
    (slot, index) => slot === index + 1
  );

  const uniqueReviewers =
    new Set(assignmentRows.map((row) => row.reviewerId)).size ===
    totalReviewers;

  const readyForDecision =
    paper.status === "REVIEWS_COMPLETED" &&
    totalReviewers >= MIN_REVIEWERS &&
    totalReviewers <= MAX_REVIEWERS &&
    validSlots &&
    uniqueReviewers &&
    submittedCount === totalReviewers &&
    !existingDecision;

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-8 text-gray-900">
      <div className="mx-auto max-w-5xl">
        <Link
          href="/chair"
          className="text-sm font-medium text-blue-700 hover:underline"
        >
          Back to Chair Dashboard
        </Link>

        <h1 className="mt-5 text-2xl font-bold">Chair — Review Details</h1>

        {/* Paper overview and dynamic review progress */}
        <section className="mt-6 rounded-lg border border-gray-200 bg-white p-6">
          <h2 className="text-xl font-semibold">{paper.title}</h2>

          <div className="mt-3 space-y-2 text-sm text-gray-700">
            <p>
              <strong>Paper Status:</strong> {paper.status}
            </p>
            <p>
              <strong>PDF Version:</strong> {paper.pdfVersion}
            </p>
            <p>
              <strong>Assigned Reviewers:</strong> {totalReviewers}
            </p>
            <p>
              <strong>Reviews Submitted:</strong> {submittedCount} /{" "}
              {totalReviewers}
            </p>
            <p>
              <strong>Remaining:</strong> {remainingCount}
            </p>
          </div>

          <div className="mt-5">
            <div className="mb-2 flex justify-between text-xs text-gray-600">
              <span>Review progress</span>
              <span>{progressPercent}%</span>
            </div>
            <div
              role="progressbar"
              aria-label="Submitted review progress"
              aria-valuemin={0}
              aria-valuemax={totalReviewers}
              aria-valuenow={submittedCount}
              className="h-2.5 overflow-hidden rounded-full bg-gray-200"
            >
              <div
                className="h-full rounded-full bg-blue-600 transition-all"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          <div className="mt-5 rounded-md border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
            {existingDecision
              ? "A final Chair Decision has already been recorded."
              : readyForDecision
                ? `All ${totalReviewers} reviews are submitted. This paper is ready for a Chair Decision.`
                : totalReviewers < MIN_REVIEWERS
                  ? "This paper does not have the required minimum of two Reviewers."
                  : `${remainingCount} of ${totalReviewers} Reviewers still need to complete a formal Review, or the paper is not yet ready for a Chair Decision.`}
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

        {/* Each assigned reviewer has their own review card. */}
        <ChairDecisionForm
          key={paper.submissionId}
          submissionId={paper.submissionId}
          canDecide={readyForDecision}
          existingDecision={
            existingDecision
              ? {
                  decision: existingDecision.decision,
                  feedbackToAuthor: existingDecision.feedbackToAuthor,
                  confidentialNotes: existingDecision.confidentialNotes,
                  decidedAt: existingDecision.decidedAt.toISOString(),
                }
              : null
          }
        >
          {assignmentRows.length === 0 && (
            <p className="rounded-lg border bg-white p-6 text-gray-600">
              No reviewers have been assigned.
            </p>
          )}

          {assignmentRows.map((assignment) => {
            const submitted =
              assignment.assignmentStatus === "COMPLETED" &&
              assignment.reviewStatus === "SUBMITTED";

            const reviewerAnnotations = annotationRows.filter(
              (annotation) =>
                annotation.reviewAssignmentId === assignment.assignmentId
            );

            return (
              <section
                key={assignment.assignmentId}
                className="rounded-lg border border-gray-200 bg-white p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-xl font-bold">
                    Reviewer {assignment.slot}
                  </h2>
                  <span className="rounded-md bg-gray-100 px-3 py-1 text-sm font-medium">
                    {submitted ? "SUBMITTED" : assignment.assignmentStatus}
                  </span>
                </div>

                {/* Only Chairs may see reviewer names and emails. */}
                <div className="mt-3 space-y-1 text-sm text-gray-600">
                  <p>
                    <strong>Name:</strong> {assignment.reviewerName}
                  </p>
                  <p>
                    <strong>Email:</strong> {assignment.reviewerEmail}
                  </p>
                </div>

                {!submitted ? (
                  <p className="mt-6 rounded-md border bg-gray-50 p-4 text-sm text-gray-600">
                    This Reviewer has not submitted a final Review yet.
                    Draft Review content is not displayed.
                  </p>
                ) : (
                  <div className="mt-6 space-y-7">
                    <div>
                      <h3 className="text-lg font-semibold">Quality Scores</h3>
                      <div className="mt-4 grid gap-4 md:grid-cols-3">
                        <ScoreDisplay
                          label="Originality"
                          value={assignment.originalityScore}
                        />
                        <ScoreDisplay
                          label="Technical Quality"
                          value={assignment.technicalQualityScore}
                        />
                        <ScoreDisplay
                          label="Clarity"
                          value={assignment.clarityScore}
                        />
                      </div>
                    </div>

                    <div>
                      <h3 className="text-lg font-semibold">
                        Reviewer Recommendation
                      </h3>
                      <p className="mt-2 inline-block rounded-md border bg-gray-50 px-4 py-2 font-semibold">
                        {assignment.recommendation === "ACCEPT"
                          ? "Recommend Accept"
                          : assignment.recommendation === "REJECT"
                            ? "Recommend Reject"
                            : "No Recommendation"}
                      </p>
                      <p className="mt-2 text-xs text-gray-500">
                        Recommendations are advisory. The Chair makes the
                        final decision.
                      </p>
                    </div>

                    <ReviewText
                      title="Overall Comments"
                      content={assignment.overallComments}
                    />
                    <div>
                      <ReviewText
                        title="Feedback to Author"
                        content={assignment.feedbackToAuthor}
                      />
                      {readyForDecision && assignment.feedbackToAuthor && (
                        <AddToOfficialFeedback feedback={assignment.feedbackToAuthor} />
                      )}
                    </div>

                    <div className="rounded-lg border border-gray-300 p-4">
                      <ReviewText
                        title="Confidential Comments to Chair"
                        content={assignment.confidentialCommentsToChair}
                      />
                      <p className="mt-3 text-xs text-gray-600">
                        Chair-only information. Do not release these
                        comments to Authors.
                      </p>
                    </div>

                    <div className="border-t pt-5">
                      <h3 className="text-lg font-semibold">
                        PDF Highlights and Comments ({reviewerAnnotations.length})
                      </h3>
                      {reviewerAnnotations.length === 0 ? (
                        <p className="mt-3 text-sm text-gray-500">
                          No saved annotations.
                        </p>
                      ) : (
                        <div className="mt-4 space-y-3">
                          {reviewerAnnotations.map((annotation) => (
                            <div
                              key={annotation.id}
                              className="rounded-md border border-yellow-200 bg-yellow-50 p-4"
                            >
                              <p className="text-xs font-medium text-gray-600">
                                Page {annotation.pageNumber}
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
                          ))}
                        </div>
                      )}
                    </div>

                    {assignment.submittedAt && (
                      <p className="border-t pt-4 text-xs text-gray-500">
                        Submitted:{" "}
                        {assignment.submittedAt.toLocaleString("en-CA", {
                          timeZone: "America/Toronto",
                        })}
                      </p>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </ChairDecisionForm>
      </div>
    </main>
  );
}

export default function ChairReviewsPage({ params }: PageProps) {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-gray-50 p-8 text-sm text-gray-600">
          Loading Chair Review Details...
        </main>
      }
    >
      <ChairReviewsContent params={params} />
    </Suspense>
  );
}
