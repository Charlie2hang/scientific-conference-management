
import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import LogoutButton from "./logout-button";

async function DashboardContent() {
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

  return (
    <main className="min-h-screen bg-gray-50 px-6 py-12 text-gray-900">
      <div className="mx-auto max-w-4xl">
        <div className="rounded-xl border border-gray-200 bg-white p-8 shadow-sm">
          <h1 className="text-3xl font-bold">
            Author Dashboard
          </h1>

          <p className="mt-3 text-gray-600">
            Welcome, {session.user.name}!
          </p>

          <div className="mt-8 space-y-4 rounded-lg bg-gray-50 p-6">
            <p>
              <strong>Name:</strong> {session.user.name}
            </p>

            <p>
              <strong>Email:</strong> {session.user.email}
            </p>

            <p>
              <strong>Role:</strong> {session.user.role}
            </p>

            <p>
              <strong>Session:</strong> Authenticated
            </p>
          </div>

          <div className="mt-8">
            <h2 className="text-xl font-semibold">
              My Submissions
            </h2>
            <p className="mt-2 text-sm text-gray-600">
              Paper submission management is coming next.
            </p>
          </div>

          <div className="mt-8">
            <LogoutButton />
          </div>
        </div>
      </div>
    </main>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<p className="p-8">Checking session...</p>}>
      <DashboardContent />
    </Suspense>
  );
}
