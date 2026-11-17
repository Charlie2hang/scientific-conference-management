
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  PutObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { submissions } from "@/db/submission-schema";
import { paperFiles } from "@/db/paper-file-schema";
import { MAX_PDF_SIZE, validatePdf } from "@/lib/pdf/validate";
import { s3, s3Bucket } from "@/lib/s3";



export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  // Reject requests from other origins.
  const expectedOrigin = new URL(
    process.env.BETTER_AUTH_URL ?? "http://localhost:3000"
  ).origin;

  if (request.headers.get("origin") !== expectedOrigin) {
    return Response.json({ error: "Invalid origin." }, { status: 403 });
  }

  // 1. Authenticate the user.
  const session = await auth.api.getSession({
    headers: request.headers,
  });

  if (!session) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }

  if (session.user.role !== "AUTHOR") {
    return Response.json({ error: "Forbidden." }, { status: 403 });
  }

  // 2. Validate submission ID and ownership.
  const { id } = await context.params;

  const uuidPattern =
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

  if (!uuidPattern.test(id)) {
    return Response.json({ error: "Not found." }, { status: 404 });
  }

  const [paper] = await db
    .select({
      id: submissions.id,
      currentVersion: submissions.currentVersion,
    })
    .from(submissions)
    .where(
      and(
        eq(submissions.id, id),
        eq(submissions.authorId, session.user.id),
        eq(submissions.status, "DRAFT")
      )
    )
    .limit(1);

  if (!paper) {
    return Response.json({ error: "Not found." }, { status: 404 });
  }

  if (paper.currentVersion !== 0) {
    return Response.json(
      { error: "This draft already has a PDF uploaded." },
      { status: 409 }
    );
  }

  // 3. Check upload size before parsing.
  const contentLength = Number(
    request.headers.get("content-length") ?? "0"
  );

  if (contentLength > MAX_PDF_SIZE + 1024 * 1024) {
    return Response.json(
      { error: "Request is too large." },
      { status: 413 }
    );
  }

  let formData: FormData;

  try {
    formData = await request.formData();
  } catch {
    return Response.json(
      { error: "Invalid upload request." },
      { status: 400 }
    );
  }

  const action = formData.get("action");
  const file = formData.get("file");

  if (action !== "check" && action !== "upload") {
    return Response.json({ error: "Invalid action." }, { status: 400 });
  }

  if (!(file instanceof File) || file.size > MAX_PDF_SIZE) {
    return Response.json(
      { error: "Choose a PDF smaller than 15 MB." },
      { status: 400 }
    );
  }

  // 4. Validate and parse PDF.
  const buffer = Buffer.from(await file.arrayBuffer());
  const result = await validatePdf(buffer);

  if (!result.valid) {
    return Response.json(
      { error: result.reason },
      { status: 400 }
    );
  }

  const report = {
    sizeBytes: result.sizeBytes,
    pageCount: result.pageCount,
    metadataAuthor: result.metadataAuthor,
    metadataCreator: result.metadataCreator,
    warnings: result.warnings,
  };

  // Checking a PDF does not upload or save anything.
  if (action === "check") {
    return Response.json({ ok: true, report });
  }

  // 5. Explicit author confirmation.
  if (formData.get("anonymityConfirmed") !== "true") {
    return Response.json(
      { error: "Please confirm that the PDF is anonymized." },
      { status: 400 }
    );
  }

  const storageKey = `papers/${id}/v1/${randomUUID()}.pdf`;
  let uploaded = false;

  try {
    // 6. Upload bytes to private S3 storage.
    await s3.send(
      new PutObjectCommand({
        Bucket: s3Bucket,
        Key: storageKey,
        Body: buffer,
        ContentType: "application/pdf",
        IfNoneMatch: "*",
      })
    );

    uploaded = true;

    // 7. Save metadata and update version atomically in PostgreSQL.
    await db.transaction(async (tx) => {
      const updated = await tx
        .update(submissions)
        .set({
          currentVersion: 1,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(submissions.id, id),
            eq(submissions.authorId, session.user.id),
            eq(submissions.status, "DRAFT"),
            eq(submissions.currentVersion, 0)
          )
        )
        .returning({ id: submissions.id });

      if (updated.length === 0) {
        throw new Error("UPLOAD_CONFLICT");
      }

      await tx.insert(paperFiles).values({
        submissionId: id,
        version: 1,
        storageKey,
        originalFilename: file.name.slice(0, 255),
        sizeBytes: result.sizeBytes,
        mimeType: "application/pdf",
        pageCount: result.pageCount,
        hasSelectableText: true,
        metadataAuthor: result.metadataAuthor,
        metadataCreator: result.metadataCreator,
        metadataProducer: result.metadataProducer,
        anonymityConfirmed: true,
      });
    });

    return Response.json({
      ok: true,
      version: 1,
      report,
    });
  } catch (error) {
    // 8. Remove S3 object if database recording failed.
    if (uploaded) {
      try {
        await s3.send(
          new DeleteObjectCommand({
            Bucket: s3Bucket,
            Key: storageKey,
          })
        );
      } catch (cleanupError) {
        console.error("S3 cleanup failed:", storageKey, cleanupError);
      }
    }

    if (error instanceof Error && error.message === "UPLOAD_CONFLICT") {
      return Response.json(
        { error: "The PDF was already uploaded." },
        { status: 409 }
      );
    }

    console.error("PDF upload failed:", error);

    return Response.json(
      { error: "Upload failed. Please try again." },
      { status: 500 }
    );
  }
}
