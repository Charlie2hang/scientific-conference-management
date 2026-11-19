
import { and, eq, inArray } from "drizzle-orm";
import { GetObjectCommand } from "@aws-sdk/client-s3";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { reviewAssignments } from "@/db/review-assignment-schema";
import { paperFiles } from "@/db/paper-file-schema";
import { submissions } from "@/db/submission-schema";
import { s3, s3Bucket } from "@/lib/s3";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

const READABLE_PAPER_STATUSES = [
  "UNDER_REVIEW",
  "REVIEWS_COMPLETED",
  "ACCEPTED",
  "REJECTED",
] as const;

export async function GET(
  request: Request,
  context: RouteContext
) {
  // 1. Authenticate.
  const session = await auth.api.getSession({
    headers: request.headers,
  });

  if (!session) {
    return Response.json(
      { error: "Unauthorized." },
      { status: 401 }
    );
  }

  if (session.user.role !== "REVIEWER") {
    return Response.json(
      { error: "Forbidden." },
      { status: 403 }
    );
  }

  // 2. Validate the assignment ID.
  const { id } = await context.params;

  if (!UUID_PATTERN.test(id)) {
    return Response.json(
      { error: "Assignment not found." },
      { status: 404 }
    );
  }

  try {
    // 3. Verify ownership and paper status.
    const [assignment] = await db
      .select({
        storageKey: paperFiles.storageKey,
      })
      .from(reviewAssignments)
      .innerJoin(
        paperFiles,
        eq(reviewAssignments.paperFileId, paperFiles.id)
      )
      .innerJoin(
        submissions,
        eq(paperFiles.submissionId, submissions.id)
      )
      .where(
        and(
          eq(reviewAssignments.id, id),
          eq(
            reviewAssignments.reviewerId,
            session.user.id
          ),
          inArray(
            submissions.status,
            READABLE_PAPER_STATUSES
          )
        )
      )
      .limit(1);

    if (!assignment) {
      return Response.json(
        { error: "Assignment not found." },
        { status: 404 }
      );
    }

    // 4. Fetch the exact assigned PDF from S3.
    const result = await s3.send(
      new GetObjectCommand({
        Bucket: s3Bucket,
        Key: assignment.storageKey,
      })
    );

    if (!result.Body) {
      throw new Error("S3 returned an empty file.");
    }

    const downloaded =
      await result.Body.transformToByteArray();

    const pdfBytes = new Uint8Array(
      downloaded.length
    );

    pdfBytes.set(downloaded);

    // 5. Return PDF with no browser caching.
    return new Response(pdfBytes.buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition":
          'inline; filename="review-paper.pdf"',
        "Cache-Control":
          "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex, nofollow",
        "Vary": "Cookie",
      },
    });
  } catch (error) {
    console.error(
      "Reviewer PDF retrieval failed:",
      error
    );

    return Response.json(
      { error: "PDF is temporarily unavailable." },
      { status: 502 }
    );
  }
}
