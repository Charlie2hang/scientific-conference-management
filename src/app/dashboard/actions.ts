
"use server";

import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import { submissions } from "@/db/submission-schema";

export async function createDraft(formData: FormData) {
  // 1. Check the current login session
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect("/login");
  }

  // 2. Only Authors can create submissions
  if (session.user.role !== "AUTHOR") {
    throw new Error("Permission denied.");
  }

  // 3. Read and validate form input
  const rawTitle = formData.get("title");
  const rawAbstract = formData.get("abstract");
  const rawKeywords = formData.get("keywords");

  if (
    typeof rawTitle !== "string" ||
    typeof rawAbstract !== "string" ||
    typeof rawKeywords !== "string"
  ) {
    throw new Error("Invalid form data.");
  }

  const title = rawTitle.trim();
  const abstract = rawAbstract.trim();

  const keywords = rawKeywords
    .split(/[,，]/)
    .map((keyword) => keyword.trim())
    .filter((keyword) => keyword.length > 0);

  if (title.length > 200 || abstract.length > 5000) {
    throw new Error("Title or abstract is too long.");
  }

  if (
    keywords.length > 10 ||
    keywords.some((keyword) => keyword.length > 50)
  ) {
    throw new Error("Invalid keywords.");
  }

  // 4. Save the draft to PostgreSQL
  await db.insert(submissions).values({
    authorId: session.user.id,
    title,
    abstract,
    keywords,
    status: "DRAFT",
  });

  // 5. Refresh the dashboard data
  revalidatePath("/dashboard");
  redirect("/dashboard");
}


export async function updateDraft(formData: FormData) {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect("/login");
  }

  if (session.user.role !== "AUTHOR") {
    throw new Error("Permission denied.");
  }

  const submissionId = formData.get("submissionId");
  const rawTitle = formData.get("title");
  const rawAbstract = formData.get("abstract");
  const rawKeywords = formData.get("keywords");

  if (
    typeof submissionId !== "string" ||
    typeof rawTitle !== "string" ||
    typeof rawAbstract !== "string" ||
    typeof rawKeywords !== "string"
  ) {
    throw new Error("Invalid form data.");
  }

  const uuidPattern =
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

  if (!uuidPattern.test(submissionId)) {
    notFound();
  }

  const title = rawTitle.trim();
  const abstract = rawAbstract.trim();

  const keywords = rawKeywords
    .split(/[,，]/)
    .map((keyword) => keyword.trim())
    .filter((keyword) => keyword.length > 0);

  if (title.length > 200 || abstract.length > 5000) {
    throw new Error("Title or abstract is too long.");
  }

  if (
    keywords.length > 10 ||
    keywords.some((keyword) => keyword.length > 50)
  ) {
    throw new Error("Invalid keywords.");
  }

  const updated = await db
    .update(submissions)
    .set({
      title,
      abstract,
      keywords,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(submissions.id, submissionId),
        eq(submissions.authorId, session.user.id),
        eq(submissions.status, "DRAFT")
      )
    )
    .returning({ id: submissions.id });

  if (updated.length === 0) {
    notFound();
  }

  revalidatePath("/dashboard");
  redirect("/dashboard");
}

