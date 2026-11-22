
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type DeleteResponse = {
  ok?: boolean;
  error?: string;
  warning?: string;
  storageCleanup?: "complete" | "incomplete";
};

export default function DeleteDraftButton({
  submissionId,
  title,
}: {
  submissionId: string;
  title: string;
}) {
  const router = useRouter();

  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  async function handleDelete() {
    if (deleting) {
      return;
    }

    const displayTitle =
      title.trim() || "Untitled Draft";

    const confirmed = window.confirm(
      `Delete this Draft?\n\n` +
        `${displayTitle}\n\n` +
        "This will permanently delete the draft, " +
        "its uploaded PDF, and its saved annotations.\n\n" +
        "This action cannot be undone."
    );

    if (!confirmed) {
      return;
    }

    setDeleting(true);
    setError("");

    try {
      const response = await fetch(
        `/api/submissions/${submissionId}`,
        {
          method: "DELETE",
          credentials: "same-origin",
        }
      );

      const data =
        (await response.json()) as DeleteResponse;

      if (!response.ok || data.ok !== true) {
        throw new Error(
          data.error || "Failed to delete Draft."
        );
      }

      if (
        data.storageCleanup === "incomplete"
      ) {
        window.alert(
          data.warning ||
            "The draft was deleted, but S3 cleanup needs attention."
        );
      }

      // Reload the submission list.
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Failed to delete Draft."
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => void handleDelete()}
        disabled={deleting}
        className="rounded-md border border-red-300 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {deleting
          ? "Deleting..."
          : "Delete Draft"}
      </button>

      {error && (
        <p
          role="alert"
          className="max-w-sm text-xs text-red-700"
        >
          {error}
        </p>
      )}
    </div>
  );
}
