
import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { user } from "@/db/auth-schema";
import { submissions } from "@/db/submission-schema";
import { paperFiles } from "@/db/paper-file-schema";
import { reviewAssignments } from "@/db/review-assignment-schema";

type RouteContext = {
  params: Promise<{ id: string }>;
};

type AssignmentInput = {
  reviewer1Id: string;
  reviewer2Id: string;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

class AssignmentError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "AssignmentError";
  }
}

function validateInput(
  value: unknown
): AssignmentInput | null {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    return null;
  }

  const data = value as Record<string, unknown>;

  if (
    typeof data.reviewer1Id !== "string" ||
    typeof data.reviewer2Id !== "string"
  ) {
    return null;
  }

  const reviewer1Id = data.reviewer1Id.trim();
  const reviewer2Id = data.reviewer2Id.trim();

  if (
    reviewer1Id.length === 0 ||
    reviewer2Id.length === 0 ||
    reviewer1Id.length > 255 ||
    reviewer2Id.length > 255
  ) {
    return null;
  }

  if (reviewer1Id === reviewer2Id) {
    return null;
  }

  return { reviewer1Id, reviewer2Id };
}

export async function POST(
  request: Request,
  context: RouteContext
) {
  // 1. Verify the request origin.
  const expectedOrigin = new URL(
    process.env.BETTER_AUTH_URL ??
      "http://localhost:3000"
  ).origin;

  if (request.headers.get("origin") !== expectedOrigin) {
    return Response.json(
      { error: "Invalid origin." },
      { status: 403 }
    );
  }

  // 2. Authenticate the user.
  const session = await auth.api.getSession({
    headers: request.headers,
  });

  if (!session) {
    return Response.json(
      { error: "Unauthorized." },
      { status: 401 }
    );
  }

  // Only a Chair can assign reviewers.
  if (session.user.role !== "CHAIR") {
    return Response.json(
      { error: "Forbidden." },
      { status: 403 }
    );
  }

  // 3. Validate the submission ID.
  const { id } = await context.params;

  if (!UUID_PATTERN.test(id)) {
    return Response.json(
      { error: "Submission not found." },
      { status: 404 }
    );
  }

  // 4. Validate the request body.
  const contentLength = Number(
    request.headers.get("content-length") ?? "0"
  );

  if (contentLength > 4096) {
    return Response.json(
      { error: "Request is too large." },
      { status: 413 }
    );
  }

  let body: unknown;

  try {
    const bodyText = await request.text();

    if (
      new TextEncoder().encode(bodyText).byteLength >
      4096
    ) {
      return Response.json(
        { error: "Request is too large." },
        { status: 413 }
      );
    }

    body = JSON.parse(bodyText);
  } catch {
    return Response.json(
      { error: "Invalid JSON." },
      { status: 400 }
    );
  }

  const input = validateInput(body);

  if (!input) {
    return Response.json(
      {
        error:
          "Select two different valid reviewers.",
      },
      { status: 400 }
    );
  }

  const reviewerIds = [
    input.reviewer1Id,
    input.reviewer2Id,
  ];

  try {
    // 5. Perform all changes in one transaction.
    const result = await db.transaction(async (tx) => {
      // Find the submission.
      const [paper] = await tx
        .select({
          id: submissions.id,
          authorId: submissions.authorId,
          status: submissions.status,
          currentVersion: submissions.currentVersion,
        })
        .from(submissions)
        .where(eq(submissions.id, id))
        .limit(1);

      if (!paper) {
        throw new AssignmentError(
          404,
          "Submission not found."
        );
      }

      // Only formally submitted papers can
      // receive their initial reviewer assignments.
      if (paper.status !== "SUBMITTED") {
        throw new AssignmentError(
          409,
          "This paper is not awaiting assignment."
        );
      }

      if (paper.currentVersion < 1) {
        throw new AssignmentError(
          422,
          "The submission has no PDF version."
        );
      }

      // A reviewer cannot review their own paper.
      if (reviewerIds.includes(paper.authorId)) {
        throw new AssignmentError(
          422,
          "An author cannot review their own submission."
        );
      }

      // Both selected users must exist and
      // currently have the REVIEWER role.
      const reviewers = await tx
        .select({
          id: user.id,
          role: user.role,
        })
        .from(user)
        .where(inArray(user.id, reviewerIds));

      if (
        reviewers.length !== 2 ||
        reviewers.some(
          (reviewer) => reviewer.role !== "REVIEWER"
        )
      ) {
        throw new AssignmentError(
          422,
          "Both selected users must be reviewers."
        );
      }

      // Find the exact current PDF version.
      const [file] = await tx
        .select({
          id: paperFiles.id,
          anonymityConfirmed:
            paperFiles.anonymityConfirmed,
          hasSelectableText:
            paperFiles.hasSelectableText,
        })
        .from(paperFiles)
        .where(
          and(
            eq(paperFiles.submissionId, paper.id),
            eq(
              paperFiles.version,
              paper.currentVersion
            )
          )
        )
        .limit(1);

      if (
        !file ||
        !file.anonymityConfirmed ||
        !file.hasSelectableText
      ) {
        throw new AssignmentError(
          422,
          "A validated anonymous PDF is required."
        );
      }

      // Prevent assigning a PDF that already
      // has assignment records.
      const [existing] = await tx
        .select({
          id: reviewAssignments.id,
        })
        .from(reviewAssignments)
        .where(
          eq(
            reviewAssignments.paperFileId,
            file.id
          )
        )
        .limit(1);

      if (existing) {
        throw new AssignmentError(
          409,
          "Reviewers have already been assigned."
        );
      }

      // Claim the submission by changing its
      // status only if it is STILL SUBMITTED.
      // This also protects against competing
      // assignment requests.
      const [updated] = await tx
        .update(submissions)
        .set({
          status: "UNDER_REVIEW",
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(submissions.id, paper.id),
            eq(submissions.status, "SUBMITTED")
          )
        )
        .returning({
          id: submissions.id,
          status: submissions.status,
        });

      if (!updated) {
        throw new AssignmentError(
          409,
          "The submission status has changed. Please refresh."
        );
      }

      // Both assignments are inserted together.
      const created = await tx
        .insert(reviewAssignments)
        .values([
          {
            paperFileId: file.id,
            reviewerId: input.reviewer1Id,
            assignedById: session.user.id,
            slot: 1,
            status: "ASSIGNED",
          },
          {
            paperFileId: file.id,
            reviewerId: input.reviewer2Id,
            assignedById: session.user.id,
            slot: 2,
            status: "ASSIGNED",
          },
        ])
        .returning({
          id: reviewAssignments.id,
          slot: reviewAssignments.slot,
          reviewerId: reviewAssignments.reviewerId,
          status: reviewAssignments.status,
        });

      if (created.length !== 2) {
        throw new Error(
          "Expected exactly two review assignments."
        );
      }

      return {
        submissionId: updated.id,
        status: updated.status,
        assignments: created,
      };
    });

    // Only refresh after the transaction commits.
    revalidatePath("/chair");

    return Response.json(
      {
        ok: true,
        ...result,
      },
      {
        status: 201,
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (error) {
    if (error instanceof AssignmentError) {
      return Response.json(
        { error: error.message },
        { status: error.status }
      );
    }

    console.error(
      "Reviewer assignment failed:",
      error
    );

    return Response.json(
      {
        error: "Failed to assign reviewers.",
      },
      { status: 500 }
    );
  }
}
