
"use client";

import { useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";

type PdfReport = {
  sizeBytes: number;
  pageCount: number;
  metadataAuthor: string | null;
  metadataCreator: string | null;
  warnings: string[];
};

type ApiResult = {
  ok?: boolean;
  error?: string;
  report?: PdfReport;
};

export default function PdfUpload({
  submissionId,
}: {
  submissionId: string;
}) {
  const router = useRouter();

  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<PdfReport | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uploaded, setUploaded] = useState(false);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    setFile(event.target.files?.[0] ?? null);
    setReport(null);
    setConfirmed(false);
    setError("");
  }

  async function sendFile(action: "check" | "upload") {
    if (!file) return;

    setBusy(true);
    setError("");

    const formData = new FormData();
    formData.set("file", file);
    formData.set("action", action);

    if (action === "upload") {
      formData.set("anonymityConfirmed", String(confirmed));
    }

    try {
      const response = await fetch(
        `/api/submissions/${submissionId}/pdf`,
        {
          method: "POST",
          body: formData,
          credentials: "same-origin",
        }
      );

      const result: ApiResult = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Request failed.");
      }

      if (action === "check") {
        if (!result.report) {
          throw new Error("Missing PDF validation report.");
        }

        setReport(result.report);
      } else {
        setUploaded(true);
        router.refresh();
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Unexpected error."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-8 rounded-lg border border-gray-200 p-6">
      <h2 className="text-xl font-semibold">Upload Anonymous PDF</h2>

      <p className="mt-2 text-sm text-gray-600">
        Check your PDF before uploading it to private cloud storage.
      </p>

      {uploaded ? (
        <p role="status" className="mt-4 text-green-700">
          PDF uploaded successfully!
        </p>
      ) : (
        <div className="mt-5 space-y-5">
          <input
            type="file"
            accept=".pdf,application/pdf"
            onChange={handleFileChange}
            disabled={busy}
            className="block w-full text-sm"
          />

          <button
            type="button"
            disabled={!file || busy}
            onClick={() => void sendFile("check")}
            className="rounded-md border border-gray-300 px-4 py-2 disabled:opacity-50"
          >
            {busy ? "Processing..." : "Check PDF"}
          </button>

          {report && (
            <div className="space-y-3 rounded-md bg-gray-50 p-4 text-sm">
              <p><strong>Pages:</strong> {report.pageCount}</p>
              <p>
                <strong>Size:</strong>{" "}
                {(report.sizeBytes / 1024 / 1024).toFixed(2)} MB
              </p>
              <p>
                <strong>PDF Author metadata:</strong>{" "}
                {report.metadataAuthor || "None"}
              </p>
              <p>
                <strong>PDF Creator metadata:</strong>{" "}
                {report.metadataCreator || "None"}
              </p>

              {report.warnings.length > 0 && (
                <div className="rounded-md border border-amber-300 p-3">
                  <p className="font-semibold">Anonymity warnings</p>
                  <ul className="mt-2 list-disc pl-5">
                    {report.warnings.map((warning, index) => (
                      <li key={index}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}

              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(event) =>
                    setConfirmed(event.target.checked)
                  }
                  className="mt-1"
                />
                <span>
                  I have reviewed the PDF and confirm that it does
                  not reveal author identities.
                </span>
              </label>

              <button
                type="button"
                disabled={!confirmed || busy}
                onClick={() => void sendFile("upload")}
                className="rounded-md bg-blue-700 px-5 py-2 font-medium text-white disabled:opacity-50"
              >
                {busy ? "Uploading..." : "Upload PDF to S3"}
              </button>
            </div>
          )}

          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
