"use client";

import {
  useEffect,
  useState,
  type FormEvent,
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
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

type Recommendation = "" | "ACCEPT" | "REJECT";
type ReviewStatus = "NOT_STARTED" | "DRAFT" | "SUBMITTED";

type ReviewFormValues = {
  originalityScore: string;
  technicalQualityScore: string;
  clarityScore: string;
  overallComments: string;
  feedbackToAuthor: string;
  confidentialCommentsToChair: string;
  recommendation: Recommendation;
};

type SavedReview = {
  id: string;
  originalityScore: number | null;
  technicalQualityScore: number | null;
  clarityScore: number | null;
  overallComments: string;
  feedbackToAuthor: string;
  confidentialCommentsToChair: string;
  recommendation: "ACCEPT" | "REJECT" | null;
  status: "DRAFT" | "SUBMITTED";
  updatedAt: string;
  submittedAt?: string | null;
};

type ReviewApiResponse = {
  ok?: boolean;
  review?: SavedReview | null;
  assignmentStatus?: string;
  canEdit?: boolean;
  error?: string;
};

type SubmitApiResponse = {
  ok?: boolean;
  error?: string;
  reviewStatus?: string;
  assignmentStatus?: string;
  paperStatus?: string;
  submittedAt?: string;
};

const emptyForm: ReviewFormValues = {
  originalityScore: "",
  technicalQualityScore: "",
  clarityScore: "",
  overallComments: "",
  feedbackToAuthor: "",
  confidentialCommentsToChair: "",
  recommendation: "",
};

const scoreFields = [
  {
    key: "originalityScore",
    label: "Originality",
    description: "Novelty and contribution",
  },
  {
    key: "technicalQualityScore",
    label: "Technical Quality",
    description: "Methods and technical correctness",
  },
  {
    key: "clarityScore",
    label: "Clarity",
    description: "Organization and readability",
  },
] as const;

function scoreToString(value: number | null | undefined): string {
  return value == null ? "" : String(value);
}

function toFormValues(review: SavedReview | null): ReviewFormValues {
  if (!review) return { ...emptyForm };

  return {
    originalityScore: scoreToString(review.originalityScore),
    technicalQualityScore: scoreToString(review.technicalQualityScore),
    clarityScore: scoreToString(review.clarityScore),
    overallComments: review.overallComments,
    feedbackToAuthor: review.feedbackToAuthor,
    confidentialCommentsToChair: review.confidentialCommentsToChair,
    recommendation: review.recommendation ?? "",
  };
}

function parseScore(value: string): number | null {
  return value === "" ? null : Number(value);
}

async function readResponse<T extends { error?: string }>(
  response: Response
): Promise<T> {
  let data: T;

  try {
    data = (await response.json()) as T;
  } catch {
    throw new Error(
      `Unexpected server response: HTTP ${response.status}`
    );
  }

  if (!response.ok) {
    throw new Error(
      data.error || `Request failed: HTTP ${response.status}`
    );
  }

  return data;
}

export default function ReviewForm({
  assignmentId,
  onSubmitted,
}: {
  assignmentId: string;
  onSubmitted: () => void;
}) {
  const router = useRouter();
  const apiUrl = `/api/reviewer/assignments/${assignmentId}/review`;

  const [form, setForm] = useState<ReviewFormValues>(emptyForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [canEdit, setCanEdit] = useState(false);
  const [assignmentStatus, setAssignmentStatus] = useState("ASSIGNED");
  const [reviewStatus, setReviewStatus] =
    useState<ReviewStatus>("NOT_STARTED");
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  // Load only the current Reviewer's own saved Review.
  useEffect(() => {
    const controller = new AbortController();

    async function loadReview() {
      try {
        const response = await fetch(apiUrl, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });

        const data = await readResponse<ReviewApiResponse>(response);

        if (
          data.review === undefined ||
          typeof data.canEdit !== "boolean" ||
          typeof data.assignmentStatus !== "string"
        ) {
          throw new Error("Invalid Review API response.");
        }

        if (controller.signal.aborted) return;

        setForm(toFormValues(data.review));
        setCanEdit(data.canEdit);
        setAssignmentStatus(data.assignmentStatus);
        setReviewStatus(data.review?.status ?? "NOT_STARTED");
        setLastSaved(data.review?.updatedAt ?? null);
        setHasUnsavedChanges(false);
        setError("");
      } catch (caught) {
        if (controller.signal.aborted) return;
        setError(
          caught instanceof Error
            ? caught.message
            : "Failed to load Review."
        );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void loadReview();
    return () => controller.abort();
  }, [apiUrl]);

  // Mirrors the completeness rules of the POST /review/submit API.
  const validScore = (score: string) =>
    ["1", "2", "3", "4", "5"].includes(score);

  const completeForm =
    validScore(form.originalityScore) &&
    validScore(form.technicalQualityScore) &&
    validScore(form.clarityScore) &&
    form.overallComments.trim().length > 0 &&
    form.feedbackToAuthor.trim().length > 0 &&
    (form.recommendation === "ACCEPT" ||
      form.recommendation === "REJECT");

  const canSubmit =
    canEdit &&
    reviewStatus === "DRAFT" &&
    assignmentStatus === "IN_PROGRESS" &&
    completeForm &&
    !hasUnsavedChanges &&
    !loading &&
    !saving &&
    !submitting;

  function updateField<K extends keyof ReviewFormValues>(
    field: K,
    value: ReviewFormValues[K]
  ) {
    if (!canEdit || saving || submitting) return;

    setForm((previous) => ({ ...previous, [field]: value }));
    setHasUnsavedChanges(true);
    setSuccessMessage("");
    setError("");
  }

  // Save an incomplete or complete Draft Review; do not submit it.
  async function saveDraft() {
    if (!canEdit || loading || saving || submitting) return;

    setSaving(true);
    setError("");
    setSuccessMessage("");

    try {
      const response = await fetch(apiUrl, {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          originalityScore: parseScore(form.originalityScore),
          technicalQualityScore: parseScore(form.technicalQualityScore),
          clarityScore: parseScore(form.clarityScore),
          overallComments: form.overallComments,
          feedbackToAuthor: form.feedbackToAuthor,
          confidentialCommentsToChair:
            form.confidentialCommentsToChair,
          recommendation: form.recommendation || null,
        }),
      });

      const data = await readResponse<ReviewApiResponse>(response);

      if (!data.ok || !data.review) {
        throw new Error("Server did not confirm the saved Review.");
      }

      setForm(toFormValues(data.review));
      setReviewStatus(data.review.status);
      setAssignmentStatus(data.assignmentStatus ?? "IN_PROGRESS");
      setLastSaved(data.review.updatedAt);
      setHasUnsavedChanges(false);
      setSuccessMessage("Draft Review saved successfully.");
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Failed to save Draft Review."
      );
    } finally {
      setSaving(false);
    }
  }

  function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void saveDraft();
  }

  // Submit the SAVED Review; never submit unsaved form edits.
  async function submitFinalReview() {
    if (!canSubmit) return;

    setSubmitting(true);
    setError("");
    setSuccessMessage("");

    try {
      const response = await fetch(`${apiUrl}/submit`, {
        method: "POST",
        credentials: "same-origin",
      });

      const data = await readResponse<SubmitApiResponse>(response);

      if (
        data.ok !== true ||
        data.reviewStatus !== "SUBMITTED" ||
        data.assignmentStatus !== "COMPLETED"
      ) {
        throw new Error(
          "Unexpected submission response. Please refresh and check the Review status."
        );
      }

      setReviewStatus("SUBMITTED");
      onSubmitted();
      setAssignmentStatus("COMPLETED");
      setCanEdit(false);
      setHasUnsavedChanges(false);
      setConfirmOpen(false);
      if (data.submittedAt) setLastSaved(data.submittedAt);

      // Reviewer sees only the outcome of their own submission.
      // Conference-wide review progress is Chair-only information.
      setSuccessMessage(
        "Final Review submitted successfully. Your review and annotations are now locked and cannot be edited."
      );

      // The callback locks the PDF reader immediately; refresh page metadata.
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Failed to submit Final Review."
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <section id="review-form" className="rounded-lg border bg-white p-6">
        <h2 className="text-xl font-bold">My Review</h2>
        <p className="mt-3 text-sm text-gray-600">
          Loading your saved Review...
        </p>
      </section>
    );
  }

  if (error && reviewStatus === "NOT_STARTED" && !canEdit) {
    return (
      <section id="review-form" className="rounded-lg border bg-white p-6">
        <h2 className="text-xl font-bold">My Review</h2>
        <p role="alert" className="mt-3 text-sm text-red-700">
          {error}
        </p>
        <p className="mt-2 text-sm text-gray-500">
          Refresh the page to retry.
        </p>
      </section>
    );
  }

  return (
    <section
      id="review-form"
      className="scroll-mt-6 rounded-lg border bg-white p-6 text-gray-900"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold">My Review</h2>
          <p className="mt-2 text-sm text-gray-600">
            Evaluate this paper, save a Draft, and submit it when ready.
          </p>
        </div>
        <div className="space-y-1 text-right text-sm">
          <p><strong>Review:</strong> {reviewStatus}</p>
          <p className="text-gray-600">Assignment: {assignmentStatus}</p>
        </div>
      </div>

      {lastSaved && (
        <p className="mt-3 text-xs text-gray-500">
          {reviewStatus === "SUBMITTED" ? "Submitted / last updated" : "Last saved"}: {new Date(lastSaved).toLocaleString()}
        </p>
      )}

      <div className="mt-5 rounded-md border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
        You may save an incomplete Draft Review. The final submission requires
        all three scores, Overall Comments, Feedback to Author, and a
        Recommendation. The Chair makes the final paper decision.
      </div>

      {!canEdit && (
        <p className="mt-4 rounded-md border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700">
          {reviewStatus === "SUBMITTED"
            ? "This Review has been formally submitted and is read-only."
            : "This Review is read-only."}
        </p>
      )}

      <form onSubmit={handleSave} className="mt-6 space-y-7">
        <fieldset
          disabled={!canEdit || saving || submitting}
          className="space-y-7 disabled:opacity-70"
        >
          <div>
            <h3 className="text-lg font-semibold">Paper Quality Scores</h3>
            <p className="mt-1 text-sm text-gray-500">
              Select 1–5 for each criterion. Scores may be blank in a Draft.
            </p>
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              {scoreFields.map((field) => (
                <div key={field.key} className="rounded-lg border p-4">
                  <label
                    htmlFor={field.key}
                    className="block text-sm font-semibold"
                  >
                    {field.label}
                  </label>
                  <p className="mt-1 min-h-9 text-xs text-gray-500">
                    {field.description}
                  </p>
                  <select
                    id={field.key}
                    value={form[field.key]}
                    onChange={(event) =>
                      updateField(field.key, event.target.value)
                    }
                    className="mt-3 w-full rounded-md border border-gray-300 bg-white p-2 text-sm"
                  >
                    <option value="">Not scored</option>
                    {[1, 2, 3, 4, 5].map((score) => (
                      <option key={score} value={score}>
                        {score} / 5
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="overall-comments" className="block text-sm font-semibold">
              Overall Comments
            </label>
            <p className="mt-1 text-xs text-gray-500">
              Summarize strengths, weaknesses, and overall quality.
            </p>
            <textarea
              id="overall-comments"
              rows={5}
              maxLength={6000}
              value={form.overallComments}
              onChange={(event) => updateField("overallComments", event.target.value)}
              placeholder="Write your overall evaluation..."
              className="mt-2 w-full rounded-md border border-gray-300 p-3 text-sm"
            />
          </div>

          <div>
            <label htmlFor="feedback-to-author" className="block text-sm font-semibold">
              Feedback to Author
            </label>
            <p className="mt-1 text-xs text-gray-500">
              Write suggestions for the author without identifying yourself.
              The Chair may select and edit these comments for the final decision.
            </p>
            <textarea
              id="feedback-to-author"
              rows={5}
              maxLength={6000}
              value={form.feedbackToAuthor}
              onChange={(event) => updateField("feedbackToAuthor", event.target.value)}
              placeholder="Explain issues and suggest improvements..."
              className="mt-2 w-full rounded-md border border-gray-300 p-3 text-sm"
            />
          </div>

          <div>
            <label htmlFor="confidential-comments" className="block text-sm font-semibold">
              Confidential Comments to Chair
            </label>
            <p className="mt-1 text-xs text-gray-500">
              Optional private comments for the Chair. These must not be
              disclosed to the author.
            </p>
            <textarea
              id="confidential-comments"
              rows={4}
              maxLength={6000}
              value={form.confidentialCommentsToChair}
              onChange={(event) =>
                updateField("confidentialCommentsToChair", event.target.value)
              }
              placeholder="Optional private feedback..."
              className="mt-2 w-full rounded-md border border-gray-300 p-3 text-sm"
            />
          </div>

          <div>
            <label htmlFor="recommendation" className="block text-sm font-semibold">
              Reviewer Recommendation
            </label>
            <p className="mt-1 text-xs text-gray-500">
              This is a recommendation, not the final Chair Decision.
            </p>
            <select
              id="recommendation"
              value={form.recommendation}
              onChange={(event) =>
                updateField("recommendation", event.target.value as Recommendation)
              }
              className="mt-2 w-full rounded-md border border-gray-300 bg-white p-3 text-sm md:max-w-sm"
            >
              <option value="">No recommendation yet</option>
              <option value="ACCEPT">Recommend Accept</option>
              <option value="REJECT">Recommend Reject</option>
            </select>
          </div>

          {/* Saving and final submission are deliberately separate actions. */}
          {canEdit && (
            <div className="border-t pt-5">
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="submit"
                  disabled={saving || submitting}
                  className="bg-blue-700 px-6 text-white hover:bg-blue-800"
                >
                  {saving ? "Saving Draft..." : "Save Draft Review"}
                </Button>

                <AlertDialog
                  open={confirmOpen}
                  onOpenChange={(nextOpen) => {
                    if (!submitting) setConfirmOpen(nextOpen);
                  }}
                >
                  <AlertDialogTrigger asChild>
                    <Button type="button" variant="destructive" disabled={!canSubmit}>
                      Submit Final Review
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Submit your final Review?</AlertDialogTitle>
                      <AlertDialogDescription>
                        This permanently submits your saved scores, comments,
                        feedback, and recommendation. Your Review and PDF
                        annotations will be locked. You cannot undo this action.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    {error && (
                      <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                        {error}
                      </p>
                    )}
                    <AlertDialogFooter>
                      <AlertDialogCancel disabled={submitting}>Cancel</AlertDialogCancel>
                      <Button
                        type="button"
                        variant="destructive"
                        disabled={submitting}
                        onClick={() => void submitFinalReview()}
                      >
                        {submitting ? "Submitting..." : "Yes, Submit Final Review"}
                      </Button>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>

                {hasUnsavedChanges && (
                  <span className="text-sm text-amber-700">Unsaved changes</span>
                )}
              </div>

              <p className="mt-3 text-xs text-gray-600">
                {reviewStatus === "NOT_STARTED"
                  ? "Save your Draft Review first to enable final submission."
                  : hasUnsavedChanges
                    ? "Save your latest changes before submitting the final Review."
                    : !completeForm
                      ? "Complete all three scores, Overall Comments, Feedback to Author, and Recommendation, then save the Draft."
                      : "Your complete Draft is saved. Submit Final Review will permanently lock it."}
              </p>
            </div>
          )}
        </fieldset>
      </form>

      {successMessage && (
        <p role="status" className="mt-5 rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800">
          {successMessage}
        </p>
      )}

      {error && !confirmOpen && (
        <p role="alert" className="mt-5 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}
