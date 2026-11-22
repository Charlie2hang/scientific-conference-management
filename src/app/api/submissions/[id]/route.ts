
import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import {
  DeleteObjectCommand,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { submissions } from "@/db/submission-schema";
import { paperFiles } from "@/db/paper-file-schema";
import { annotations } from "@/db/annotation-schema";
import { reviewAssignments } from "@/db/review-assignment-schema";
import { chairDecisions } from "@/db/chair-decision-schema";
import { s3, s3Bucket } from "@/lib/s3";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
  }
}

function jsonResponse(
  data: unknown,
  status = 200
): Response {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
    },
  });
}

function isS3NotFound(error: unknown): boolean {
  if (
    typeof error !== "object" ||
    error === null
  ) {
    return false;
  }

  const candidate = error as {
    $metadata?: {
      httpStatusCode?: number;
    };
  };

  return candidate.$metadata?.httpStatusCode === 404;
}

// --------------------------------------------------
// DELETE /api/submissions/[id]
//
// Author can delete their own DRAFT only.
// --------------------------------------------------

export async function DELETE(
  request: Request,
  context: RouteContext
) {
  // 1. Same-origin protection.
  const expectedOrigin = new URL(
    process.env.BETTER_AUTH_URL ??
      "http://localhost:3000"
  ).origin;

  if (request.headers.get("origin") !== expectedOrigin) {
    return jsonResponse(
      { error: "Invalid origin." },
      403
    );
  }

  // 2. Authenticate.
  const session = await auth.api.getSession({
    headers: request.headers,
  });

  if (!session) {
    return jsonResponse(
      { error: "Unauthorized." },
      401
    );
  }

  if (session.user.role !== "AUTHOR") {
    return jsonResponse(
      { error: "Forbidden." },
      403
    );
  }

  // 3. Validate Submission ID.
  const { id } = await context.params;

  if (!UUID_PATTERN.test(id)) {
    return jsonResponse(
      { error: "Submission not found." },
      404
    );
  }

  try {
    // 4. Delete related database records atomically.
    // Return S3 keys for cleanup after commit.
    const storageKeys = await db.transaction(
      async (tx) => {
        // Lock the submission.
        // The Author must own this exact paper.
        const [paper] = await tx
          .select({
            id: submissions.id,
            status: submissions.status,
            currentVersion: submissions.currentVersion,
          })
          .from(submissions)
          .where(
            and(
              eq(submissions.id, id),
              eq(
                submissions.authorId,
                session.user.id
              )
            )
          )
          .for("update");

        if (!paper) {
          throw new ApiError(
            404,
            "Submission not found."
          );
        }

        // A paper can be deleted only before
        // formal Submit Paper.
        if (paper.status !== "DRAFT") {
          throw new ApiError(
            409,
            "Only DRAFT submissions can be deleted."
          );
        }

        // Defense in depth:
        // No Draft should have a Chair Decision.
        const [existingDecision] = await tx
          .select({
            id: chairDecisions.id,
          })
          .from(chairDecisions)
          .where(
            eq(chairDecisions.submissionId, id)
          )
          .limit(1);

        if (existingDecision) {
          throw new ApiError(
            409,
            "This submission has a Chair Decision."
          );
        }

        // 5. Find all PDF files belonging to
        // this draft, including their S3 keys.
        const files = await tx
          .select({
            id: paperFiles.id,
            storageKey: paperFiles.storageKey,
          })
          .from(paperFiles)
          .where(eq(paperFiles.submissionId, id));

        if (
          paper.currentVersion > 0 &&
          files.length === 0
        ) {
          throw new ApiError(
            409,
            "PDF records are inconsistent. Deletion was cancelled."
          );
        }

        const fileIds = files.map(
          (file) => file.id
        );

        // The S3 object must belong to
        // this exact submission directory.
        for (const file of files) {
          if (
            !file.storageKey.startsWith(
              `papers/${id}/`
            )
          ) {
            throw new ApiError(
              409,
              "Unexpected PDF storage path. Deletion was cancelled."
            );
          }
        }

        if (fileIds.length > 0) {
          // A draft should never have
          // assigned reviewers.
          const [assignment] = await tx
            .select({
              id: reviewAssignments.id,
            })
            .from(reviewAssignments)
            .where(
              inArray(
                reviewAssignments.paperFileId,
                fileIds
              )
            )
            .limit(1);

          if (assignment) {
            throw new ApiError(
              409,
              "This submission has reviewer assignments."
            );
          }

          // Also refuse unexpected private
          // Reviewer annotations.
          const [reviewAnnotation] = await tx
            .select({
              id: annotations.id,
            })
            .from(annotations)
            .where(
              and(
                inArray(
                  annotations.paperFileId,
                  fileIds
                ),
                eq(annotations.scope, "REVIEW")
              )
            )
            .limit(1);

          if (reviewAnnotation) {
            throw new ApiError(
              409,
              "This submission contains review annotations."
            );
          }

          // 6. Preflight access to S3.
          // If credentials have expired,
          // keep the database unchanged.
          for (const file of files) {
            try {
              await s3.send(
                new HeadObjectCommand({
                  Bucket: s3Bucket,
                  Key: file.storageKey,
                })
              );
            } catch (error) {
              // An already-missing object
              // does not block DB cleanup.
              if (isS3NotFound(error)) {
                continue;
              }

              console.error(
                "Draft S3 preflight failed:",
                error
              );

              throw new ApiError(
                502,
                "Cannot verify S3 access. Check your AWS login before deleting."
              );
            }
          }

          // 7. Delete Author annotations first.
          await tx
            .delete(annotations)
            .where(
              and(
                inArray(
                  annotations.paperFileId,
                  fileIds
                ),
                eq(
                  annotations.scope,
                  "AUTHOR_DRAFT"
                )
              )
            );

          // 8. Delete PDF metadata second.
          await tx
            .delete(paperFiles)
            .where(
              eq(paperFiles.submissionId, id)
            );
        }

        // 9. Delete the DRAFT itself.
        const deleted = await tx
          .delete(submissions)
          .where(
            and(
              eq(submissions.id, id),
              eq(
                submissions.authorId,
                session.user.id
              ),
              eq(submissions.status, "DRAFT")
            )
          )
          .returning({
            id: submissions.id,
          });

        if (deleted.length !== 1) {
          throw new ApiError(
            409,
            "Draft deletion conflict."
          );
        }

        return files.map(
          (file) => file.storageKey
        );
      }
    );

    // At this point PostgreSQL has committed.
    // The submission and related rows are gone.

    // 10. Remove stored PDF objects from S3.
    //
    // PostgreSQL and S3 do not share a transaction.
    // If cleanup fails, log the keys for recovery.
    const failedKeys: string[] = [];

    for (const key of storageKeys) {
      try {
        await s3.send(
          new DeleteObjectCommand({
            Bucket: s3Bucket,
            Key: key,
          })
        );
      } catch (error) {
        failedKeys.push(key);

        console.error(
          "DRAFT_S3_CLEANUP_FAILED",
          {
            submissionId: id,
            storageKey: key,
            error,
          }
        );
      }
    }

    revalidatePath("/dashboard");

    const cleanupComplete =
      failedKeys.length === 0;

    return jsonResponse({
      ok: true,
      deletedSubmissionId: id,
      storageCleanup: cleanupComplete
        ? "complete"
        : "incomplete",
      ...(cleanupComplete
        ? {}
        : {
            warning:
              "Draft was deleted from PostgreSQL, but some S3 files require manual cleanup. Check server logs.",
          }),
    });
  } catch (error) {
    if (error instanceof ApiError) {
      return jsonResponse(
        { error: error.message },
        error.status
      );
    }

    console.error(
      "Delete Draft failed:",
      error
    );

    return jsonResponse(
      {
        error:
          "Draft deletion failed. No successful database deletion was confirmed.",
      },
      500
    );
  }
}
