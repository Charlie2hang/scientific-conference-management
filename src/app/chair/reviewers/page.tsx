import { Suspense } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { asc, eq, inArray } from "drizzle-orm";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { user } from "@/db/auth-schema";
import { submissions } from "@/db/submission-schema";
import { reviewAssignments } from "@/db/review-assignment-schema";
import { Button } from "@/components/ui/button";
import LogoutButton from "@/app/dashboard/logout-button";
import ReviewerManager from "./reviewer-manager";

async function ManageReviewersContent() {
  const authSession = await auth.api.getSession({
    headers: await headers(),
  });

  if (!authSession) {
    redirect("/login");
  }

  // Check both the session and the current database role.
  // This also protects against an outdated session role.
  const [chairAccount] = await db
    .select({ role: user.role })
    .from(user)
    .where(eq(user.id, authSession.user.id))
    .limit(1);

  if (
    authSession.user.role !== "CHAIR" ||
    chairAccount?.role !== "CHAIR"
  ) {
    notFound();
  }

  // Only ordinary AUTHOR and REVIEWER accounts are manageable.
  // CHAIR accounts are never exposed as role-change targets.
  const accounts = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    })
    .from(user)
    .where(inArray(user.role, ["AUTHOR", "REVIEWER"]))
    .orderBy(asc(user.name), asc(user.email));

  // These small read-only queries are sufficient for the
  // prototype's single-conference account directory.
  const [authoredRows, assignmentRows] = await Promise.all([
    db
      .select({ authorId: submissions.authorId })
      .from(submissions),
    db
      .select({
        reviewerId: reviewAssignments.reviewerId,
        status: reviewAssignments.status,
      })
      .from(reviewAssignments),
  ]);

  const authoredCounts = new Map<string, number>();
  for (const row of authoredRows) {
    authoredCounts.set(
      row.authorId,
      (authoredCounts.get(row.authorId) ?? 0) + 1
    );
  }

  const completedCounts = new Map<string, number>();
  const pendingCounts = new Map<string, number>();

  for (const row of assignmentRows) {
    const counts =
      row.status === "COMPLETED"
        ? completedCounts
        : pendingCounts;

    counts.set(
      row.reviewerId,
      (counts.get(row.reviewerId) ?? 0) + 1
    );
  }

  const accountSummaries = accounts.map((account) => ({
    id: account.id,
    name: account.name,
    email: account.email,
    role:
      account.role === "REVIEWER"
        ? ("REVIEWER" as const)
        : ("AUTHOR" as const),
    authoredCount: authoredCounts.get(account.id) ?? 0,
    completedCount: completedCounts.get(account.id) ?? 0,
    pendingCount: pendingCounts.get(account.id) ?? 0,
  }));

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-8 text-gray-900">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <Link
                href="/chair"
                className="text-sm font-medium text-blue-700 hover:underline"
              >
                Back to Chair Dashboard
              </Link>

              <h1 className="mt-4 text-2xl font-bold">
                Manage Reviewers
              </h1>

              <p className="mt-2 text-sm text-gray-600">
                Grant or revoke Reviewer access for registered accounts.
                Public registration always creates an Author account.
              </p>
            </div>

            <LogoutButton />
          </div>
        </header>

        <ReviewerManager accounts={accountSummaries} />

        <section className="rounded-xl border border-gray-200 bg-white p-5 text-sm text-gray-700">
          <h2 className="font-semibold text-gray-900">
            Account and permission rules
          </h2>
          <p className="mt-2">
            To add a new Reviewer, have the person register normally at
            {" "}<Link href="/register" className="font-medium text-blue-700 hover:underline">/register</Link>,
            then grant their Reviewer role here. A user with existing
            submissions cannot be promoted while the system uses one
            role per account.
          </p>
          <p className="mt-2">
            Reviewer access cannot be revoked while any assigned review
            remains unfinished. Previously completed reviews and
            annotations remain in the database after revocation.
          </p>
          <p className="mt-2">
            Role changes revoke the affected account&apos;s active sessions.
            That person must sign in again. Only the system owner can
            provision Chair accounts through trusted administration.
          </p>
        </section>

        <div className="flex justify-end">
          <Button asChild variant="outline">
            <Link href="/chair">Return to Chair Dashboard</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}

export default function ManageReviewersPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-gray-50 p-8 text-sm text-gray-600">
          Loading Reviewer accounts...
        </main>
      }
    >
      <ManageReviewersContent />
    </Suspense>
  );
}
