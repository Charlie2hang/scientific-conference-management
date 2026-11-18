
import { connection } from "next/server";
import { and, desc, eq } from "drizzle-orm";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { submissions } from "@/db/submission-schema";
import { paperFiles } from "@/db/paper-file-schema";
import {
  annotations,
  type PdfHighlightRect,
} from "@/db/annotation-schema";

type RouteContext = {
  params: Promise<{ id: string }>;
};

type AuthorFileAccess = {
  userId: string;
  paperFileId: string;
  pageCount: number;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function isValidUUID(value: string): boolean {
  return UUID_PATTERN.test(value);
}

// Prevent cross-origin state-changing requests.
function hasValidOrigin(request: Request): boolean {
  const expectedOrigin = new URL(
    process.env.BETTER_AUTH_URL ?? "http://localhost:3000"
  ).origin;

  return request.headers.get("origin") === expectedOrigin;
}

// Check the current user and the ownership of the PDF.
async function authorizeAuthorDraft(
  request: Request,
  context: RouteContext
): Promise<AuthorFileAccess | Response> {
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

  const { id } = await context.params;

  if (!isValidUUID(id)) {
    return Response.json(
      { error: "Submission not found." },
      { status: 404 }
    );
  }

  const [file] = await db
    .select({
      paperFileId: paperFiles.id,
      pageCount: paperFiles.pageCount,
    })
    .from(paperFiles)
    .innerJoin(
      submissions,
      eq(paperFiles.submissionId, submissions.id)
    )
    
    .where(
      and(
        eq(submissions.id, id),
        eq(submissions.authorId, session.user.id),

        // Reading author-draft annotations is allowed
        // after formal submission.
        // Creating and deleting annotations still
        // requires the submission to be a DRAFT.
        request.method === "GET"
          ? undefined
          : eq(submissions.status, "DRAFT"),

        eq(paperFiles.version, submissions.currentVersion)
      )
    )

    .limit(1);

  if (!file) {
    return Response.json(
      { error: "Submission not found." },
      { status: 404 }
    );
  }

  return {
    userId: session.user.id,
    paperFileId: file.paperFileId,
    pageCount: file.pageCount,
  };
}

// Check highlight coordinates sent by the browser.
function isValidRect(value: unknown): value is PdfHighlightRect {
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

  if (![x, y, width, height].every(Number.isFinite)) {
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

type AnnotationInput = {
  pageNumber: number;
  selectedText: string;
  rects: PdfHighlightRect[];
  comment: string | null;
};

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
    !Number.isInteger(data.pageNumber) ||
    typeof data.pageNumber !== "number" ||
    data.pageNumber < 1 ||
    data.pageNumber > pageCount
  ) {
    return null;
  }

  if (typeof data.selectedText !== "string") {
    return null;
  }

  const selectedText = data.selectedText.trim();

  if (selectedText.length < 1 || selectedText.length > 4000) {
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
    rects: data.rects,
    comment: comment || null,
  };
}

// GET: Retrieve saved annotations.
export async function GET(
  request: Request,
  context: RouteContext
) {
  await connection();

  try {
    const access = await authorizeAuthorDraft(request, context);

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
          eq(annotations.paperFileId, access.paperFileId),
          eq(annotations.createdById, access.userId),
          eq(annotations.scope, "AUTHOR_DRAFT")
        )
      )
      .orderBy(desc(annotations.createdAt));

    return Response.json(
      { annotations: rows },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (error) {
    console.error("Failed to load annotations:", error);

    return Response.json(
      { error: "Failed to load annotations." },
      { status: 500 }
    );
  }
}

// POST: Save a new highlight and optional comment.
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
    const access = await authorizeAuthorDraft(request, context);

    if (access instanceof Response) {
      return access;
    }

    const contentLength = Number(
      request.headers.get("content-length") ?? "0"
    );

    if (contentLength > 32 * 1024) {
      return Response.json(
        { error: "Request is too large." },
        { status: 413 }
      );
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return Response.json(
        { error: "Invalid JSON." },
        { status: 400 }
      );
    }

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

    const [created] = await db
      .insert(annotations)
      .values({
        paperFileId: access.paperFileId,
        createdById: access.userId,
        scope: "AUTHOR_DRAFT",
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

    return Response.json(
      { annotation: created },
      { status: 201 }
    );
  } catch (error) {
    console.error("Failed to create annotation:", error);

    return Response.json(
      { error: "Failed to create annotation." },
      { status: 500 }
    );
  }
}

// DELETE: Remove an annotation created by this Author.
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
    const access = await authorizeAuthorDraft(request, context);

    if (access instanceof Response) {
      return access;
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return Response.json(
        { error: "Invalid JSON." },
        { status: 400 }
      );
    }

    if (
      typeof body !== "object" ||
      body === null ||
      !("annotationId" in body) ||
      typeof body.annotationId !== "string" ||
      !isValidUUID(body.annotationId)
    ) {
      return Response.json(
        { error: "Invalid annotation ID." },
        { status: 400 }
      );
    }

    const deleted = await db
      .delete(annotations)
      .where(
        and(
          eq(annotations.id, body.annotationId),
          eq(annotations.paperFileId, access.paperFileId),
          eq(annotations.createdById, access.userId),
          eq(annotations.scope, "AUTHOR_DRAFT")
        )
      )
      .returning({ id: annotations.id });

    if (deleted.length === 0) {
      return Response.json(
        { error: "Annotation not found." },
        { status: 404 }
      );
    }

    return Response.json({ ok: true });
  } catch (error) {
    console.error("Failed to delete annotation:", error);

    return Response.json(
      { error: "Failed to delete annotation." },
      { status: 500 }
    );
  }
}
