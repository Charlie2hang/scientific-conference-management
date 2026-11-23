
"use client";

import {
  createContext,
  useContext,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type FinalDecision = "ACCEPT" | "REJECT";

type ExistingDecision = {
  decision: FinalDecision;
  feedbackToAuthor: string;
  confidentialNotes: string | null;
  decidedAt: string;
};

type DecisionResponse = {
  ok?: boolean;
  error?: string;
  decision?: FinalDecision;
  paperStatus?: string;
};

type ChairDecisionFormProps = {
  submissionId: string;
  canDecide: boolean;
  existingDecision: ExistingDecision | null;
  children: ReactNode;
};

const MAX_FEEDBACK_LENGTH = 6000;

const OfficialFeedbackContext = createContext<{
  draft: string;
  applyDraft: (text: string) => void;
} | null>(null);

export function AddToOfficialFeedback({ feedback }: { feedback: string }) {
  const editor = useContext(OfficialFeedbackContext);
  if (!editor) return null;

  const nextDraft = editor.draft ? `${editor.draft}\n\n${feedback}` : feedback;
  const tooLong = nextDraft.length > MAX_FEEDBACK_LENGTH;

  return (
    <div className="mt-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={tooLong}
        onClick={() => editor.applyDraft(nextDraft)}
      >
        Add to official feedback
      </Button>
      {tooLong && (
        <p className="mt-1 text-xs text-gray-600">
          Adding this comment would exceed 6,000 characters. Edit the official
          feedback or copy a shorter excerpt.
        </p>
      )}
    </div>
  );
}

export default function ChairDecisionForm({
  submissionId,
  canDecide,
  existingDecision,
  children,
}: ChairDecisionFormProps) {
  const router = useRouter();
  const feedbackInput = useRef<HTMLTextAreaElement>(null);

  const [decision, setDecision] =
    useState<FinalDecision>("ACCEPT");

  const [feedbackToAuthor, setFeedbackToAuthor] =
    useState("");

  const [confidentialNotes, setConfidentialNotes] =
    useState("");

  const [confirmed, setConfirmed] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  function updateFeedback(text: string) {
    setFeedbackToAuthor(text);
    setConfirmed(false);
    setError("");
  }

  function applyDraft(text: string) {
    updateFeedback(text);
    feedbackInput.current?.focus();
  }

  // The API independently checks Chair permissions,
  // paper status, and all formal Reviews.
  const canEdit = canDecide && !existingDecision && !submitted && !submitting;
  const canFinalize =
    canEdit &&
    confirmed &&
    feedbackToAuthor.trim().length > 0 &&
    feedbackToAuthor.length <= MAX_FEEDBACK_LENGTH &&
    confidentialNotes.length <= 6000;

  // Open the shadcn/ui confirmation dialog.
  function handleFormSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (canFinalize) {
      setError("");
      setDialogOpen(true);
    }
  }

  // Permanently save the Chair Decision.
  async function finalizeDecision() {
    if (!canFinalize) {
      return;
    }

    setSubmitting(true);
    setError("");
    setSuccess("");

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

      let result: DecisionResponse;

      try {
        result =
          (await response.json()) as DecisionResponse;
      } catch {
        throw new Error(
          `Unexpected server response: HTTP ${response.status}`
        );
      }

      if (!response.ok) {
        throw new Error(
          result.error ||
            `Decision failed: HTTP ${response.status}`
        );
      }

      const expectedStatus =
        decision === "ACCEPT"
          ? "ACCEPTED"
          : "REJECTED";

      if (
        result.ok !== true ||
        result.decision !== decision ||
        result.paperStatus !== expectedStatus
      ) {
        throw new Error(
          "Unexpected response. Refresh the page to check whether the decision was saved."
        );
      }

      setSubmitted(true);
      setDialogOpen(false);

      setSuccess(
        `Final decision saved: ${expectedStatus}. This decision is now locked.`
      );

      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Failed to save final decision."
      );
    } finally {
      setSubmitting(false);
    }
  }

  const decisionPanel = existingDecision ? (
      <section className="rounded-lg border border-gray-200 bg-white p-6 text-gray-900">
        <h2 className="text-xl font-bold">
          Final Chair Decision
        </h2>

        <p className="mt-2 text-sm text-gray-600">
          A final decision has already been recorded.
          It cannot be modified through this form.
        </p>

        <div className="mt-5 space-y-4 text-sm">
          <p>
            <strong>Decision:</strong>{" "}
            {existingDecision.decision === "ACCEPT"
              ? "ACCEPTED"
              : "REJECTED"}
          </p>

          <p>
            <strong>Decided at:</strong>{" "}
            {new Date(
              existingDecision.decidedAt
            ).toLocaleString("en-CA", {
              timeZone: "America/Toronto",
            })}
          </p>

          <div>
            <p className="font-semibold">
              Official Feedback to Author
            </p>

            <p className="mt-2 whitespace-pre-wrap rounded-md border bg-gray-50 p-4">
              {existingDecision.feedbackToAuthor}
            </p>
          </div>

          <div>
            <p className="font-semibold">
              Confidential Chair Notes
            </p>

            <p className="mt-2 whitespace-pre-wrap rounded-md border bg-gray-50 p-4">
              {existingDecision.confidentialNotes ||
                "No confidential notes."}
            </p>

            <p className="mt-2 text-xs text-gray-500">
              Chair-only information. Do not disclose
              these notes to the Author.
            </p>
          </div>
        </div>
      </section>
  ) : (
    <section className="rounded-lg border border-gray-200 bg-white p-6 text-gray-900">
      <h2 className="text-xl font-bold">
        Make Final Chair Decision
      </h2>

      <p className="mt-2 text-sm text-gray-600">
        All assigned Reviewers must complete their
        formal Reviews before the Chair can make
        a final decision.
      </p>

      {!canDecide ? (
        <p className="mt-5 rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          This paper is not yet ready for a final
          decision. Check the submitted Reviews
          and the review progress above.
        </p>
      ) : (
        <div className="mt-5 rounded-md border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
          All assigned Reviewers have completed
          their Reviews. You may now make the final
          decision. This action is permanent.
        </div>
      )}

      <form
        onSubmit={handleFormSubmit}
        className="mt-6 space-y-6"
      >
        <fieldset
          disabled={!canEdit}
          className="space-y-6"
        >
          {/* Final Decision */}
          <div>
            <label
              htmlFor="chair-final-decision"
              className="block text-sm font-semibold"
            >
              Final Decision *
            </label>

            <select
              id="chair-final-decision"
              value={decision}
              onChange={(event) => {
                setDecision(
                  event.target.value as FinalDecision
                );
                setConfirmed(false);
                setError("");
              }}
              className="mt-2 w-full max-w-sm rounded-md border border-gray-300 bg-white p-3 text-sm"
            >
              <option value="ACCEPT">
                Accept Paper
              </option>

              <option value="REJECT">
                Reject Paper
              </option>
            </select>
          </div>

          {/* Official Feedback */}
          <div>
            <label
              htmlFor="chair-feedback-to-author"
              className="block text-sm font-semibold"
            >
              Official Feedback to Author *
            </label>

            <p className="mt-1 text-xs text-gray-500">
              This is the feedback the Author will
              receive. Do not include Reviewer
              identities or confidential information.
            </p>

            <textarea
              id="chair-feedback-to-author"
              ref={feedbackInput}
              required
              rows={5}
              maxLength={MAX_FEEDBACK_LENGTH}
              value={feedbackToAuthor}
              onChange={(event) => updateFeedback(event.target.value)}
              placeholder="Write the official feedback to the Author..."
              className="mt-2 w-full rounded-md border border-gray-300 p-3 text-sm"
            />
          </div>

          {/* Confidential Notes */}
          <div>
            <label
              htmlFor="chair-confidential-notes"
              className="block text-sm font-semibold"
            >
              Confidential Chair Notes (optional)
            </label>

            <p className="mt-1 text-xs text-gray-500">
              Internal notes visible only to
              authorized Chair accounts.
            </p>

            <textarea
              id="chair-confidential-notes"
              rows={4}
              maxLength={6000}
              value={confidentialNotes}
              onChange={(event) => {
                setConfidentialNotes(
                  event.target.value
                );
                setConfirmed(false);
                setError("");
              }}
              placeholder="Optional private notes..."
              className="mt-2 w-full rounded-md border border-gray-300 p-3 text-sm"
            />
          </div>

          {/* Confirmation Checkbox */}
          <label className="flex items-start gap-3 rounded-md border border-gray-200 p-3 text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) =>
                setConfirmed(event.target.checked)
              }
              className="mt-1 size-4"
            />

            <span>
              I confirm that I have reviewed all
              submitted Reviews and understand that
              this final decision cannot be changed.
            </span>
          </label>

          <Button
            type="submit"
            disabled={!canFinalize}
            className="bg-blue-700 px-6 text-white hover:bg-blue-800"
          >
            Confirm Final Decision
          </Button>
        </fieldset>
      </form>

      {/* Success */}
      {success && (
        <p
          role="status"
          className="mt-4 rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800"
        >
          {success}
        </p>
      )}

      {/* Error */}
      {error && !dialogOpen && (
        <p
          role="alert"
          className="mt-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}

      {/* shadcn/ui Confirmation Dialog */}
      <AlertDialog
        open={dialogOpen}
        onOpenChange={(nextOpen) => {
          if (!submitting) {
            setDialogOpen(nextOpen);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Finalize{" "}
              {decision === "ACCEPT"
                ? "ACCEPT"
                : "REJECT"}{" "}
              for this paper?
            </AlertDialogTitle>

            <AlertDialogDescription>
              All assigned Reviewer reports have
              been considered. This decision will
              be permanently saved and the paper
              will become{" "}
              {decision === "ACCEPT"
                ? "ACCEPTED"
                : "REJECTED"}
              . You cannot change it through
              this form.
            </AlertDialogDescription>
          </AlertDialogHeader>

          {error && (
            <p
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700"
            >
              {error}
            </p>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={submitting}
            >
              Cancel
            </AlertDialogCancel>

            <Button
              type="button"
              variant={
                decision === "REJECT"
                  ? "destructive"
                  : "default"
              }
              disabled={submitting}
              onClick={() =>
                void finalizeDecision()
              }
            >
              {submitting
                ? "Saving Final Decision..."
                : `Yes, Finalize ${decision}`}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );

  return (
    <>
      <OfficialFeedbackContext.Provider
        value={canEdit ? { draft: feedbackToAuthor, applyDraft } : null}
      >
        <div className="mt-8 space-y-6">{children}</div>
      </OfficialFeedbackContext.Provider>
      <div className="mt-8" id="chair-decision-form">
        {decisionPanel}
      </div>
    </>
  );
}
