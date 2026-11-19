
import { Suspense } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { reviewAssignments } from "@/db/review-assignment-schema";
import { paperFiles } from "@/db/paper-file-schema";
import { submissions } from "@/db/submission-schema";

import ReaderClient from "./reader-client";
import ReviewForm from "./review-form";

const UUID_PATTERN =
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

// Allow assigned reviewers to read their papers
// after the review process has finished.
const READABLE_PAPER_STATUSES = [
  "UNDER_REVIEW",
  "REVIEWS_COMPLETED",
  "ACCEPTED",
  "REJECTED",
] as const;

async function ReviewPaperContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect("/login");
  }

  if (session.user.role !== "REVIEWER") {
    notFound();
  }

  const { id } = await params;

  if (!UUID_PATTERN.test(id)) {
    notFound();
  }

  // Only fetch the assignment belonging
  // to the currently logged-in reviewer.
  const [assignment] = await db
    .select({
      id: reviewAssignments.id,
      assignmentStatus: reviewAssignments.status,
      paperTitle: submissions.title,
      paperStatus: submissions.status,
      pdfVersion: paperFiles.version,
      pageCount: paperFiles.pageCount,
    })
    .from(reviewAssignments)
    .innerJoin(
      paperFiles,
      eq(reviewAssignments.paperFileId, paperFiles.id)
    )
    .innerJoin(
      submissions,
      eq(paperFiles.submissionId, submissions.id)
    )
    .where(
      and(
        eq(reviewAssignments.id, id),
        eq(
          reviewAssignments.reviewerId,
          session.user.id
        ),
        inArray(
          submissions.status,
          READABLE_PAPER_STATUSES
        )
      )
    )
    .limit(1);

  if (!assignment) {
    notFound();
  }

  const readOnly =
    assignment.assignmentStatus === "COMPLETED" ||
    assignment.paperStatus !== "UNDER_REVIEW";

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-8 text-gray-900">
      <div className="mx-auto max-w-5xl">
        <Link
          href="/reviewer"
          className="text-sm text-blue-700 hover:underline"
        >
          Back to Reviewer Dashboard
        </Link>

        <h1 className="mt-5 text-2xl font-bold">
          Review Paper
        </h1>

        <p className="mt-2 text-gray-700">
          {assignment.paperTitle}
        </p>

        <div className="mt-3 flex flex-wrap gap-4 text-sm text-gray-600">
          <span>
            PDF Version: {assignment.pdfVersion}
          </span>

          <span>
            Pages: {assignment.pageCount}
          </span>

          <span>
            Review Status: {assignment.assignmentStatus}
          </span>

          <span>
            Paper Status: {assignment.paperStatus}
          </span>
        </div>

        {readOnly ? (
          <div className="mt-5 rounded-lg border border-gray-300 bg-gray-100 p-4 text-sm text-gray-800">
            Read-only access: You can still view
            your assigned paper, saved annotations,
            and submitted review. Editing is disabled.
          </div>
        ) : (
          <div className="mt-5 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
            Reviewer access: This paper was assigned
            to your account. Keep its content and
            review information confidential.
          </div>
        )}

        <a
          href="#review-form"
          className="mt-5 inline-block text-sm font-medium text-blue-700 hover:underline"
        >
          Jump to Review Form
        </a>

        {/* PDF viewer and existing annotations */}
        <div className="mt-6">
          <ReaderClient assignmentId={assignment.id} />
        </div>

        {/* Review form reads edit permissions from API */}
        <div className="mt-8">
          <ReviewForm assignmentId={assignment.id} />
        </div>
      </div>
    </main>
  );
}

export default function ReviewPaperPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <p className="p-8">
          Loading review paper...
        </p>
      }
    >
      <ReviewPaperContent params={params} />
    </Suspense>
  );
}
