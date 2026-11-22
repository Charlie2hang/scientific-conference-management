
import { Suspense } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { submissions } from "@/db/submission-schema";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

import { createDraft } from "./actions";
import LogoutButton from "./logout-button";
import DeleteDraftButton from "./delete-draft-button";

// --------------------------------------------------
// Shared dashboard button styling.
// Match the existing Delete Draft button height.
// --------------------------------------------------

const actionButtonClass =
  "h-[38px] min-h-0 rounded-md px-4 py-2 text-sm font-medium leading-5 shadow-none";

// --------------------------------------------------
// Author Dashboard
// --------------------------------------------------

async function AuthorDashboardContent() {
  // Authenticate the current Author.
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect("/login");
  }

  if (session.user.role !== "AUTHOR") {
    notFound();
  }

  // Load only this Author's submissions.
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

  const totalSubmissions = mySubmissions.length;

  const draftCount = mySubmissions.filter(
    (item) => item.status === "DRAFT"
  ).length;

  const acceptedCount = mySubmissions.filter(
    (item) => item.status === "ACCEPTED"
  ).length;

  const rejectedCount = mySubmissions.filter(
    (item) => item.status === "REJECTED"
  ).length;

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-8 text-gray-900">
      <div className="mx-auto max-w-4xl space-y-8">

        {/* Author profile */}
        <Card className="gap-0 border-gray-200 bg-white py-0 shadow-sm">
          <CardContent className="p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold">
                  Author Dashboard
                </h1>

                <p className="mt-2 text-sm text-gray-600">
                  Scientific Conference Management System
                </p>

                <p className="mt-5">
                  Welcome,{" "}
                  <span className="font-semibold">
                    {session.user.name}
                  </span>
                  !
                </p>

                <p className="mt-2 text-sm text-gray-600">
                  Email: {session.user.email}
                </p>

                <p className="mt-1 text-sm text-gray-600">
                  Role: AUTHOR
                </p>
              </div>

              <LogoutButton />
            </div>
          </CardContent>
        </Card>

        {/* Submission Overview */}
        <section>
          <h2 className="mb-4 text-lg font-semibold">
            Submission Overview
          </h2>

          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {[
              { label: "Total", count: totalSubmissions },
              { label: "Draft", count: draftCount },
              { label: "Accepted", count: acceptedCount },
              { label: "Rejected", count: rejectedCount },
            ].map((stat) => (
              <Card
                key={stat.label}
                className="gap-0 border-gray-200 bg-white py-0 shadow-none"
              >
                <CardContent className="p-4">
                  <p className="text-xs text-gray-500">
                    {stat.label}
                  </p>

                  <p className="mt-2 text-2xl font-bold">
                    {stat.count}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* Create Draft */}
        <Card className="gap-0 border-gray-200 bg-white py-0 shadow-sm">
          <CardContent className="p-6">
            <h2 className="text-xl font-bold">
              Create a New Draft
            </h2>

            <p className="mt-2 text-sm text-gray-600">
              Start a new paper submission.
              You can complete the details and
              upload a PDF later.
            </p>

            <form
              action={createDraft}
              className="mt-6 space-y-5"
            >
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

              <Button
                type="submit"
                className="bg-blue-700 px-5 text-white hover:bg-blue-800"
              >
                Save Draft
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* My Submissions */}
        <Card className="gap-0 border-gray-200 bg-white py-0 shadow-sm">
          <CardContent className="p-6">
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
              <div className="mt-6 rounded-lg border border-gray-200 bg-gray-50 p-6">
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

                  const statusStyle =
                    submission.status === "ACCEPTED"
                      ? "border-transparent bg-green-100 text-green-800"
                      : submission.status === "REJECTED"
                        ? "border-transparent bg-red-100 text-red-800"
                        : isDraft
                          ? "border-transparent bg-gray-100 text-gray-700"
                          : "border-transparent bg-blue-50 text-blue-700";

                  return (
                    <Card
                      key={submission.id}
                      className="gap-0 border-gray-200 bg-white py-0 shadow-none"
                    >
                      <CardContent className="p-5">
                        {/* Title and status */}
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <h3 className="text-lg font-semibold">
                            {submission.title.trim() ||
                              "Untitled Draft"}
                          </h3>

                          <Badge
                            variant="outline"
                            className={`${statusStyle} px-3 py-1 text-xs font-semibold`}
                          >
                            {submission.status}
                          </Badge>
                        </div>

                        {/* Paper details */}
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
                        <div className="mt-5 flex flex-wrap items-center gap-3">

                          {/* Draft-only actions */}
                          {isDraft && (
                            <>
                              <Button
                                asChild
                                variant="outline"
                                className={actionButtonClass}
                              >
                                <Link
                                  href={`/dashboard/submissions/${submission.id}/edit`}
                                >
                                  Edit Draft
                                </Link>
                              </Button>

                              <DeleteDraftButton
                                submissionId={submission.id}
                                title={submission.title}
                              />
                            </>
                          )}

                          {/* PDF Reader */}
                          {hasPdf && (
                            <Button
                              asChild
                              variant="outline"
                              className={actionButtonClass}
                            >
                              <Link
                                href={`/dashboard/submissions/${submission.id}/reader`}
                              >
                                Read PDF
                              </Link>
                            </Button>
                          )}

                          {/* Final Chair Decision */}
                          {hasFinalDecision && (
                            <Button
                              asChild
                              variant="outline"
                              className={`${actionButtonClass} border-blue-600 bg-blue-50 text-blue-700 hover:bg-blue-100 hover:text-blue-800`}
                            >
                              <Link
                                href={`/dashboard/submissions/${submission.id}/decision`}
                              >
                                View Decision
                              </Link>
                            </Button>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Footer */}
        <p className="text-center text-xs text-gray-500">
          Scientific Conference Management System
        </p>
      </div>
    </main>
  );
}

// --------------------------------------------------
// Suspense boundary for Next.js 16.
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
