
"use client";

import {
  useEffect,
  useState,
  type FormEvent,
} from "react";

type Recommendation = "" | "ACCEPT" | "REJECT";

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

function scoreToString(
  value: number | null | undefined
): string {
  return value == null ? "" : String(value);
}

function toFormValues(
  review: SavedReview | null
): ReviewFormValues {
  if (!review) {
    return { ...emptyForm };
  }

  return {
    originalityScore: scoreToString(
      review.originalityScore
    ),
    technicalQualityScore: scoreToString(
      review.technicalQualityScore
    ),
    clarityScore: scoreToString(
      review.clarityScore
    ),
    overallComments: review.overallComments,
    feedbackToAuthor: review.feedbackToAuthor,
    confidentialCommentsToChair:
      review.confidentialCommentsToChair,
    recommendation: review.recommendation ?? "",
  };
}

function parseScore(value: string): number | null {
  return value === "" ? null : Number(value);
}

async function readResponse(
  response: Response
): Promise<ReviewApiResponse> {
  let data: ReviewApiResponse;

  try {
    data = (await response.json()) as ReviewApiResponse;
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
}: {
  assignmentId: string;
}) {
  const apiUrl =
    `/api/reviewer/assignments/${assignmentId}/review`;

  const [form, setForm] =
    useState<ReviewFormValues>(emptyForm);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [canEdit, setCanEdit] = useState(false);

  const [assignmentStatus, setAssignmentStatus] =
    useState("ASSIGNED");

  const [reviewStatus, setReviewStatus] =
    useState("NOT_STARTED");

  const [lastSaved, setLastSaved] =
    useState<string | null>(null);

  const [hasUnsavedChanges, setHasUnsavedChanges] =
    useState(false);

  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] =
    useState("");

  // ----------------------------------------------
  // Load saved Review Draft.
  // ----------------------------------------------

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

        const data = await readResponse(response);

        if (
          data.review === undefined ||
          typeof data.canEdit !== "boolean" ||
          typeof data.assignmentStatus !== "string"
        ) {
          throw new Error(
            "Invalid Review API response."
          );
        }

        if (controller.signal.aborted) {
          return;
        }

        setForm(toFormValues(data.review));
        setCanEdit(data.canEdit);
        setAssignmentStatus(data.assignmentStatus);

        setReviewStatus(
          data.review?.status ?? "NOT_STARTED"
        );

        setLastSaved(
          data.review?.updatedAt ?? null
        );

        setHasUnsavedChanges(false);
        setError("");
      } catch (caught) {
        if (controller.signal.aborted) {
          return;
        }

        setError(
          caught instanceof Error
            ? caught.message
            : "Failed to load Review Draft."
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadReview();

    return () => controller.abort();
  }, [apiUrl]);

  // ----------------------------------------------
  // Form state changes.
  // ----------------------------------------------

  function updateField<K extends keyof ReviewFormValues>(
    field: K,
    value: ReviewFormValues[K]
  ) {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }));

    setHasUnsavedChanges(true);
    setSuccessMessage("");
    setError("");
  }

  // ----------------------------------------------
  // Save Draft Review.
  // ----------------------------------------------

  async function saveDraft() {
    if (!canEdit || loading || saving) {
      return;
    }

    setSaving(true);
    setError("");
    setSuccessMessage("");

    try {
      const response = await fetch(apiUrl, {
        method: "PUT",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          originalityScore: parseScore(
            form.originalityScore
          ),
          technicalQualityScore: parseScore(
            form.technicalQualityScore
          ),
          clarityScore: parseScore(
            form.clarityScore
          ),
          overallComments: form.overallComments,
          feedbackToAuthor: form.feedbackToAuthor,
          confidentialCommentsToChair:
            form.confidentialCommentsToChair,
          recommendation:
            form.recommendation || null,
        }),
      });

      const data = await readResponse(response);

      if (!data.ok || !data.review) {
        throw new Error(
          "Server did not confirm the saved Review."
        );
      }

      setForm(toFormValues(data.review));
      setReviewStatus(data.review.status);

      setAssignmentStatus(
        data.assignmentStatus ?? "IN_PROGRESS"
      );

      setLastSaved(data.review.updatedAt);
      setHasUnsavedChanges(false);

      setSuccessMessage(
        "Draft Review saved successfully."
      );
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

  function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    void saveDraft();
  }

  // ----------------------------------------------
  // Loading / failure states.
  // ----------------------------------------------

  if (loading) {
    return (
      <section
        id="review-form"
        className="rounded-lg border bg-white p-6"
      >
        <h2 className="text-xl font-bold">
          My Review
        </h2>

        <p className="mt-3 text-sm text-gray-600">
          Loading your saved Review Draft...
        </p>
      </section>
    );
  }

  if (error && reviewStatus === "NOT_STARTED" && !canEdit) {
    return (
      <section
        id="review-form"
        className="rounded-lg border bg-white p-6"
      >
        <h2 className="text-xl font-bold">
          My Review
        </h2>

        <p
          role="alert"
          className="mt-3 text-sm text-red-700"
        >
          {error}
        </p>

        <p className="mt-2 text-sm text-gray-500">
          Please refresh the page to retry.
        </p>
      </section>
    );
  }

  // ----------------------------------------------
  // Review Form UI.
  // ----------------------------------------------

  return (
    <section
      id="review-form"
      className="scroll-mt-6 rounded-lg border bg-white p-6 text-gray-900"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold">
            My Review
          </h2>

          <p className="mt-2 text-sm text-gray-600">
            Evaluate the assigned paper and save
            your review as a draft.
          </p>
        </div>

        <div className="space-y-1 text-right text-sm">
          <p>
            <span className="font-semibold">
              Review:
            </span>{" "}
            {reviewStatus}
          </p>

          <p className="text-gray-600">
            Assignment: {assignmentStatus}
          </p>
        </div>
      </div>

      {lastSaved && (
        <p className="mt-3 text-xs text-gray-500">
          Last saved:{" "}
          {new Date(lastSaved).toLocaleString()}
        </p>
      )}

      <div className="mt-5 rounded-md border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
        You can save an incomplete Draft Review.
        Your recommendation is advisory only.
        The Chair makes the final paper decision.
      </div>

      {!canEdit && (
        <p className="mt-4 rounded-md border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700">
          This Review is read-only.
        </p>
      )}

      <form
        onSubmit={handleSubmit}
        className="mt-6 space-y-7"
      >
        <fieldset
          disabled={!canEdit || saving}
          className="space-y-7 disabled:opacity-70"
        >
          {/* Three review scores */}
          <div>
            <h3 className="text-lg font-semibold">
              Paper Quality Scores
            </h3>

            <p className="mt-1 text-sm text-gray-500">
              Select 1–5 for each criterion.
              Scores may be left blank in a draft.
            </p>

            <div className="mt-4 grid gap-4 md:grid-cols-3">
              {scoreFields.map((field) => (
                <div
                  key={field.key}
                  className="rounded-lg border p-4"
                >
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
                      updateField(
                        field.key,
                        event.target.value
                      )
                    }
                    className="mt-3 w-full rounded-md border border-gray-300 bg-white p-2 text-sm"
                  >
                    <option value="">
                      Not scored
                    </option>

                    {[1, 2, 3, 4, 5].map((score) => (
                      <option
                        key={score}
                        value={score}
                      >
                        {score} / 5
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>

          {/* Overall Comments */}
          <div>
            <label
              htmlFor="overall-comments"
              className="block text-sm font-semibold"
            >
              Overall Comments
            </label>

            <p className="mt-1 text-xs text-gray-500">
              Summarize the strengths, weaknesses,
              and overall quality of the paper.
            </p>

            <textarea
              id="overall-comments"
              rows={5}
              maxLength={6000}
              value={form.overallComments}
              onChange={(event) =>
                updateField(
                  "overallComments",
                  event.target.value
                )
              }
              placeholder="Write your overall evaluation..."
              className="mt-2 w-full rounded-md border border-gray-300 p-3 text-sm"
            />
          </div>

          {/* Feedback to Author */}
          <div>
            <label
              htmlFor="feedback-to-author"
              className="block text-sm font-semibold"
            >
              Feedback to Author
            </label>

            <p className="mt-1 text-xs text-gray-500">
              Feedback intended for the author.
              It will not be visible until the Chair
              explicitly releases it.
            </p>

            <textarea
              id="feedback-to-author"
              rows={5}
              maxLength={6000}
              value={form.feedbackToAuthor}
              onChange={(event) =>
                updateField(
                  "feedbackToAuthor",
                  event.target.value
                )
              }
              placeholder="Explain issues and suggest improvements..."
              className="mt-2 w-full rounded-md border border-gray-300 p-3 text-sm"
            />
          </div>

          {/* Confidential Comments */}
          <div>
            <label
              htmlFor="confidential-comments"
              className="block text-sm font-semibold"
            >
              Confidential Comments to Chair
            </label>

            <p className="mt-1 text-xs text-gray-500">
              Private comments for the Chair.
              These must not be disclosed to the author.
            </p>

            <textarea
              id="confidential-comments"
              rows={4}
              maxLength={6000}
              value={form.confidentialCommentsToChair}
              onChange={(event) =>
                updateField(
                  "confidentialCommentsToChair",
                  event.target.value
                )
              }
              placeholder="Optional private feedback..."
              className="mt-2 w-full rounded-md border border-gray-300 p-3 text-sm"
            />
          </div>

          {/* Recommendation */}
          <div>
            <label
              htmlFor="recommendation"
              className="block text-sm font-semibold"
            >
              Reviewer Recommendation
            </label>

            <p className="mt-1 text-xs text-gray-500">
              This is a recommendation, not
              the final Chair Decision.
            </p>

            <select
              id="recommendation"
              value={form.recommendation}
              onChange={(event) =>
                updateField(
                  "recommendation",
                  event.target.value as Recommendation
                )
              }
              className="mt-2 w-full rounded-md border border-gray-300 bg-white p-3 text-sm md:max-w-sm"
            >
              <option value="">
                No recommendation yet
              </option>

              <option value="ACCEPT">
                Recommend Accept
              </option>

              <option value="REJECT">
                Recommend Reject
              </option>
            </select>
          </div>

          {/* Save Draft */}
          <div className="border-t pt-5">
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="submit"
                disabled={!canEdit || saving}
                className="rounded-md bg-blue-700 px-6 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving
                  ? "Saving Draft..."
                  : "Save Draft Review"}
              </button>

              {hasUnsavedChanges && (
                <span className="text-sm text-amber-700">
                  Unsaved changes
                </span>
              )}
            </div>

            <p className="mt-3 text-xs text-gray-500">
              Saving a draft does not submit the
              Review or lock your annotations.
            </p>
          </div>
        </fieldset>
      </form>

      {/* Status messages */}
      {successMessage && (
        <p
          role="status"
          className="mt-5 rounded-md border border-gray-200 bg-gray-50 p-3 text-sm text-gray-800"
        >
          {successMessage}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="mt-5 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}
    </section>
  );
}
