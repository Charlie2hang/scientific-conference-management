
import { Suspense } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { submissions } from "@/db/submission-schema";

import { createDraft } from "./actions";
import LogoutButton from "./logout-button";
import DeleteDraftButton from "./delete-draft-button";

// --------------------------------------------------
// Author Dashboard
// --------------------------------------------------

async function AuthorDashboardContent() {
  // 1. Verify the current session.
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect("/login");
  }

  // Only AUTHOR accounts can use this page.
  if (session.user.role !== "AUTHOR") {
    notFound();
  }

  // 2. Retrieve only this Author's submissions.
  const mySubmissions = await db
    .select({
      id: submissions.id,
      title: submissions.title,
      status: submissions.status,
      keywords: submissions.keywords,
      currentVersion: submissions.currentVersion,
      createdAt: submissions.createdAt,
      updatedAt: submissions.updatedAt,
    })
    .from(submissions)
    .where(
      eq(submissions.authorId, session.user.id)
    )
    .orderBy(desc(submissions.updatedAt));

  // 3. Dashboard statistics.
  const totalSubmissions = mySubmissions.length;

  const draftCount = mySubmissions.filter(
    (submission) => submission.status === "DRAFT"
  ).length;

  const acceptedCount = mySubmissions.filter(
    (submission) => submission.status === "ACCEPTED"
  ).length;

  const rejectedCount = mySubmissions.filter(
    (submission) => submission.status === "REJECTED"
  ).length;

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-8 text-gray-900">
      <div className="mx-auto max-w-4xl">
        {/* Dashboard header */}
        <header className="rounded-lg border bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold">
                Author Dashboard
              </h1>

              <p className="mt-2 text-sm text-gray-600">
                Scientific Conference Management System
              </p>

              <p className="mt-5 text-base">
                Welcome,{" "}
                <span className="font-semibold">
                  {session.user.name}
                </span>
                !
              </p>

              <p className="mt-1 text-sm text-gray-600">
                Email: {session.user.email}
              </p>

              <p className="mt-1 text-sm text-gray-600">
                Role: AUTHOR
              </p>
            </div>

            <LogoutButton />
          </div>
        </header>

        {/* Submission overview */}
        <section className="mt-8">
          <h2 className="mb-4 text-lg font-semibold">
            Submission Overview
          </h2>

          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <div className="rounded-lg border bg-white p-4">
              <p className="text-xs text-gray-500">
                Total
              </p>
              <p className="mt-2 text-2xl font-bold">
                {totalSubmissions}
              </p>
            </div>

            <div className="rounded-lg border bg-white p-4">
              <p className="text-xs text-gray-500">
                Draft
              </p>
              <p className="mt-2 text-2xl font-bold">
                {draftCount}
              </p>
            </div>

            <div className="rounded-lg border bg-white p-4">
              <p className="text-xs text-gray-500">
                Accepted
              </p>
              <p className="mt-2 text-2xl font-bold">
                {acceptedCount}
              </p>
            </div>

            <div className="rounded-lg border bg-white p-4">
              <p className="text-xs text-gray-500">
                Rejected
              </p>
              <p className="mt-2 text-2xl font-bold">
                {rejectedCount}
              </p>
            </div>
          </div>
        </section>

        {/* Create a new Draft */}
        <section className="mt-8 rounded-lg border bg-white p-6">
          <h2 className="text-xl font-bold">
            Create a New Draft
          </h2>

          <p className="mt-2 text-sm text-gray-600">
            Start a new paper submission. You can
            complete the details and upload a PDF later.
          </p>

          <form
            action={createDraft}
            className="mt-6 space-y-5"
          >
            {/* Paper Title */}
            <div>
              <label
                htmlFor="title"
                className="block text-sm font-semibold"
              >
                Paper Title
              </label>

              <input
                id="title"
                name="title"
                type="text"
                placeholder="Enter your paper title"
                className="mt-2 w-full rounded-md border border-gray-300 bg-white p-3 text-sm"
              />
            </div>

            {/* Abstract */}
            <div>
              <label
                htmlFor="abstract"
                className="block text-sm font-semibold"
              >
                Abstract
              </label>

              <textarea
                id="abstract"
                name="abstract"
                rows={5}
                placeholder="Enter your paper abstract"
                className="mt-2 w-full rounded-md border border-gray-300 bg-white p-3 text-sm"
              />
            </div>

            {/* Keywords */}
            <div>
              <label
                htmlFor="keywords"
                className="block text-sm font-semibold"
              >
                Keywords
              </label>

              <input
                id="keywords"
                name="keywords"
                type="text"
                placeholder="Machine Learning, Classification, Evaluation"
                className="mt-2 w-full rounded-md border border-gray-300 bg-white p-3 text-sm"
              />

              <p className="mt-2 text-xs text-gray-500">
                Separate keywords with commas.
              </p>
            </div>

            <button
              type="submit"
              className="rounded-md bg-blue-700 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-800"
            >
              Save Draft
            </button>
          </form>
        </section>

        {/* My Submissions */}
        <section className="mt-8 rounded-lg border bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-bold">
              My Submissions
            </h2>

            <span className="text-sm text-gray-500">
              {totalSubmissions} submissions
            </span>
          </div>

          <p className="mt-2 text-sm text-gray-600">
            Only papers belonging to your account
            are displayed here.
          </p>

          {mySubmissions.length === 0 ? (
            <div className="mt-6 rounded-md border bg-gray-50 p-6">
              <p className="text-sm text-gray-600">
                You have no submissions yet.
              </p>

              <p className="mt-2 text-sm text-gray-500">
                Create your first Draft using the
                form above.
              </p>
            </div>
          ) : (
            <div className="mt-6 space-y-4">
              {mySubmissions.map((submission) => {
                const isDraft =
                  submission.status === "DRAFT";

                const hasPdf =
                  submission.currentVersion > 0;

                const hasFinalDecision =
                  submission.status === "ACCEPTED" ||
                  submission.status === "REJECTED";

                return (
                  <article
                    key={submission.id}
                    className="rounded-lg border border-gray-200 p-5"
                  >
                    {/* Title and Status */}
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <h3 className="text-lg font-semibold">
                        {submission.title.trim() ||
                          "Untitled Draft"}
                      </h3>

                      <span
                        className={
                          submission.status === "ACCEPTED"
                            ? "rounded-md bg-green-100 px-3 py-1 text-xs font-semibold text-green-800"
                            : submission.status === "REJECTED"
                              ? "rounded-md bg-red-100 px-3 py-1 text-xs font-semibold text-red-800"
                              : submission.status === "DRAFT"
                                ? "rounded-md bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-700"
                                : "rounded-md bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700"
                        }
                      >
                        {submission.status}
                      </span>
                    </div>

                    {/* Submission information */}
                    <div className="mt-4 space-y-2 text-sm text-gray-600">
                      <p>
                        <span className="font-semibold">
                          Status:
                        </span>{" "}
                        {submission.status}
                      </p>

                      <p>
                        <span className="font-semibold">
                          Keywords:
                        </span>{" "}
                        {submission.keywords.length > 0
                          ? submission.keywords.join(", ")
                          : "None"}
                      </p>

                      <p>
                        <span className="font-semibold">
                          PDF Version:
                        </span>{" "}
                        {hasPdf
                          ? submission.currentVersion
                          : "Not uploaded"}
                      </p>

                      <p className="break-all text-xs">
                        <span className="font-semibold">
                          Submission ID:
                        </span>{" "}
                        {submission.id}
                      </p>
                    </div>

                    {/* Action buttons */}
                    <div className="mt-5 flex flex-wrap items-start gap-3">
                      {/* Draft-only actions */}
                      {isDraft && (
                        <>
                          <Link
                            href={`/dashboard/submissions/${submission.id}/edit`}
                            className="inline-block rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50"
                          >
                            Edit Draft
                          </Link>

                          {/* NEW: Delete Draft */}
                          <DeleteDraftButton
                            submissionId={submission.id}
                            title={submission.title}
                          />
                        </>
                      )}

                      {/* Read PDF */}
                      {hasPdf && (
                        <Link
                          href={`/dashboard/submissions/${submission.id}/reader`}
                          className="inline-block rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50"
                        >
                          Read PDF
                        </Link>
                      )}

                      {/* Final Chair Decision */}
                      {hasFinalDecision && (
                        <Link
                          href={`/dashboard/submissions/${submission.id}/decision`}
                          className="inline-block rounded-md border border-blue-600 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-100"
                        >
                          View Decision
                        </Link>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Footer */}
        <p className="mt-8 text-center text-xs text-gray-500">
          Scientific Conference Management System
        </p>
      </div>
    </main>
  );
}

// --------------------------------------------------
// Next.js 16 Suspense boundary
// --------------------------------------------------

export default function AuthorDashboardPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-gray-50 p-8">
          <p className="text-sm text-gray-600">
            Loading Author Dashboard...
          </p>
        </main>
      }
    >
      <AuthorDashboardContent />
    </Suspense>
  );
}
