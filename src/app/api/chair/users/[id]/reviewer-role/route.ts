import { and, eq, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { session as authSessions, user } from "@/db/auth-schema";
import { submissions } from "@/db/submission-schema";
import { reviewAssignments } from "@/db/review-assignment-schema";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const MAX_BODY_BYTES = 1024;

class RoleError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "RoleError";
  }
}

function reply(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

// POST { "role": "REVIEWER" } or { "role": "AUTHOR" }
// Never accepts CHAIR or arbitrary role values.
export async function POST(request: Request, context: RouteContext) {
  const expectedOrigin = new URL(
    process.env.BETTER_AUTH_URL ?? "http://localhost:3000"
  ).origin;

  if (request.headers.get("origin") !== expectedOrigin) {
    return reply({ error: "Invalid origin." }, 403);
  }

  const authSession = await auth.api.getSession({
    headers: request.headers,
  });

  if (!authSession) {
    return reply({ error: "Unauthorized." }, 401);
  }

  if (authSession.user.role !== "CHAIR") {
    return reply({ error: "Forbidden." }, 403);
  }

  const { id: targetId } = await context.params;

  // Better Auth account IDs are text, not necessarily UUIDs.
  if (
    typeof targetId !== "string" ||
    targetId.trim().length === 0 ||
    targetId.length > 255
  ) {
    return reply({ error: "Account not found." }, 404);
  }

  try {
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("application/json")) {
      throw new RoleError(415, "Expected application/json.");
    }

    const declaredLength = request.headers.get("content-length");
    if (declaredLength !== null) {
      const length = Number(declaredLength);
      if (
        !Number.isFinite(length) ||
        length < 0 ||
        length > MAX_BODY_BYTES
      ) {
        throw new RoleError(413, "Request body is too large.");
      }
    }

    const rawText = await request.text();
    if (
      new TextEncoder().encode(rawText).byteLength >
      MAX_BODY_BYTES
    ) {
      throw new RoleError(413, "Request body is too large.");
    }

    let body: unknown;
    try {
      body = JSON.parse(rawText) as unknown;
    } catch {
      throw new RoleError(400, "Invalid JSON.");
    }

    if (
      typeof body !== "object" ||
      body === null ||
      Array.isArray(body)
    ) {
      throw new RoleError(400, "Invalid role request.");
    }

    const nextRole = (body as Record<string, unknown>).role;
    if (nextRole !== "AUTHOR" && nextRole !== "REVIEWER") {
      throw new RoleError(400, "Only AUTHOR and REVIEWER roles are supported.");
    }

    const result = await db.transaction(async (tx) => {
      // Independently confirm the acting Chair's current database role.
      const [actor] = await tx
        .select({ role: user.role })
        .from(user)
        .where(eq(user.id, authSession.user.id))
        .limit(1);

      if (!actor || actor.role !== "CHAIR") {
        throw new RoleError(403, "Forbidden.");
      }

      // Serialize conflicting role changes for this target account.
      const [target] = await tx
        .select({
          id: user.id,
          role: user.role,
          name: user.name,
        })
        .from(user)
        .where(eq(user.id, targetId))
        .for("update");

      if (!target) {
        throw new RoleError(404, "Account not found.");
      }

      // CHAIR (and unknown) accounts can never be altered here.
      if (target.role !== "AUTHOR" && target.role !== "REVIEWER") {
        throw new RoleError(403, "This account cannot be managed here.");
      }

      if (target.role === nextRole) {
        throw new RoleError(409, "The account already has this role.");
      }

      if (nextRole === "REVIEWER") {
        // Single-role system: a submitting Author must retain access
        // to their own submissions and decisions.
        const [authoredPaper] = await tx
          .select({ id: submissions.id })
          .from(submissions)
          .where(eq(submissions.authorId, target.id))
          .limit(1);

        if (authoredPaper) {
          throw new RoleError(
            409,
            "This Author has submissions. A single-role account cannot be promoted."
          );
        }
      } else {
        // Do not strand ASSIGNED or IN_PROGRESS reviews.
        const [unfinishedReview] = await tx
          .select({ id: reviewAssignments.id })
          .from(reviewAssignments)
          .where(
            and(
              eq(reviewAssignments.reviewerId, target.id),
              ne(reviewAssignments.status, "COMPLETED")
            )
          )
          .limit(1);

        if (unfinishedReview) {
          throw new RoleError(
            409,
            "This Reviewer has unfinished assignments and cannot be revoked."
          );
        }
      }

      const [updated] = await tx
        .update(user)
        .set({ role: nextRole, updatedAt: new Date() })
        .where(eq(user.id, target.id))
        .returning({ id: user.id, role: user.role });

      if (!updated) {
        throw new RoleError(409, "Role update conflict.");
      }

      // Revoke every existing login session for the changed user.
      // Their next request must authenticate again with the new role.
      await tx
        .delete(authSessions)
        .where(eq(authSessions.userId, target.id));

      return updated;
    });

    revalidatePath("/chair/reviewers");
    revalidatePath("/chair");

    console.info("Reviewer role changed", {
      actorId: authSession.user.id,
      targetId: result.id,
      role: result.role,
    });

    return reply({ ok: true, role: result.role });
  } catch (error) {
    if (error instanceof RoleError) {
      return reply({ error: error.message }, error.status);
    }

    console.error("Reviewer role management failed:", error);
    return reply({ error: "Failed to update Reviewer role." }, 500);
  }
}
