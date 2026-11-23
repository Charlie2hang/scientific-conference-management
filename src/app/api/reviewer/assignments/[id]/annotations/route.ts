
import { connection } from "next/server";
import { and, desc, eq } from "drizzle-orm";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { annotations } from "@/db/annotation-schema";
import type { PdfHighlightRect } from "@/db/annotation-schema";
import { reviewAssignments } from "@/db/review-assignment-schema";
import { reviews } from "@/db/review-schema";
import { paperFiles } from "@/db/paper-file-schema";
import { submissions } from "@/db/submission-schema";

type RouteContext = {
  params: Promise<{ id: string }>;
};

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

type ReviewerAccess = {
  userId: string;
  assignmentId: string;
  paperFileId: string;
  pageCount: number;
  canEdit: boolean;
};

type AnnotationInput = {
  pageNumber: number;
  selectedText: string;
  rects: PdfHighlightRect[];
  comment: string | null;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

const MAX_BODY_BYTES = 32 * 1024;

class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function isValidUUID(value: string): boolean {
  return UUID_PATTERN.test(value);
}

// --------------------------------------------------
// Same-origin protection for changing data.
// --------------------------------------------------

function hasValidOrigin(request: Request): boolean {
  const expectedOrigin = new URL(
    process.env.BETTER_AUTH_URL ??
      "http://localhost:3000"
  ).origin;

  return request.headers.get("origin") === expectedOrigin;
}

// --------------------------------------------------
// Authenticate and authorize the Review Assignment.
// --------------------------------------------------

async function authorizeReviewer(
  request: Request,
  context: RouteContext
): Promise<ReviewerAccess | Response> {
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

  const { id } = await context.params;

  if (!isValidUUID(id)) {
    return Response.json(
      { error: "Assignment not found." },
      { status: 404 }
    );
  }

  // This query only returns assignments belonging
  // to the authenticated Reviewer.
  const [assignment] = await db
    .select({
      assignmentId: reviewAssignments.id,
      assignmentStatus: reviewAssignments.status,

      paperFileId: paperFiles.id,
      pageCount: paperFiles.pageCount,
      pdfVersion: paperFiles.version,

      paperStatus: submissions.status,
      currentVersion: submissions.currentVersion,
      reviewStatus: reviews.status,
    })
    .from(reviewAssignments)
    .innerJoin(
      paperFiles,
      eq(
        reviewAssignments.paperFileId,
        paperFiles.id
      )
    )
    .innerJoin(
      submissions,
      eq(
        paperFiles.submissionId,
        submissions.id
      )
    )
    .leftJoin(
      reviews,
      eq(reviews.reviewAssignmentId, reviewAssignments.id)
    )
    .where(
      and(
        eq(reviewAssignments.id, id),

        eq(
          reviewAssignments.reviewerId,
          session.user.id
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

  // Reading one's own annotations is allowed.
  // Editing requires an active review.
  const canEdit =
    assignment.paperStatus === "UNDER_REVIEW" &&
    assignment.pdfVersion === assignment.currentVersion &&
    assignment.reviewStatus !== "SUBMITTED" &&
    (
      assignment.assignmentStatus === "ASSIGNED" ||
      assignment.assignmentStatus === "IN_PROGRESS"
    );

  return {
    userId: session.user.id,
    assignmentId: assignment.assignmentId,
    paperFileId: assignment.paperFileId,
    pageCount: assignment.pageCount,
    canEdit,
  };
}

async function lockEditableAssignment(
  tx: Transaction,
  access: ReviewerAccess
) {
  // Share the submission/draft API's lock order: assignment, then paper.
  // Keep these locks until the annotation write commits, so final submission
  // either waits for this write or completes before we recheck editability.
  const [assignment] = await tx
    .select({ status: reviewAssignments.status })
    .from(reviewAssignments)
    .where(
      and(
        eq(reviewAssignments.id, access.assignmentId),
        eq(reviewAssignments.reviewerId, access.userId),
        eq(reviewAssignments.paperFileId, access.paperFileId)
      )
    )
    .for("update");

  if (!assignment) {
    throw new ApiError(404, "Assignment not found.");
  }

  if (
    assignment.status !== "ASSIGNED" &&
    assignment.status !== "IN_PROGRESS"
  ) {
    throw new ApiError(409, "This review is no longer editable.");
  }

  const [paper] = await tx
    .select({
      paperStatus: submissions.status,
      currentVersion: submissions.currentVersion,
      pdfVersion: paperFiles.version,
    })
    .from(paperFiles)
    .innerJoin(submissions, eq(paperFiles.submissionId, submissions.id))
    .where(eq(paperFiles.id, access.paperFileId))
    .for("update", { of: submissions });

  // The assignment lock also serializes Review writes, including first save.
  const [review] = await tx
    .select({ status: reviews.status })
    .from(reviews)
    .where(eq(reviews.reviewAssignmentId, access.assignmentId))
    .limit(1);

  if (
    !paper ||
    paper.paperStatus !== "UNDER_REVIEW" ||
    paper.pdfVersion !== paper.currentVersion ||
    review?.status === "SUBMITTED"
  ) {
    throw new ApiError(409, "This review is no longer editable.");
  }
}

// --------------------------------------------------
// Validate PDF highlight rectangles.
// --------------------------------------------------

function isValidRect(
  value: unknown
): value is PdfHighlightRect {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    return false;
  }

  const rect = value as Record<string, unknown>;

  const { x, y, width, height } = rect;

  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    typeof width !== "number" ||
    typeof height !== "number"
  ) {
    return false;
  }

  if (
    ![x, y, width, height].every(Number.isFinite)
  ) {
    return false;
  }

  return (
    x >= 0 &&
    y >= 0 &&
    width > 0 &&
    height > 0 &&
    x + width <= 1.000001 &&
    y + height <= 1.000001
  );
}

// --------------------------------------------------
// Validate the annotation submitted by the browser.
// --------------------------------------------------

function validateAnnotationInput(
  value: unknown,
  pageCount: number
): AnnotationInput | null {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    return null;
  }

  const data = value as Record<string, unknown>;

  if (
    typeof data.pageNumber !== "number" ||
    !Number.isInteger(data.pageNumber) ||
    data.pageNumber < 1 ||
    data.pageNumber > pageCount
  ) {
    return null;
  }

  if (typeof data.selectedText !== "string") {
    return null;
  }

  const selectedText = data.selectedText.trim();

  if (
    selectedText.length < 1 ||
    selectedText.length > 4000
  ) {
    return null;
  }

  if (
    !Array.isArray(data.rects) ||
    data.rects.length < 1 ||
    data.rects.length > 80 ||
    !data.rects.every(isValidRect)
  ) {
    return null;
  }

  if (
    data.comment !== undefined &&
    data.comment !== null &&
    typeof data.comment !== "string"
  ) {
    return null;
  }

  const comment =
    typeof data.comment === "string"
      ? data.comment.trim()
      : "";

  if (comment.length > 2000) {
    return null;
  }

  return {
    pageNumber: data.pageNumber,
    selectedText,
    rects: data.rects as PdfHighlightRect[],
    comment: comment || null,
  };
}

// --------------------------------------------------
// Parse small JSON requests.
// --------------------------------------------------

async function readSmallJson(
  request: Request
): Promise<unknown> {
  const declaredLength =
    request.headers.get("content-length");

  if (declaredLength !== null) {
    const length = Number(declaredLength);

    if (
      !Number.isFinite(length) ||
      length < 0 ||
      length > MAX_BODY_BYTES
    ) {
      throw new ApiError(
        413,
        "Request is too large."
      );
    }
  }

  const bodyText = await request.text();

  if (
    new TextEncoder().encode(bodyText).byteLength >
    MAX_BODY_BYTES
  ) {
    throw new ApiError(
      413,
      "Request is too large."
    );
  }

  try {
    return JSON.parse(bodyText) as unknown;
  } catch {
    throw new ApiError(
      400,
      "Invalid JSON."
    );
  }
}

function respondWithError(
  error: unknown,
  fallbackMessage: string
): Response {
  if (error instanceof ApiError) {
    return Response.json(
      { error: error.message },
      { status: error.status }
    );
  }

  console.error(fallbackMessage, error);

  return Response.json(
    { error: fallbackMessage },
    { status: 500 }
  );
}

// --------------------------------------------------
// GET: Read this Reviewer's own annotations.
// --------------------------------------------------

export async function GET(
  request: Request,
  context: RouteContext
) {
  await connection();

  try {
    const access = await authorizeReviewer(
      request,
      context
    );

    if (access instanceof Response) {
      return access;
    }

    const rows = await db
      .select({
        id: annotations.id,
        pageNumber: annotations.pageNumber,
        selectedText: annotations.selectedText,
        rects: annotations.rects,
        comment: annotations.comment,
        createdAt: annotations.createdAt,
      })
      .from(annotations)
      .where(
        and(
          eq(
            annotations.reviewAssignmentId,
            access.assignmentId
          ),

          eq(
            annotations.paperFileId,
            access.paperFileId
          ),

          eq(
            annotations.createdById,
            access.userId
          ),

          eq(
            annotations.scope,
            "REVIEW"
          )
        )
      )
      .orderBy(
        desc(annotations.createdAt)
      );

    return Response.json(
      {
        annotations: rows,
        canEdit: access.canEdit,
      },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (error) {
    return respondWithError(
      error,
      "Failed to load reviewer annotations."
    );
  }
}

// --------------------------------------------------
// POST: Save a Reviewer highlight and comment.
// --------------------------------------------------

export async function POST(
  request: Request,
  context: RouteContext
) {
  if (!hasValidOrigin(request)) {
    return Response.json(
      { error: "Invalid origin." },
      { status: 403 }
    );
  }

  try {
    const access = await authorizeReviewer(
      request,
      context
    );

    if (access instanceof Response) {
      return access;
    }

    if (!access.canEdit) {
      return Response.json(
        {
          error:
            "This review is no longer editable.",
        },
        { status: 409 }
      );
    }

    const body = await readSmallJson(request);

    const input = validateAnnotationInput(
      body,
      access.pageCount
    );

    if (!input) {
      return Response.json(
        { error: "Invalid annotation data." },
        { status: 400 }
      );
    }

    // Never accept the Reviewer ID,
    // PDF ID, scope, or Assignment ID
    // from the browser request body.
    const created = await db.transaction(async (tx) => {
      await lockEditableAssignment(tx, access);

      const [annotation] = await tx
        .insert(annotations)
        .values({
          paperFileId: access.paperFileId,
          createdById: access.userId,

          scope: "REVIEW",

          reviewAssignmentId:
            access.assignmentId,

          pageNumber: input.pageNumber,
          selectedText: input.selectedText,
          rects: input.rects,
          comment: input.comment,
        })
        .returning({
          id: annotations.id,
          pageNumber: annotations.pageNumber,
          selectedText: annotations.selectedText,
          rects: annotations.rects,
          comment: annotations.comment,
        });

      return annotation;
    });

    return Response.json(
      { annotation: created },
      {
        status: 201,
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (error) {
    return respondWithError(
      error,
      "Failed to save reviewer annotation."
    );
  }
}

// --------------------------------------------------
// DELETE: Remove this Reviewer's own annotation.
// --------------------------------------------------

export async function DELETE(
  request: Request,
  context: RouteContext
) {
  if (!hasValidOrigin(request)) {
    return Response.json(
      { error: "Invalid origin." },
      { status: 403 }
    );
  }

  try {
    const access = await authorizeReviewer(
      request,
      context
    );

    if (access instanceof Response) {
      return access;
    }

    if (!access.canEdit) {
      return Response.json(
        {
          error:
            "This review is no longer editable.",
        },
        { status: 409 }
      );
    }

    const body = await readSmallJson(request);

    if (
      typeof body !== "object" ||
      body === null ||
      Array.isArray(body)
    ) {
      return Response.json(
        { error: "Invalid annotation ID." },
        { status: 400 }
      );
    }

    const data = body as Record<string, unknown>;

    if (
      typeof data.annotationId !== "string" ||
      !isValidUUID(data.annotationId)
    ) {
      return Response.json(
        { error: "Invalid annotation ID." },
        { status: 400 }
      );
    }

    // All ownership conditions must match
    // before the annotation can be deleted.
    const annotationId = data.annotationId;
    const deleted = await db.transaction(async (tx) => {
      await lockEditableAssignment(tx, access);

      return tx
        .delete(annotations)
        .where(
          and(
            eq(
              annotations.id,
              annotationId
            ),

            eq(
              annotations.reviewAssignmentId,
              access.assignmentId
            ),

            eq(
              annotations.paperFileId,
              access.paperFileId
            ),

            eq(
              annotations.createdById,
              access.userId
            ),

            eq(
              annotations.scope,
              "REVIEW"
            )
          )
        )
        .returning({
          id: annotations.id,
        });
    });

    if (deleted.length === 0) {
      return Response.json(
        { error: "Annotation not found." },
        { status: 404 }
      );
    }

    return Response.json(
      { ok: true },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (error) {
    return respondWithError(
      error,
      "Failed to delete reviewer annotation."
    );
  }
}
