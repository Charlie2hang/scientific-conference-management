
"use client";

import dynamic from "next/dynamic";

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
}: {
  assignmentId: string;
}) {
  return <PdfViewer assignmentId={assignmentId} />;
}
