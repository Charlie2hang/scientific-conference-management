import LogoutButton from "@/app/dashboard/logout-button";
import { Suspense } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { and, desc, eq, inArray, ne } from "drizzle-orm";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { user } from "@/db/auth-schema";
import { submissions } from "@/db/submission-schema";
import { paperFiles } from "@/db/paper-file-schema";
import { reviewAssignments } from "@/db/review-assignment-schema";
import { Button } from "@/components/ui/button";

import AssignReviewers from "./assign-reviewers";

async function ChairDashboardContent() {
  // 1. Authenticate the current user.
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect("/login");
  }

  // 2. Only Chair users may enter.
  if (session.user.role !== "CHAIR") {
    notFound();
  }

  // 3. Load conference submissions except drafts.
  const papers = await db
    .select({
      id: submissions.id,
      title: submissions.title,
      authorName: user.name,
      authorEmail: user.email,
      abstract: submissions.abstract,
      keywords: submissions.keywords,
      status: submissions.status,
      currentVersion: submissions.currentVersion,
    })
    .from(submissions)
    .innerJoin(user, eq(submissions.authorId, user.id))
    .where(ne(submissions.status, "DRAFT"))
    .orderBy(desc(submissions.createdAt));

  // 4. Load only users with the REVIEWER role.
  // These names and emails are sent only to
  // the authenticated Chair Dashboard.
  const reviewers = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
    })
    .from(user)
    .where(eq(user.role, "REVIEWER"))
    .orderBy(user.name, user.email);

  // 5. Load review progress for the CURRENT PDF version of each paper.
  // One batch query avoids a database request for every paper card.
  const currentVersionAssignments =
    papers.length === 0
      ? []
      : await db
          .select({
            submissionId: submissions.id,
            status: reviewAssignments.status,
          })
          .from(reviewAssignments)
          .innerJoin(
            paperFiles,
            eq(reviewAssignments.paperFileId, paperFiles.id)
          )
          .innerJoin(
            submissions,
            and(
              eq(paperFiles.submissionId, submissions.id),
              eq(paperFiles.version, submissions.currentVersion)
            )
          )
          .where(
            inArray(
              submissions.id,
              papers.map((paper) => paper.id)
            )
          );

  const reviewProgress = new Map<
    string,
    { total: number; completed: number }
  >();

  for (const assignment of currentVersionAssignments) {
    const progress = reviewProgress.get(assignment.submissionId) ?? {
      total: 0,
      completed: 0,
    };

    progress.total += 1;
    if (assignment.status === "COMPLETED") {
      progress.completed += 1;
    }
    reviewProgress.set(assignment.submissionId, progress);
  }

  // 6. Calculate overview statistics.
  const awaitingCount = papers.filter(
    (paper) => paper.status === "SUBMITTED"
  ).length;

  const underReviewCount = papers.filter(
    (paper) => paper.status === "UNDER_REVIEW"
  ).length;

  const completedCount = papers.filter(
    (paper) =>
      paper.status === "REVIEWS_COMPLETED" ||
      paper.status === "ACCEPTED" ||
      paper.status === "REJECTED"
  ).length;

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-10 text-gray-900 sm:px-6">
      <div className="mx-auto max-w-5xl space-y-8">

        {/* Chair profile */}
        <header className="rounded-xl border border-gray-200 bg-white p-8 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h1 className="text-3xl font-bold">
              Chair Dashboard
            </h1>

            <div className="flex flex-wrap items-center gap-2">
              <Button asChild variant="outline">
                <Link href="/chair/reviewers">Manage Reviewers</Link>
              </Button>
              <LogoutButton />
            </div>
          </div>


          <p className="mt-2 text-gray-600">
            Scientific Conference Management System
          </p>

          <div className="mt-5 rounded-lg bg-gray-50 p-4 text-sm">
            <p>
              <strong>Welcome:</strong>{" "}
              {session.user.name}
            </p>

            <p className="mt-2">
              <strong>Email:</strong>{" "}
              {session.user.email}
            </p>

            <p className="mt-2">
              <strong>Role:</strong>{" "}
              {session.user.role}
            </p>
          </div>
        </header>

        {/* Conference statistics */}
        <section>
          <h2 className="text-xl font-semibold">
            Conference Overview
          </h2>

          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border bg-white p-6 shadow-sm">
              <p className="text-sm text-gray-600">
                Awaiting Assignment
              </p>

              <p className="mt-3 text-3xl font-bold">
                {awaitingCount}
              </p>
            </div>

            <div className="rounded-xl border bg-white p-6 shadow-sm">
              <p className="text-sm text-gray-600">
                Under Review
              </p>

              <p className="mt-3 text-3xl font-bold">
                {underReviewCount}
              </p>
            </div>

            <div className="rounded-xl border bg-white p-6 shadow-sm">
              <p className="text-sm text-gray-600">
                Review Stage Completed
              </p>

              <p className="mt-3 text-3xl font-bold">
                {completedCount}
              </p>
            </div>
          </div>
        </section>

        {/* Available reviewers */}
        <section className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
          <h2 className="text-xl font-semibold">
            Available Reviewers
          </h2>

          <p className="mt-2 text-sm text-gray-600">
            Registered users with the REVIEWER role:
            {" "}{reviewers.length}
          </p>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {reviewers.map((reviewer) => (
              <div
                key={reviewer.id}
                className="rounded-lg border border-gray-200 p-4"
              >
                <p className="font-medium">
                  {reviewer.name}
                </p>

                <p className="mt-1 text-sm text-gray-600">
                  {reviewer.email}
                </p>
              </div>
            ))}
          </div>

          {reviewers.length === 0 && (
            <p className="mt-4 text-sm text-amber-700">
              No Reviewer accounts are available.
            </p>
          )}
        </section>

        {/* Conference papers */}
        <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl font-semibold">
              Conference Submissions
            </h2>

            <span className="text-sm text-gray-500">
              {papers.length} papers
            </span>
          </div>

          <p className="mt-2 text-sm text-gray-600">
            Only formally submitted papers are shown.
            Chair can assign at least two reviewers to each
            paper awaiting assignment. Open Review Details to
            inspect the reviews and make final decisions.
          </p>

          {papers.length === 0 ? (
            <div className="mt-6 rounded-lg border border-dashed p-8 text-center text-gray-500">
              No formally submitted papers yet.
            </div>
          ) : (
            <div className="mt-6 space-y-6">
              {papers.map((paper) => {
                const progress = reviewProgress.get(paper.id);
                const canViewReviews =
                  paper.status === "UNDER_REVIEW" ||
                  paper.status === "REVIEWS_COMPLETED" ||
                  paper.status === "ACCEPTED" ||
                  paper.status === "REJECTED";

                return (
                <article
                  key={paper.id}
                  className="rounded-lg border border-gray-200 p-3 sm:p-6"
                >
                  {/* Paper heading */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <h3 className="text-lg font-semibold">
                      {paper.title || "Untitled Paper"}
                    </h3>

                    <span className="rounded-md bg-gray-100 px-3 py-1 text-sm font-medium text-gray-700">
                      {paper.status}
                    </span>
                  </div>

                  {/* Paper information */}
                  <div className="mt-4 space-y-3 text-sm text-gray-700">
                    <p className="wrap-anywhere">
                      <strong>Submitted by:</strong>{" "}
                      {paper.authorName} ({paper.authorEmail})
                    </p>

                    <p>
                      <strong>Submission ID:</strong>{" "}
                      <span className="break-all">
                        {paper.id}
                      </span>
                    </p>

                    <p>
                      <strong>PDF Version:</strong>{" "}
                      {paper.currentVersion}
                    </p>

                    <p>
                      <strong>Keywords:</strong>{" "}
                      {paper.keywords.length > 0
                        ? paper.keywords.join(", ")
                        : "None"}
                    </p>

                    <div>
                      <p className="font-semibold">
                        Submitted Paper Abstract:
                      </p>

                      <p className="mt-2 whitespace-pre-wrap rounded-md bg-gray-50 p-4">
                        {paper.abstract}
                      </p>
                    </div>
                  </div>

                  {/* Progress is based on the current PDF's actual assignments. */}
                  {progress && (
                    <div className="mt-5 rounded-md border border-blue-100 bg-blue-50 p-4">
                      <div className="flex flex-wrap justify-between gap-2 text-sm">
                        <span className="font-semibold text-gray-800">
                          Review Progress
                        </span>
                        <span className="text-gray-700">
                          {progress.completed} / {progress.total} completed
                        </span>
                      </div>

                      <div
                        className="mt-3 h-2 overflow-hidden rounded-full bg-blue-100"
                        role="progressbar"
                        aria-label="Completed reviewer assignments"
                        aria-valuemin={0}
                        aria-valuemax={progress.total}
                        aria-valuenow={progress.completed}
                      >
                        <div
                          className="h-full rounded-full bg-blue-600"
                          style={{
                            width: `${(progress.completed / progress.total) * 100}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Reviewer assignment controls */}
                  <div className="mt-6 border-t border-gray-200 pt-6">
                    {paper.status === "SUBMITTED" ? (
                      <AssignReviewers
                        submissionId={paper.id}
                        reviewers={reviewers}
                      />
                    ) : paper.status === "UNDER_REVIEW" ? (
                      <div className="rounded-md border border-green-200 bg-green-50 p-4 text-sm text-green-800">
                        This paper is under review.
                        Reviewer assignments have
                        already been created.
                      </div>
                    ) : (
                      <p className="text-sm text-gray-500">
                        This paper is not currently
                        awaiting reviewer assignment.
                      </p>
                    )}
                  </div>

                  {/* Review Details is available after assignment,
                      including for papers already ACCEPTED or REJECTED. */}
                  {canViewReviews && (
                    <Button
                      asChild
                      variant="outline"
                      className="mt-4 h-[38px] rounded-md border-blue-300 px-4 text-sm font-medium text-blue-700 shadow-none hover:bg-blue-50 hover:text-blue-800"
                    >
                      <Link href={`/chair/submissions/${paper.id}/reviews`}>
                        View Reviews
                      </Link>
                    </Button>
                  )}
                </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

export default function ChairDashboardPage() {
  return (
    <Suspense
      fallback={
        <main className="p-8">
          Loading Chair Dashboard...
        </main>
      }
    >
      <ChairDashboardContent />
    </Suspense>
  );
}
