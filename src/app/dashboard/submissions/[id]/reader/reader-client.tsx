
"use client";

import dynamic from "next/dynamic";

// Load the PDF viewer only in the browser.
const PdfViewer = dynamic(
  () => import("./pdf-viewer"),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-lg border bg-white p-8 text-gray-600">
        Loading PDF viewer...
      </div>
    ),
  }
);

export default function ReaderClient({
  submissionId,
  readOnly,
}: {
  submissionId: string;
  readOnly: boolean;
}) {
  return (
    <PdfViewer
      submissionId={submissionId}
      readOnly={readOnly}
    />
  );
}
