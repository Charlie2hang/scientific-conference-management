
"use client";

import { useState } from "react";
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

  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  const displayTitle =
    title.trim() || "Untitled Draft";

  // Prevent closing the dialog during deletion.
  function handleOpenChange(nextOpen: boolean) {
    if (deleting) {
      return;
    }

    setOpen(nextOpen);

    if (nextOpen) {
      setError("");
    }
  }

  // Delete the draft after confirmation.
  async function handleDelete() {
    if (deleting) {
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

      let data: DeleteResponse;

      try {
        data =
          (await response.json()) as DeleteResponse;
      } catch {
        throw new Error(
          `Unexpected server response: HTTP ${response.status}`
        );
      }

      if (!response.ok || data.ok !== true) {
        throw new Error(
          data.error || "Failed to delete Draft."
        );
      }

      // Report incomplete S3 cleanup.
      if (data.storageCleanup === "incomplete") {
        window.alert(
          data.warning ||
            "Draft deleted, but S3 cleanup requires attention."
        );
      }

      // Close after successful deletion.
      setOpen(false);

      // Refresh Author Dashboard.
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
    <AlertDialog
      open={open}
      onOpenChange={handleOpenChange}
    >
      {/* Delete Draft button */}
      <AlertDialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={deleting}
          className="
            h-[38px]
            min-h-0
            rounded-md
            border
            border-red-300
            px-4
            py-2
            text-sm
            font-medium
            leading-5
            text-red-700
            shadow-none
            hover:bg-red-50
            hover:text-red-800
            disabled:opacity-50
          "
        >
          Delete Draft
        </Button>
      </AlertDialogTrigger>

      {/* Confirmation dialog */}
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Delete this Draft?
          </AlertDialogTitle>

          <AlertDialogDescription>
            You are about to permanently delete:

            <span className="mt-3 block break-words font-semibold text-foreground">
              {displayTitle}
            </span>

            <span className="mt-3 block">
              This will remove the submission Draft,
              its uploaded PDF, and its saved
              annotations.
            </span>

            <span className="mt-3 block font-medium text-red-700">
              This action cannot be undone.
            </span>
          </AlertDialogDescription>
        </AlertDialogHeader>

        {/* Error messages */}
        {error && (
          <p
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
          </p>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>
            Cancel
          </AlertDialogCancel>

          <Button
            type="button"
            variant="destructive"
            disabled={deleting}
            onClick={() => void handleDelete()}
          >
            {deleting
              ? "Deleting..."
              : "Yes, Delete Draft"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
