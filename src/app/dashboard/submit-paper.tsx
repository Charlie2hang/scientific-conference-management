
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type SubmitResponse = {
  ok?: boolean;
  status?: string;
  error?: string;
};

export default function SubmitPaper({
  submissionId,
  canSubmit,
}: {
  submissionId: string;
  canSubmit: boolean;
}) {
  const router = useRouter();

  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit() {
    if (!canSubmit || !confirmed || busy || submitted) {
      return;
    }

    setBusy(true);
    setError("");

    try {
      const response = await fetch(
        `/api/submissions/${submissionId}/submit`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({}),
        }
      );

      const result =
        (await response.json()) as SubmitResponse;

      if (!response.ok) {
        throw new Error(
          result.error || "Failed to submit paper."
        );
      }

      if (!result.ok || result.status !== "SUBMITTED") {
        throw new Error("Unexpected submission response.");
      }

      setSubmitted(true);

      // Return to the Dashboard after successful submission.
      router.replace("/dashboard");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "An unexpected error occurred."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-8 rounded-lg border border-blue-200 bg-blue-50 p-6">
      <h2 className="text-xl font-semibold text-gray-900">
        Formal Submission
      </h2>

      <p className="mt-2 text-sm text-gray-700">
        Submit your completed paper for conference review.
      </p>

      {!canSubmit && (
        <div
          role="status"
          className="mt-4 rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
        >
          Your paper is not ready for submission.

          Please save a non-empty title, abstract, and
          keywords, and upload a validated anonymous PDF.

          Remember to click Save Changes after editing
          your paper information.
        </div>
      )}

      <div className="mt-5 rounded-md border border-blue-200 bg-white p-4">
        <p className="text-sm font-semibold text-gray-900">
          Before submitting:
        </p>

        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-gray-700">
          <li>All paper information has been saved.</li>
          <li>The uploaded PDF is the correct version.</li>
          <li>The PDF does not reveal author identities.</li>
          <li>
            The paper will become read-only for normal
            draft editing after submission.
          </li>
        </ul>
      </div>

      <label className="mt-5 flex items-start gap-3 text-sm text-gray-800">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={!canSubmit || busy || submitted}
          onChange={(event) =>
            setConfirmed(event.target.checked)
          }
          className="mt-1"
        />

        <span>
          I confirm that my paper information is complete,
          my PDF is anonymized, and I am ready to formally
          submit this paper for review.
        </span>
      </label>

      {error && (
        <p role="alert" className="mt-4 text-sm text-red-700">
          {error}
        </p>
      )}

      {submitted && (
        <p role="status" className="mt-4 text-sm text-green-700">
          Paper submitted successfully. Returning to Dashboard...
        </p>
      )}

      <button
        type="button"
        onClick={() => void handleSubmit()}
        disabled={
          !canSubmit ||
          !confirmed ||
          busy ||
          submitted
        }
        className="mt-5 rounded-md bg-blue-700 px-6 py-3 font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy
          ? "Submitting..."
          : submitted
            ? "Submitted"
            : "Submit Paper"}
      </button>

      <p className="mt-3 text-xs text-gray-600">
        This is a formal submission, not a draft save.
        Revision handling will be implemented separately.
      </p>
    </section>
  );
}
