
import { Suspense } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { submissions } from "@/db/submission-schema";

import ReaderClient from "./reader-client";

async function ReaderContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  // 1. Check the current user session.
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect("/login");
  }

  if (session.user.role !== "AUTHOR") {
    notFound();
  }

  // 2. Validate submission ID.
  const { id } = await params;

  const uuidPattern =
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

  if (!uuidPattern.test(id)) {
    notFound();
  }

  // 3. Load only the current Author's submission.
  const [paper] = await db
    .select({
      id: submissions.id,
      title: submissions.title,
      status: submissions.status,
      currentVersion: submissions.currentVersion,
    })
    .from(submissions)
    .where(
      and(
        eq(submissions.id, id),
        eq(submissions.authorId, session.user.id)
      )
    )
    .limit(1);

  if (!paper || paper.currentVersion === 0) {
    notFound();
  }

  // 4. Only DRAFT submissions allow author annotations.
  const readOnly = paper.status !== "DRAFT";

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-8 text-gray-900">
      <div className="mx-auto max-w-5xl">
        <Link
          href="/dashboard"
          className="text-sm text-blue-700 hover:underline"
        >
          Back to Dashboard
        </Link>

        <h1 className="mt-5 text-2xl font-bold">
          PDF Reader
        </h1>

        <p className="mt-2 text-gray-600">
          {paper.title || "Untitled Draft"}
        </p>

        {/* Submission status */}
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-gray-600">
          <span>
            Version {paper.currentVersion}
          </span>

          <span>
            Status: {paper.status}
          </span>

          {readOnly && (
            <span className="rounded-md border border-gray-300 bg-gray-100 px-3 py-1 font-medium text-gray-700">
              Read Only
            </span>
          )}
        </div>

        {/* Read-only explanation */}
        {readOnly && (
          <div className="mt-5 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
            This paper has been formally submitted.

            You can view the PDF and existing author-draft
            annotations, but you cannot add or remove
            annotations after submission.
          </div>
        )}

        {/* PDF Reader */}
        <div className="mt-6">
          <ReaderClient
            submissionId={paper.id}
            readOnly={readOnly}
          />
        </div>
      </div>
    </main>
  );
}

export default function ReaderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <p className="p-8">
          Loading PDF reader...
        </p>
      }
    >
      <ReaderContent params={params} />
    </Suspense>
  );
}
