
import { and, eq } from "drizzle-orm";
import { GetObjectCommand } from "@aws-sdk/client-s3";

import { auth } from "@/lib/auth";
import { db } from "@/db";
import { submissions } from "@/db/submission-schema";
import { paperFiles } from "@/db/paper-file-schema";
import { s3, s3Bucket } from "@/lib/s3";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  // 1. Check login session
  const session = await auth.api.getSession({
    headers: request.headers,
  });

  if (!session) {
    return Response.json(
      { error: "Unauthorized." },
      { status: 401 }
    );
  }

  // 2. Only Authors for now
  if (session.user.role !== "AUTHOR") {
    return Response.json(
      { error: "Forbidden." },
      { status: 403 }
    );
  }

  const { id } = await context.params;

  const uuidPattern =
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

  if (!uuidPattern.test(id)) {
    return Response.json(
      { error: "PDF not found." },
      { status: 404 }
    );
  }

  // 3. Check that the PDF belongs to this Author
  const [file] = await db
    .select({
      storageKey: paperFiles.storageKey,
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
        eq(paperFiles.version, submissions.currentVersion)
      )
    )
    .limit(1);

  if (!file) {
    return Response.json(
      { error: "PDF not found." },
      { status: 404 }
    );
  }

  try {
    // 4. Retrieve PDF from private S3 storage
    const result = await s3.send(
      new GetObjectCommand({
        Bucket: s3Bucket,
        Key: file.storageKey,
      })
    );

    if (!result.Body) {
      throw new Error("S3 returned no file content.");
    }

    const downloaded = await result.Body.transformToByteArray();

    // Create an ArrayBuffer for the HTTP response
    const pdfBytes = new Uint8Array(downloaded.length);
    pdfBytes.set(downloaded);

    // 5. Display PDF in the browser
    return new Response(pdfBytes.buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="paper.pdf"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Failed to retrieve PDF from S3:", error);

    return Response.json(
      { error: "PDF is temporarily unavailable." },
      { status: 502 }
    );
  }
}
