
import { Suspense } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { auth } from "@/lib/auth";

// ----------------------------------------------
// Redirect users based on their authenticated role.
// ----------------------------------------------

async function RoleRedirectContent() {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  // Not logged in.
  if (!session) {
    return redirect("/login");
  }

  // Author Dashboard.
  if (session.user.role === "AUTHOR") {
    return redirect("/dashboard");
  }

  // Reviewer Dashboard.
  if (session.user.role === "REVIEWER") {
    return redirect("/reviewer");
  }

  // Chair Dashboard.
  if (session.user.role === "CHAIR") {
    return redirect("/chair");
  }

  // Unknown or unauthorized role.
  return notFound();
}

// ----------------------------------------------
// Home page with Suspense boundary.
// ----------------------------------------------

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-gray-50">
          <p className="text-sm text-gray-600">
            Redirecting to your Dashboard...
          </p>
        </main>
      }
    >
      <RoleRedirectContent />
    </Suspense>
  );
}
