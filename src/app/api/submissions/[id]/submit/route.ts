
import { and, eq, exists, gt, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { submissions } from "@/db/submission-schema";
import { paperFiles } from "@/db/paper-file-schema";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export async function POST(
  request: Request,
  context: RouteContext
) {
  // 1. Check request origin.
  const expectedOrigin = new URL(
    process.env.BETTER_AUTH_URL ?? "http://localhost:3000"
  ).origin;

  if (request.headers.get("origin") !== expectedOrigin) {
    return Response.json(
      { error: "Invalid origin." },
      { status: 403 }
    );
  }

  // 2. Check authentication and role.
  const session = await auth.api.getSession({
    headers: request.headers,
  });

  if (!session) {
    return Response.json(
      { error: "Unauthorized." },
      { status: 401 }
    );
  }

  if (session.user.role !== "AUTHOR") {
    return Response.json(
      { error: "Forbidden." },
      { status: 403 }
    );
  }

  // 3. Validate submission ID.
  const { id } = await context.params;

  if (!UUID_PATTERN.test(id)) {
    return Response.json(
      { error: "Submission not found." },
      { status: 404 }
    );
  }

  try {
    // 4. Check submission ownership and current status.
    const [paper] = await db
      .select({
        id: submissions.id,
        status: submissions.status,
      })
      .from(submissions)
      .where(
        and(
          eq(submissions.id, id),
          eq(submissions.authorId, session.user.id)
        )
      )
      .limit(1);

    if (!paper) {
      return Response.json(
        { error: "Submission not found." },
        { status: 404 }
      );
    }

    if (paper.status !== "DRAFT") {
      return Response.json(
        { error: "This paper is no longer a draft." },
        { status: 409 }
      );
    }

    // 5. Check all submission requirements within
    // the conditional database update.
    const validPdfExists = exists(
      db
        .select({ id: paperFiles.id })
        .from(paperFiles)
        .where(
          and(
            eq(paperFiles.submissionId, submissions.id),
            eq(paperFiles.version, submissions.currentVersion),
            eq(paperFiles.anonymityConfirmed, true),
            eq(paperFiles.hasSelectableText, true)
          )
        )
    );

    const [updated] = await db
      .update(submissions)
      .set({
        status: "SUBMITTED",
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(submissions.id, id),
          eq(submissions.authorId, session.user.id),
          eq(submissions.status, "DRAFT"),

          sql`length(btrim(${submissions.title})) BETWEEN 1 AND 200`,
          sql`length(btrim(${submissions.abstract})) BETWEEN 1 AND 5000`,
          sql`cardinality(${submissions.keywords}) BETWEEN 1 AND 10`,
          sql`NOT EXISTS (
            SELECT 1
            FROM unnest(${submissions.keywords}) AS kw(word)
            WHERE length(btrim(kw.word)) = 0
               OR length(kw.word) > 50
          )`,

          gt(submissions.currentVersion, 0),
          validPdfExists
        )
      )
      .returning({
        id: submissions.id,
        status: submissions.status,
      });

    if (!updated) {
      return Response.json(
        {
          error:
            "Submission requirements are not met. " +
            "Save a title, abstract, and keywords, " +
            "and upload a validated anonymous PDF.",
        },
        { status: 422 }
      );
    }

    // 6. Refresh Dashboard after successful submission.
    revalidatePath("/dashboard");

    return Response.json(
      {
        ok: true,
        submissionId: updated.id,
        status: updated.status,
      },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (error) {
    console.error("Formal submission failed:", error);

    return Response.json(
      { error: "Failed to submit paper." },
      { status: 500 }
    );
  }
}
