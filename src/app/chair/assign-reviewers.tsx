
"use client";

import {
  useRef,
  useState,
  type FormEvent,
} from "react";

import { useRouter } from "next/navigation";
import { Plus, Trash2, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
} from "@/components/ui/card";

import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";

// --------------------------------------------------
// Types
// --------------------------------------------------

type ReviewerOption = {
  id: string;
  name: string;
  email: string;
};

type ReviewerSlot = {
  key: number;
  reviewerId: string;
};

type AssignmentResponse = {
  ok?: boolean;
  status?: string;
  reviewerCount?: number;
  error?: string;
  assignments?: {
    id: string;
    slot: number;
    reviewerId: string;
    status: string;
  }[];
};

const MIN_REVIEWERS = 2;
const MAX_REVIEWERS = 20;

// Include both name and email so either can be searched.
function reviewerLabel(
  reviewer: ReviewerOption
): string {
  return `${reviewer.name} (${reviewer.email})`;
}

// --------------------------------------------------
// Dynamic Reviewer Assignment Form
// --------------------------------------------------

export default function AssignReviewers({
  submissionId,
  reviewers,
}: {
  submissionId: string;
  reviewers: ReviewerOption[];
}) {
  const router = useRouter();

  // Stable keys prevent Combobox state from
  // moving to a different row after removal.
  const nextSlotKey = useRef(3);

  const [slots, setSlots] = useState<ReviewerSlot[]>([
    { key: 1, reviewerId: "" },
    { key: 2, reviewerId: "" },
  ]);

  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [assigned, setAssigned] = useState(false);

  const [error, setError] = useState("");

  // --------------------------------------------------
  // Derived validation
  // --------------------------------------------------

  const maxAvailableSlots = Math.min(
    MAX_REVIEWERS,
    reviewers.length
  );

  const selectedIds = slots
    .map((slot) => slot.reviewerId)
    .filter((id) => id !== "");

  const validIds = new Set(
    reviewers.map((reviewer) => reviewer.id)
  );

  const noDuplicates =
    new Set(selectedIds).size === selectedIds.length;

  const allSlotsFilled =
    slots.every(
      (slot) =>
        slot.reviewerId !== "" &&
        validIds.has(slot.reviewerId)
    );

  const validSelection =
    slots.length >= MIN_REVIEWERS &&
    slots.length <= MAX_REVIEWERS &&
    allSlotsFilled &&
    noDuplicates;

  const canAdd =
    slots.length < maxAvailableSlots &&
    !busy &&
    !assigned;

  const canAssign =
    validSelection &&
    confirmed &&
    !busy &&
    !assigned;

  // --------------------------------------------------
  // Update one Reviewer selection.
  // --------------------------------------------------

  function updateReviewer(
    slotKey: number,
    reviewerId: string
  ) {
    if (busy || assigned) {
      return;
    }

    // Never allow duplicate selections.
    if (
      reviewerId !== "" &&
      slots.some(
        (slot) =>
          slot.key !== slotKey &&
          slot.reviewerId === reviewerId
      )
    ) {
      return;
    }

    setSlots((previous) =>
      previous.map((slot) =>
        slot.key === slotKey
          ? { ...slot, reviewerId }
          : slot
      )
    );

    setConfirmed(false);
    setError("");
  }

  // --------------------------------------------------
  // Add one Reviewer selection row.
  // --------------------------------------------------

  function addReviewerSlot() {
    if (!canAdd) {
      return;
    }

    const newKey = nextSlotKey.current;
    nextSlotKey.current += 1;

    setSlots((previous) => [
      ...previous,
      {
        key: newKey,
        reviewerId: "",
      },
    ]);

    setConfirmed(false);
    setError("");
  }

  // --------------------------------------------------
  // Remove a Reviewer selection row.
  // --------------------------------------------------

  function removeReviewerSlot(slotKey: number) {
    if (
      busy ||
      assigned ||
      slots.length <= MIN_REVIEWERS
    ) {
      return;
    }

    setSlots((previous) =>
      previous.filter(
        (slot) => slot.key !== slotKey
      )
    );

    setConfirmed(false);
    setError("");
  }

  // --------------------------------------------------
  // Submit all selected Reviewers.
  // --------------------------------------------------

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!canAssign) {
      return;
    }

    const reviewerIds = slots.map(
      (slot) => slot.reviewerId
    );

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
            reviewerIds,
          }),
        }
      );

      const result =
        (await response.json()) as AssignmentResponse;

      if (!response.ok) {
        throw new Error(
          result.error ||
            `Assignment failed: HTTP ${response.status}`
        );
      }

      if (
        result.ok !== true ||
        result.status !== "UNDER_REVIEW" ||
        result.reviewerCount !== reviewerIds.length ||
        result.assignments?.length !== reviewerIds.length
      ) {
        throw new Error(
          "Unexpected server response. Refresh before retrying."
        );
      }

      setAssigned(true);

      // Refresh Chair data from PostgreSQL.
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Failed to assign Reviewers."
      );
    } finally {
      setBusy(false);
    }
  }

  // --------------------------------------------------
  // No sufficient Reviewer accounts.
  // --------------------------------------------------

  if (reviewers.length < MIN_REVIEWERS) {
    return (
      <div className="rounded-lg border border-amber-300 bg-amber-50 p-5">
        <p className="font-semibold text-amber-900">
          Not enough Reviewer accounts
        </p>

        <p className="mt-2 text-sm text-amber-800">
          At least two users with the REVIEWER role
          are required before assignments can be created.
        </p>
      </div>
    );
  }

  // --------------------------------------------------
  // Form UI
  // --------------------------------------------------

  return (
    <section className="rounded-lg border border-blue-200 bg-blue-50 p-5 text-gray-900">
      {/* Heading */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="flex items-center gap-2 text-lg font-semibold">
            <Users className="size-5" />
            Assign Reviewers
          </h4>

          <p className="mt-2 text-sm text-gray-600">
            Assign at least two independent Reviewers
            to this paper.
          </p>
        </div>

        <Badge
          variant="outline"
          className="bg-white"
        >
          {selectedIds.length} selected
        </Badge>
      </div>

      <form
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
        className="mt-5 space-y-5"
      >
        {/* Dynamic Reviewer slots */}
        <div className="space-y-3">
          {slots.map((slot, index) => {
            const selectedReviewer =
              reviewers.find(
                (reviewer) =>
                  reviewer.id === slot.reviewerId
              );

            // Keep this slot's selected Reviewer,
            // but exclude Reviewers selected elsewhere.
            const availableReviewers =
              reviewers.filter(
                (reviewer) =>
                  reviewer.id === slot.reviewerId ||
                  !slots.some(
                    (other) =>
                      other.key !== slot.key &&
                      other.reviewerId === reviewer.id
                  )
              );

            // Using string options also makes
            // shadcn/ui filter by name and email.
            const optionLabels =
              availableReviewers.map(reviewerLabel);

            const currentLabel =
              selectedReviewer
                ? reviewerLabel(selectedReviewer)
                : null;

            return (
              <Card
                key={slot.key}
                className="gap-0 border-gray-200 bg-white py-0 shadow-none"
              >
                <CardContent className="p-4">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <label className="mb-2 block text-sm font-semibold">
                        Reviewer {index + 1}
                      </label>

                      <Combobox
                        items={optionLabels}
                        value={currentLabel}
                        disabled={busy || assigned}
                        onValueChange={(nextValue) => {
                          const selected =
                            availableReviewers.find(
                              (reviewer) =>
                                reviewerLabel(reviewer) ===
                                nextValue
                            );

                          updateReviewer(
                            slot.key,
                            selected?.id ?? ""
                          );
                        }}
                      >
                        <ComboboxInput
                          aria-label={`Search Reviewer ${index + 1}`}
                          placeholder="Search name or email..."
                          showClear
                          className="w-full"
                        />

                        <ComboboxContent>
                          <ComboboxEmpty>
                            No available Reviewers found.
                          </ComboboxEmpty>

                          <ComboboxList>
                            {(item) => (
                              <ComboboxItem
                                key={item}
                                value={item}
                              >
                                {item}
                              </ComboboxItem>
                            )}
                          </ComboboxList>
                        </ComboboxContent>
                      </Combobox>

                      {selectedReviewer && (
                        <p className="mt-2 text-xs text-gray-500">
                          Selected:{" "}
                          {selectedReviewer.email}
                        </p>
                      )}
                    </div>

                    {/* Remove row */}
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label={`Remove Reviewer ${index + 1}`}
                      title="Remove Reviewer"
                      disabled={
                        slots.length <= MIN_REVIEWERS ||
                        busy ||
                        assigned
                      }
                      onClick={() =>
                        removeReviewerSlot(slot.key)
                      }
                      className="mt-7 shrink-0 text-red-700 hover:bg-red-50 hover:text-red-800"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        {/* Add another Reviewer */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={!canAdd}
            onClick={addReviewerSlot}
            className="bg-white"
          >
            <Plus className="size-4" />
            Add Reviewer
          </Button>

          <p className="text-xs text-gray-600">
            {slots.length} positions ·{" "}
            {reviewers.length} available accounts
          </p>
        </div>

        {slots.length >= maxAvailableSlots && (
          <p className="text-xs text-gray-500">
            Additional Reviewer slots require more
            eligible REVIEWER accounts.
          </p>
        )}

        {/* Assignment rules */}
        <div className="rounded-md border border-blue-200 bg-white p-4">
          <h5 className="text-sm font-semibold">
            Assignment Rules
          </h5>

          <p className="mt-2 text-sm text-gray-600">
            Select at least two different Reviewers.
            Each person can be selected only once.
            The author cannot review their own paper.
            All assignments are saved together.
          </p>

          <p className="mt-2 text-sm text-gray-600">
            Once assigned, the paper enters
            UNDER_REVIEW. The Reviewer list cannot
            be changed through this form.
          </p>
        </div>

        {/* Confirmation checkbox */}
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            checked={confirmed}
            disabled={
              !validSelection ||
              busy ||
              assigned
            }
            onChange={(event) => {
              setConfirmed(event.target.checked);
            }}
            className="mt-1 size-4"
          />

          <span>
            I confirm that these{" "}
            <strong>{slots.length}</strong>{" "}
            Reviewers should be assigned to
            this paper.
          </span>
        </label>

        {/* Server errors */}
        {error && (
          <p
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
          </p>
        )}

        {/* Successful assignment */}
        {assigned && (
          <p
            role="status"
            className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800"
          >
            All {slots.length} Reviewers were assigned
            successfully. Refreshing the dashboard...
          </p>
        )}

        {/* Submit */}
        <Button
          type="submit"
          disabled={!canAssign}
          className="bg-blue-700 px-6 text-white hover:bg-blue-800"
        >
          {busy
            ? "Assigning..."
            : assigned
              ? "Assigned"
              : `Assign ${slots.length} Reviewers`}
        </Button>
      </form>
    </section>
  );
}
