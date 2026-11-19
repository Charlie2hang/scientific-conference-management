
"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

type ReviewerOption = {
  id: string;
  name: string;
  email: string;
};

type AssignmentResponse = {
  ok?: boolean;
  status?: string;
  error?: string;
  assignments?: {
    id: string;
    slot: number;
    reviewerId: string;
    status: string;
  }[];
};

export default function AssignReviewers({
  submissionId,
  reviewers,
}: {
  submissionId: string;
  reviewers: ReviewerOption[];
}) {
  const router = useRouter();

  const [reviewer1Id, setReviewer1Id] = useState("");
  const [reviewer2Id, setReviewer2Id] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  const [busy, setBusy] = useState(false);
  const [assigned, setAssigned] = useState(false);
  const [error, setError] = useState("");

  const sameReviewer =
    reviewer1Id !== "" &&
    reviewer1Id === reviewer2Id;

  const canAssign =
    reviewers.length >= 2 &&
    reviewer1Id !== "" &&
    reviewer2Id !== "" &&
    !sameReviewer &&
    confirmed &&
    !busy &&
    !assigned;

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!canAssign) {
      return;
    }

    setBusy(true);
    setError("");

    try {
      const response = await fetch(
        `/api/chair/submissions/${submissionId}/assign-reviewers`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            reviewer1Id,
            reviewer2Id,
          }),
        }
      );

      const result =
        (await response.json()) as AssignmentResponse;

      if (!response.ok) {
        throw new Error(
          result.error || `HTTP ${response.status}`
        );
      }

      if (
        result.ok !== true ||
        result.status !== "UNDER_REVIEW" ||
        result.assignments?.length !== 2
      ) {
        throw new Error(
          "Unexpected server response. Refresh the page before trying again."
        );
      }

      setAssigned(true);

      // Reload Chair Dashboard data from the server.
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Failed to assign reviewers."
      );
    } finally {
      setBusy(false);
    }
  }

  if (reviewers.length < 2) {
    return (
      <div className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
        At least two Reviewer accounts are required.
        Please configure Reviewer roles before assigning.
      </div>
    );
  }

  return (
    <section className="rounded-lg border border-blue-200 bg-blue-50 p-5">
      <h4 className="text-lg font-semibold text-gray-900">
        Assign Reviewers
      </h4>

      <p className="mt-2 text-sm text-gray-700">
        Select two different reviewers for this paper.
        Both assignments will be saved together.
      </p>

      <form
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
        className="mt-5 space-y-4"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {/* Reviewer Slot 1 */}
          <label className="block text-sm font-medium">
            Reviewer 1

            <select
              value={reviewer1Id}
              disabled={busy || assigned}
              onChange={(event) => {
                setReviewer1Id(event.target.value);
                setConfirmed(false);
                setError("");
              }}
              className="mt-2 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-gray-900"
            >
              <option value="">
                Select Reviewer 1
              </option>

              {reviewers.map((reviewer) => (
                <option
                  key={reviewer.id}
                  value={reviewer.id}
                >
                  {reviewer.name} ({reviewer.email})
                </option>
              ))}
            </select>
          </label>

          {/* Reviewer Slot 2 */}
          <label className="block text-sm font-medium">
            Reviewer 2

            <select
              value={reviewer2Id}
              disabled={busy || assigned}
              onChange={(event) => {
                setReviewer2Id(event.target.value);
                setConfirmed(false);
                setError("");
              }}
              className="mt-2 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-gray-900"
            >
              <option value="">
                Select Reviewer 2
              </option>

              {reviewers.map((reviewer) => (
                <option
                  key={reviewer.id}
                  value={reviewer.id}
                >
                  {reviewer.name} ({reviewer.email})
                </option>
              ))}
            </select>
          </label>
        </div>

        {sameReviewer && (
          <p
            role="alert"
            className="text-sm text-red-700"
          >
            Reviewer 1 and Reviewer 2 must be
            different users.
          </p>
        )}

        <div className="rounded-md border border-blue-200 bg-white p-4">
          <p className="text-sm font-semibold">
            Assignment rules
          </p>

          <p className="mt-2 text-sm text-gray-600">
            The selected users must have the REVIEWER
            role. The submission author cannot review
            their own paper. After assignment, the paper
            will enter UNDER_REVIEW status.
          </p>
        </div>

        <label className="flex items-start gap-3 text-sm text-gray-800">
          <input
            type="checkbox"
            checked={confirmed}
            disabled={
              !reviewer1Id ||
              !reviewer2Id ||
              sameReviewer ||
              busy ||
              assigned
            }
            onChange={(event) => {
              setConfirmed(event.target.checked);
            }}
            className="mt-1"
          />

          <span>
            I confirm that these are the two reviewers
            I want to assign to this paper.
          </span>
        </label>

        {error && (
          <p
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
          </p>
        )}

        {assigned && (
          <p
            role="status"
            className="text-sm text-green-700"
          >
            Both reviewers were assigned successfully.
            Refreshing the dashboard...
          </p>
        )}

        <button
          type="submit"
          disabled={!canAssign}
          className="rounded-md bg-blue-700 px-6 py-3 font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy
            ? "Assigning..."
            : assigned
              ? "Assigned"
              : "Assign Reviewers"}
        </button>
      </form>
    </section>
  );
}
