
import LogoutButton from "@/app/dashboard/logout-button";
import { Suspense } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { submissions } from "@/db/submission-schema";
import { paperFiles } from "@/db/paper-file-schema";
import { reviewAssignments } from "@/db/review-assignment-schema";

async function ReviewerDashboardContent() {
  // 1. Check login session.
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect("/login");
  }

  // 2. Only REVIEWER users can access this page.
  if (session.user.role !== "REVIEWER") {
    notFound();
  }

  // 3. Find assignments belonging to this reviewer.
  // Never query or return author identity information.
  const assignments = await db
    .select({
      assignmentId: reviewAssignments.id,
      assignmentStatus: reviewAssignments.status,
      assignedAt: reviewAssignments.assignedAt,

      paperTitle: submissions.title,
      paperAbstract: submissions.abstract,
      paperKeywords: submissions.keywords,
      paperStatus: submissions.status,

      pdfVersion: paperFiles.version,
      pageCount: paperFiles.pageCount,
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
      eq(
        reviewAssignments.reviewerId,
        session.user.id
      )
    )
    .orderBy(
      desc(reviewAssignments.assignedAt)
    );

  // 4. Calculate reviewer statistics.
  const assignedCount = assignments.filter(
    (item) => item.assignmentStatus === "ASSIGNED"
  ).length;

  const inProgressCount = assignments.filter(
    (item) => item.assignmentStatus === "IN_PROGRESS"
  ).length;

  const completedCount = assignments.filter(
    (item) => item.assignmentStatus === "COMPLETED"
  ).length;

  return (
    <main className="min-h-screen bg-gray-50 px-6 py-10 text-gray-900">
      <div className="mx-auto max-w-5xl space-y-8">

        {/* Reviewer profile */}
        
        <header className="rounded-xl border border-gray-200 bg-white p-8 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h1 className="text-3xl font-bold">
              Reviewer Dashboard
            </h1>

            <LogoutButton />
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

        {/* Review statistics */}
        <section>
          <h2 className="text-xl font-semibold">
            My Review Overview
          </h2>

          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border bg-white p-6 shadow-sm">
              <p className="text-sm text-gray-600">
                Assigned
              </p>
              <p className="mt-3 text-3xl font-bold">
                {assignedCount}
              </p>
            </div>

            <div className="rounded-xl border bg-white p-6 shadow-sm">
              <p className="text-sm text-gray-600">
                In Progress
              </p>
              <p className="mt-3 text-3xl font-bold">
                {inProgressCount}
              </p>
            </div>

            <div className="rounded-xl border bg-white p-6 shadow-sm">
              <p className="text-sm text-gray-600">
                Completed
              </p>
              <p className="mt-3 text-3xl font-bold">
                {completedCount}
              </p>
            </div>
          </div>
        </section>

        {/* Assigned papers */}
        <section className="rounded-xl border border-gray-200 bg-white p-8 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl font-semibold">
              My Assigned Papers
            </h2>

            <span className="text-sm text-gray-500">
              {assignments.length} assignments
            </span>
          </div>

          <p className="mt-2 text-sm text-gray-600">
            Only papers assigned to your reviewer account
            are listed here.
          </p>

          {assignments.length === 0 ? (
            <div className="mt-6 rounded-lg border border-dashed p-8 text-center text-gray-500">
              You have no review assignments yet.
            </div>
          ) : (
            <div className="mt-6 space-y-5">
              {assignments.map((item) => (
                <article
                  key={item.assignmentId}
                  className="rounded-lg border border-gray-200 p-6"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <h3 className="text-lg font-semibold">
                      {item.paperTitle || "Untitled Paper"}
                    </h3>

                    <span className="rounded-md bg-blue-50 px-3 py-1 text-sm font-medium text-blue-800">
                      {item.assignmentStatus}
                    </span>
                  </div>

                  <div className="mt-4 space-y-3 text-sm text-gray-700">
                    <p>
                      <strong>Review Assignment ID:</strong>{" "}
                      <span className="break-all">
                        {item.assignmentId}
                      </span>
                    </p>

                    <p>
                      <strong>Paper Status:</strong>{" "}
                      {item.paperStatus}
                    </p>

                    <p>
                      <strong>PDF Version:</strong>{" "}
                      {item.pdfVersion}
                    </p>

                    <p>
                      <strong>PDF Pages:</strong>{" "}
                      {item.pageCount}
                    </p>

                    <p>
                      <strong>Assigned Date:</strong>{" "}
                      {item.assignedAt
                        .toISOString()
                        .slice(0, 10)}
                    </p>

                    <p>
                      <strong>Keywords:</strong>{" "}
                      {item.paperKeywords.length > 0
                        ? item.paperKeywords.join(", ")
                        : "None"}
                    </p>

                    <div>
                      <p className="font-semibold">
                        Paper Abstract:
                      </p>

                      <p className="mt-2 whitespace-pre-wrap rounded-md bg-gray-50 p-4">
                        {item.paperAbstract}
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 border-t border-gray-200 pt-4">
                    <p className="text-sm text-gray-500">
                      Authorized PDF viewing, scoring,
                      recommendations, and reviewer comments
                      will be implemented next.
                    </p>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

export default function ReviewerDashboardPage() {
  return (
    <Suspense
      fallback={
        <main className="p-8">
          Loading Reviewer Dashboard...
        </main>
      }
    >
      <ReviewerDashboardContent />
    </Suspense>
  );
}
