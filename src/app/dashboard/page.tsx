import Link from "next/link";
import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { submissions } from "@/db/submission-schema";

import LogoutButton from "./logout-button";
import { createDraft } from "./actions";

async function DashboardContent() {
  // Check the login session
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect("/login");
  }

  if (session.user.role !== "AUTHOR") {
    return (
      <main className="min-h-screen bg-gray-50 p-8 text-gray-900">
        <h1 className="text-2xl font-bold">Access Denied</h1>
        <p className="mt-3">
          This dashboard is only available to Authors.
        </p>
      </main>
    );
  }

  // Get submissions belonging to the logged-in Author
  const mySubmissions = await db
    .select({
      id: submissions.id,
      title: submissions.title,
      keywords: submissions.keywords,
      status: submissions.status,
      createdAt: submissions.createdAt,
    })
    .from(submissions)
    .where(eq(submissions.authorId, session.user.id))
    .orderBy(desc(submissions.createdAt));

  return (
    <main className="min-h-screen bg-gray-50 px-6 py-12 text-gray-900">
      <div className="mx-auto max-w-4xl space-y-8">
        {/* Dashboard heading */}
        <div className="rounded-xl border border-gray-200 bg-white p-8 shadow-sm">
          <h1 className="text-3xl font-bold">
            Author Dashboard
          </h1>

          <p className="mt-3 text-gray-600">
            Welcome, {session.user.name}!
          </p>

          <p className="mt-2 text-sm text-gray-500">
            {session.user.email} — {session.user.role}
          </p>

          <div className="mt-6">
            <LogoutButton />
          </div>
        </div>

        {/* Create Draft form */}
        <section className="rounded-xl border border-gray-200 bg-white p-8 shadow-sm">
          <h2 className="text-2xl font-semibold">
            Create a New Draft
          </h2>

          <p className="mt-2 text-sm text-gray-600">
            Save your paper information before formal submission.
          </p>

          <form action={createDraft} className="mt-6 space-y-5">
            <div>
              <label
                htmlFor="title"
                className="block text-sm font-medium"
              >
                Paper Title
              </label>

              <input
                id="title"
                name="title"
                type="text"
                maxLength={200}
                placeholder="Enter your paper title"
                className="mt-2 w-full rounded-md border border-gray-300 px-3 py-2"
              />
            </div>

            <div>
              <label
                htmlFor="abstract"
                className="block text-sm font-medium"
              >
                Abstract
              </label>

              <textarea
                id="abstract"
                name="abstract"
                rows={6}
                maxLength={5000}
                placeholder="Enter your paper abstract"
                className="mt-2 w-full rounded-md border border-gray-300 px-3 py-2"
              />
            </div>

            <div>
              <label
                htmlFor="keywords"
                className="block text-sm font-medium"
              >
                Keywords
              </label>

              <input
                id="keywords"
                name="keywords"
                type="text"
                placeholder="AI, Machine Learning, Data Mining"
                className="mt-2 w-full rounded-md border border-gray-300 px-3 py-2"
              />

              <p className="mt-1 text-xs text-gray-500">
                Separate keywords using commas (maximum 10).
              </p>
            </div>

            <button
              type="submit"
              className="rounded-md bg-blue-700 px-6 py-2 font-medium text-white hover:bg-blue-800"
            >
              Save Draft
            </button>
          </form>
        </section>

        {/* My Submissions */}
        <section className="rounded-xl border border-gray-200 bg-white p-8 shadow-sm">
          <h2 className="text-2xl font-semibold">
            My Submissions
          </h2>

          {mySubmissions.length === 0 ? (
            <p className="mt-4 text-gray-600">
              You have no submissions yet.
            </p>
          ) : (
            <div className="mt-6 space-y-4">
              {mySubmissions.map((paper) => (
                <article
                  key={paper.id}
                  className="rounded-lg border border-gray-200 p-5"
                >
                  <h3 className="text-lg font-semibold">
                    {paper.title || "Untitled Draft"}
                  </h3>

                  <p className="mt-2 text-sm text-gray-600">
                    Status: {paper.status}
                  </p>

                  <p className="mt-1 text-sm text-gray-600">
                    Keywords:{" "}
                    {paper.keywords.length > 0
                      ? paper.keywords.join(", ")
                      : "None"}
                  </p>

                  <p className="mt-1 text-xs text-gray-500">
                    Submission ID: {paper.id}
                  </p>

                  {paper.status === "DRAFT" && (
                    <Link
                      href={`/dashboard/submissions/${paper.id}/edit`}
                      className="mt-4 inline-block rounded-md border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50"
                    >
                      Edit Draft
                    </Link>
                  )}
                  
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<p className="p-8">Loading dashboard...</p>}>
      <DashboardContent />
    </Suspense>
  );
}
