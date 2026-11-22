
"use client";

import {
  useState,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";

type FinalDecision = "ACCEPT" | "REJECT";

type SavedChairDecision = {
  decision: FinalDecision;
  feedbackToAuthor: string;
  confidentialNotes: string;
  decidedAt: string;
};

type DecisionApiResponse = {
  ok?: boolean;
  decisionId?: string;
  decision?: FinalDecision;
  paperStatus?: string;
  decidedAt?: string;
  error?: string;
};

type Props = {
  submissionId: string;
  canDecide: boolean;
  existingDecision: SavedChairDecision | null;
};

export default function ChairDecisionForm({
  submissionId,
  canDecide,
  existingDecision,
}: Props) {
  const router = useRouter();

  const [decision, setDecision] =
    useState<FinalDecision | "">("");

  const [feedbackToAuthor, setFeedbackToAuthor] =
    useState("");

  const [confidentialNotes, setConfidentialNotes] =
    useState("");

  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const [locallySaved, setLocallySaved] =
    useState<SavedChairDecision | null>(null);

  const savedDecision =
    existingDecision ?? locallySaved;

  const validForm =
    decision !== "" &&
    feedbackToAuthor.trim().length > 0 &&
    feedbackToAuthor.length <= 6000 &&
    confidentialNotes.length <= 6000 &&
    confirmed;

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (
        !canDecide ||
        !validForm ||
        saving ||
        savedDecision
    ) {
    return;
    }

    // Explicit confirmation before an irreversible decision.
    const accepted = window.confirm(
      `Finalize ${decision} for this paper?\n\n` +
      "This decision will be saved permanently " +
      "and cannot be changed through this form."
    );

    if (!accepted) {
      return;
    }

    setSaving(true);
    setError("");

    try {
      const response = await fetch(
        `/api/chair/submissions/${submissionId}/decision`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            decision,
            feedbackToAuthor: feedbackToAuthor.trim(),
            confidentialNotes: confidentialNotes.trim(),
          }),
        }
      );

      let data: DecisionApiResponse;

      try {
        data =
          (await response.json()) as DecisionApiResponse;
      } catch {
        throw new Error(
          `Unexpected server response: HTTP ${response.status}`
        );
      }

      if (!response.ok) {
        throw new Error(
          data.error ??
            `Failed to save decision: HTTP ${response.status}`
        );
      }

      if (
        data.ok !== true ||
        data.decision !== decision ||
        !data.decidedAt
      ) {
        throw new Error(
          "Server did not confirm the final decision."
        );
      }

      // Prevent any further submission immediately.
      setLocallySaved({
        decision: data.decision,
        feedbackToAuthor: feedbackToAuthor.trim(),
        confidentialNotes: confidentialNotes.trim(),
        decidedAt: data.decidedAt,
      });

      // Reload the Server Component with
      // the updated paper and decision data.
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Failed to save Chair Decision."
      );
    } finally {
      setSaving(false);
    }
  }

  // ----------------------------------------------
  // A decision has already been recorded.
  // ----------------------------------------------

  if (savedDecision) {
    return (
      <section
        id="chair-decision-form"
        className="rounded-lg border bg-white p-6 text-gray-900"
      >
        <h2 className="text-xl font-bold">
          Final Chair Decision
        </h2>

        <div className="mt-4 rounded-md border border-gray-200 bg-gray-50 p-4">
          <p className="text-sm text-gray-600">
            Official Decision
          </p>

          <p className="mt-2 text-2xl font-bold">
            {savedDecision.decision === "ACCEPT"
              ? "ACCEPTED"
              : "REJECTED"}
          </p>

          <p className="mt-2 text-xs text-gray-600">
            Decided:{" "}
            {new Date(
              savedDecision.decidedAt
            ).toLocaleString("en-CA", {
              timeZone: "America/Toronto",
            })}
          </p>
        </div>

        <div className="mt-5">
          <h3 className="text-sm font-semibold">
            Official Feedback to Author
          </h3>

          <p className="mt-2 whitespace-pre-wrap rounded-md border p-4 text-sm">
            {savedDecision.feedbackToAuthor}
          </p>
        </div>

        <div className="mt-5">
          <h3 className="text-sm font-semibold">
            Confidential Chair Notes
          </h3>

          <p className="mt-2 whitespace-pre-wrap rounded-md border p-4 text-sm">
            {savedDecision.confidentialNotes ||
              "No confidential notes."}
          </p>

          <p className="mt-2 text-xs text-gray-500">
            Chair-only information. Never expose
            these notes to Authors.
          </p>
        </div>

        <p className="mt-5 text-sm text-gray-600">
          This final decision has been recorded.
          It cannot be submitted again.
        </p>
      </section>
    );
  }

  // ----------------------------------------------
  // Paper is not ready for a decision.
  // ----------------------------------------------

  if (!canDecide) {
    return (
      <section
        id="chair-decision-form"
        className="rounded-lg border bg-white p-6"
      >
        <h2 className="text-xl font-bold">
          Final Chair Decision
        </h2>

        <p className="mt-3 text-sm text-gray-600">
          A final decision is not currently available.
          Both assigned Reviewers must submit their
          reviews before the Chair can decide.
        </p>
      </section>
    );
  }

  // ----------------------------------------------
  // Editable Chair Decision form.
  // ----------------------------------------------

  return (
    <section
      id="chair-decision-form"
      className="scroll-mt-6 rounded-lg border bg-white p-6 text-gray-900"
    >
      <h2 className="text-xl font-bold">
        Make Final Chair Decision
      </h2>

      <p className="mt-2 text-sm text-gray-600">
        Both assigned Reviewers have completed their
        reviews. Evaluate their recommendations
        independently and make the final decision.
      </p>

      <div className="mt-5 rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
        This action is final. Once confirmed,
        the paper will become ACCEPTED or REJECTED
        and the decision cannot be changed here.
      </div>

      <form
        onSubmit={handleSubmit}
        className="mt-6 space-y-6"
      >
        {/* Accept / Reject */}
        <div>
          <label
            htmlFor="final-decision"
            className="block text-sm font-semibold"
          >
            Final Decision *
          </label>

          <select
            id="final-decision"
            value={decision}
            required
            disabled={saving}
            onChange={(event) => {
              setDecision(
                event.target.value as
                  | FinalDecision
                  | ""
              );
              setConfirmed(false);
              setError("");
            }}
            className="mt-2 w-full rounded-md border border-gray-300 bg-white p-3 text-sm md:max-w-sm"
          >
            <option value="">
              Select a final decision
            </option>

            <option value="ACCEPT">
              Accept Paper
            </option>

            <option value="REJECT">
              Reject Paper
            </option>
          </select>
        </div>

        {/* Feedback released to the Author */}
        <div>
          <label
            htmlFor="chair-feedback"
            className="block text-sm font-semibold"
          >
            Official Feedback to Author *
          </label>

          <p className="mt-1 text-xs text-gray-500">
            This feedback is intended for the Author.
            Do not include confidential reviewer
            identities or private Chair discussions.
          </p>

          <textarea
            id="chair-feedback"
            value={feedbackToAuthor}
            onChange={(event) => {
              setFeedbackToAuthor(event.target.value);
              setConfirmed(false);
              setError("");
            }}
            disabled={saving}
            required
            maxLength={6000}
            rows={5}
            placeholder="Explain the final decision to the Author..."
            className="mt-2 w-full rounded-md border border-gray-300 p-3 text-sm"
          />
        </div>

        {/* Chair-only notes */}
        <div>
          <label
            htmlFor="chair-confidential-notes"
            className="block text-sm font-semibold"
          >
            Confidential Chair Notes (optional)
          </label>

          <p className="mt-1 text-xs text-gray-500">
            Internal notes visible only to authorized
            Chair accounts.
          </p>

          <textarea
            id="chair-confidential-notes"
            value={confidentialNotes}
            onChange={(event) => {
              setConfidentialNotes(event.target.value);
              setConfirmed(false);
              setError("");
            }}
            disabled={saving}
            maxLength={6000}
            rows={4}
            placeholder="Optional internal decision notes..."
            className="mt-2 w-full rounded-md border border-gray-300 p-3 text-sm"
          />
        </div>

        {/* Explicit confirmation */}
        <label className="flex items-start gap-3 rounded-md border p-4 text-sm">
          <input
            type="checkbox"
            checked={confirmed}
            disabled={saving}
            onChange={(event) =>
              setConfirmed(event.target.checked)
            }
            className="mt-1"
          />

          <span>
            I confirm that I have reviewed both
            submitted Reviews and understand this
            final decision cannot be changed
            through the application.
          </span>
        </label>

        <button
          type="submit"
          disabled={!validForm || saving}
          className="rounded-md bg-blue-700 px-6 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving
            ? "Saving Final Decision..."
            : "Confirm Final Decision"}
        </button>

        {error && (
          <p
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
          </p>
        )}
      </form>
    </section>
  );
}
