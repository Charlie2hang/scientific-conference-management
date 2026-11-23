
"use client";

import dynamic from "next/dynamic";
import { useState } from "react";

import ReviewForm from "./review-form";

const PdfViewer = dynamic(
  () => import("./pdf-viewer"),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-lg border bg-white p-8 text-gray-600">
        Loading Reviewer PDF Reader...
      </div>
    ),
  }
);

export default function ReaderClient({
  assignmentId,
  readOnly,
}: {
  assignmentId: string;
  readOnly: boolean;
}) {
  const [submitted, setSubmitted] = useState(false);

  return (
    <>
      <div className="mt-6">
        <PdfViewer
          assignmentId={assignmentId}
          readOnly={readOnly || submitted}
        />
      </div>
      <div className="mt-8">
        <ReviewForm
          assignmentId={assignmentId}
          onSubmitted={() => setSubmitted(true)}
        />
      </div>
    </>
  );
}
