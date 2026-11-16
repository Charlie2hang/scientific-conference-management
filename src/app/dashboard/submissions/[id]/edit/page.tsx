
import { Suspense } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { submissions } from "@/db/submission-schema";
import { updateDraft } from "@/app/dashboard/actions";

async function EditDraftContent({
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

  if (session.user.role !== "AUTHOR") {
    notFound();
  }

  const { id } = await params;

  const uuidPattern =
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

  if (!uuidPattern.test(id)) {
    notFound();
  }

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

  return (
    <main className="min-h-screen bg-gray-50 px-6 py-12 text-gray-900">
      <div className="mx-auto max-w-3xl rounded-xl border border-gray-200 bg-white p-8 shadow-sm">
        <h1 className="text-3xl font-bold">Edit Draft</h1>

        <p className="mt-2 text-sm text-gray-600">
          Update your paper information.
        </p>

        <form action={updateDraft} className="mt-8 space-y-6">
          <input
            type="hidden"
            name="submissionId"
            value={paper.id}
          />

          <div>
            <label htmlFor="title" className="block text-sm font-medium">
              Paper Title
            </label>
            <input
              id="title"
              name="title"
              defaultValue={paper.title}
              maxLength={200}
              className="mt-2 w-full rounded-md border border-gray-300 px-3 py-2"
            />
          </div>

          <div>
            <label htmlFor="abstract" className="block text-sm font-medium">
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
            <label htmlFor="keywords" className="block text-sm font-medium">
              Keywords
            </label>
            <input
              id="keywords"
              name="keywords"
              defaultValue={paper.keywords.join(", ")}
              className="mt-2 w-full rounded-md border border-gray-300 px-3 py-2"
            />
            <p className="mt-1 text-xs text-gray-500">
              Separate keywords with commas. Maximum 10 keywords.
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
    <Suspense fallback={<p className="p-8">Loading draft...</p>}>
      <EditDraftContent params={params} />
    </Suspense>
  );
}
