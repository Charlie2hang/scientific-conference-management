
import { Suspense } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { submissions } from "@/db/submission-schema";

import { updateDraft } from "@/app/dashboard/actions";
import SubmitPaper from "@/app/dashboard/submit-paper";

import PdfUpload from "./pdf-upload";

async function EditDraftContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  // 1. Authenticate the current user.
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

  // 3. Retrieve only the current Author's own draft.
  const [paper] = await db
    .select()
    .from(submissions)
    .where(
      and(
        eq(submissions.id, id),
        eq(submissions.authorId, session.user.id),
        eq(submissions.status, "DRAFT")
      )
    )
    .limit(1);

  if (!paper) {
    notFound();
  }

  // 4. Check whether saved draft information is complete.
  // The submission API performs the authoritative checks.
  const metadataComplete =
    paper.title.trim().length > 0 &&
    paper.abstract.trim().length > 0 &&
    paper.keywords.length >= 1 &&
    paper.keywords.length <= 10 &&
    paper.keywords.every(
      (keyword) =>
        keyword.trim().length > 0 &&
        keyword.trim().length <= 50
    );

  const canSubmit =
    metadataComplete &&
    paper.currentVersion > 0;

  return (
    <main className="min-h-screen bg-gray-50 px-6 py-12 text-gray-900">
      <div className="mx-auto max-w-3xl rounded-xl border border-gray-200 bg-white p-8 shadow-sm">

        {/* Page heading */}
        <h1 className="text-3xl font-bold">
          Edit Draft
        </h1>

        <p className="mt-2 text-sm text-gray-600">
          Update your paper information, manage your PDF,
          and submit the completed paper.
        </p>

        {/* Paper information */}
        <form
          action={updateDraft}
          className="mt-8 space-y-6"
        >
          <input
            type="hidden"
            name="submissionId"
            value={paper.id}
          />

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
              defaultValue={paper.title}
              maxLength={200}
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
              rows={7}
              maxLength={5000}
              defaultValue={paper.abstract}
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
              defaultValue={paper.keywords.join(", ")}
              className="mt-2 w-full rounded-md border border-gray-300 px-3 py-2"
            />

            <p className="mt-1 text-xs text-gray-500">
              Separate keywords using commas.
              Maximum 10 keywords.
            </p>
          </div>

          <div className="flex items-center gap-4">
            <button
              type="submit"
              className="rounded-md bg-blue-700 px-6 py-2 font-medium text-white hover:bg-blue-800"
            >
              Save Changes
            </button>

            <Link
              href="/dashboard"
              className="text-sm text-gray-600 hover:underline"
            >
              Cancel
            </Link>
          </div>
        </form>

        {/* PDF management */}
        {paper.currentVersion === 0 ? (
          <PdfUpload submissionId={paper.id} />
        ) : (
          <section className="mt-8 rounded-lg border border-green-200 p-6">
            <h2 className="text-xl font-semibold">
              Paper PDF
            </h2>

            <p className="mt-2 text-sm text-green-700">
              Version {paper.currentVersion} PDF uploaded successfully.
            </p>

            <p className="mt-2 text-sm text-gray-600">
              Your PDF is stored in private cloud storage.
            </p>

            <div className="mt-5 flex flex-wrap gap-3">
              <a
                href={`/api/submissions/${paper.id}/pdf/view`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block rounded-md bg-blue-700 px-5 py-2 font-medium text-white hover:bg-blue-800"
              >
                Preview PDF
              </a>

              <Link
                href={`/dashboard/submissions/${paper.id}/reader`}
                className="inline-block rounded-md border border-gray-300 px-5 py-2 font-medium text-gray-800 hover:bg-gray-50"
              >
                Open PDF Reader
              </Link>
            </div>
          </section>
        )}

        {/* Formal submission */}
        <SubmitPaper
          submissionId={paper.id}
          canSubmit={canSubmit}
        />

      </div>
    </main>
  );
}

export default function EditDraftPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <p className="p-8">
          Loading draft...
        </p>
      }
    >
      <EditDraftContent params={params} />
    </Suspense>
  );
}
