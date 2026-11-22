
import { Suspense } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { submissions } from "@/db/submission-schema";
import { chairDecisions } from "@/db/chair-decision-schema";

const UUID_PATTERN =
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

type PageProps = {
  params: Promise<{ id: string }>;
};

async function AuthorDecisionContent({
  params,
}: PageProps) {
  // 1. Authenticate the current user.
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect("/login");
  }

  // Only Authors may use this page.
  if (session.user.role !== "AUTHOR") {
    notFound();
  }

  // 2. Validate the Submission ID.
  const { id } = await params;

  if (!UUID_PATTERN.test(id)) {
    notFound();
  }

  // 3. Load only submissions belonging
  // to the currently logged-in Author.
  //
  // SECURITY:
  // Select only information that Authors
  // are allowed to see.
  //
  // Do NOT select confidentialNotes,
  // reviewer identity or private Reviews.
  const [paper] = await db
    .select({
      submissionId: submissions.id,
      title: submissions.title,
      paperStatus: submissions.status,

      finalDecision: chairDecisions.decision,

      feedbackToAuthor:
        chairDecisions.feedbackToAuthor,

      decidedAt: chairDecisions.decidedAt,
    })
    .from(submissions)
    .leftJoin(
      chairDecisions,
      eq(
        chairDecisions.submissionId,
        submissions.id
      )
    )
    .where(
      and(
        eq(submissions.id, id),

        eq(
          submissions.authorId,
          session.user.id
        )
      )
    )
    .limit(1);

  if (!paper) {
    notFound();
  }

  // 4. Verify that the recorded final
  // decision matches the paper status.
  const isAccepted =
    paper.paperStatus === "ACCEPTED" &&
    paper.finalDecision === "ACCEPT";

  const isRejected =
    paper.paperStatus === "REJECTED" &&
    paper.finalDecision === "REJECT";

  const hasFinalDecision =
    isAccepted || isRejected;

  const hasFinalStatus =
    paper.paperStatus === "ACCEPTED" ||
    paper.paperStatus === "REJECTED";

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-8 text-gray-900">
      <div className="mx-auto max-w-3xl">
        <Link
          href="/dashboard"
          className="text-sm text-blue-700 hover:underline"
        >
          Back to Author Dashboard
        </Link>

        <h1 className="mt-6 text-2xl font-bold">
          Submission Decision
        </h1>

        <p className="mt-2 text-sm text-gray-600">
          Scientific Conference Management System
        </p>

        <section className="mt-6 rounded-lg border bg-white p-6">
          <h2 className="text-xl font-semibold">
            {paper.title}
          </h2>

          <p className="mt-3 text-sm text-gray-600">
            <strong>Submission Status:</strong>{" "}
            {paper.paperStatus}
          </p>

          {hasFinalDecision ? (
            <div className="mt-6 space-y-6">
              {/* Official decision */}
              <div
                className={
                  isAccepted
                    ? "rounded-lg border border-green-200 bg-green-50 p-5"
                    : "rounded-lg border border-red-200 bg-red-50 p-5"
                }
              >
                <p className="text-sm font-medium">
                  Final Chair Decision
                </p>

                <p className="mt-2 text-2xl font-bold">
                  {isAccepted
                    ? "ACCEPTED"
                    : "REJECTED"}
                </p>

                {paper.decidedAt && (
                  <p className="mt-3 text-xs text-gray-600">
                    Decision Date:{" "}
                    {paper.decidedAt.toLocaleString(
                      "en-CA",
                      {
                        timeZone: "America/Toronto",
                      }
                    )}
                  </p>
                )}
              </div>

              {/* Chair-approved Author feedback */}
              <div>
                <h3 className="text-lg font-semibold">
                  Official Feedback to Author
                </h3>

                <p className="mt-2 text-sm text-gray-600">
                  This is the official feedback
                  released with the Chair Decision.
                </p>

                <div className="mt-3 whitespace-pre-wrap rounded-lg border bg-gray-50 p-5 text-sm leading-7">
                  {paper.feedbackToAuthor}
                </div>
              </div>

              <div className="rounded-lg border bg-white p-4 text-sm text-gray-600">
                The final decision was made by
                the conference Chair after the
                review process.

                Reviewer identities and
                confidential review discussions
                are not disclosed.
              </div>
            </div>
          ) : hasFinalStatus ? (
            <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
              The final decision details are
              temporarily unavailable.

              Please contact the conference Chair.
            </div>
          ) : (
            <div className="mt-6 rounded-lg border border-blue-200 bg-blue-50 p-5">
              <h3 className="font-semibold">
                Decision Pending
              </h3>

              <p className="mt-2 text-sm text-blue-900">
                No final Chair Decision has been
                published for this submission yet.

                You can continue tracking its
                progress from your Author Dashboard.
              </p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

export default function AuthorDecisionPage({
  params,
}: PageProps) {
  return (
    <Suspense
      fallback={
        <main className="p-8">
          Loading Submission Decision...
        </main>
      }
    >
      <AuthorDecisionContent params={params} />
    </Suspense>
  );
}
