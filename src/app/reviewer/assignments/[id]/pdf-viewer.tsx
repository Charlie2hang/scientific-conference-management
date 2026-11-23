
"use client";

import {
  useEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import { Document, Page, pdfjs } from "react-pdf";

import "react-pdf/dist/Page/TextLayer.css";
import "react-pdf/dist/Page/AnnotationLayer.css";

// Use the worker matching React-PDF.
// Do not use the worker from pdf-parse.
pdfjs.GlobalWorkerOptions.workerSrc =
  "/react-pdf.worker.min.mjs";

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.25;

type HighlightRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type SavedHighlight = {
  id: string;
  pageNumber: number;
  selectedText: string;
  rects: HighlightRect[];
  comment: string | null;
};

type PendingSelection = {
  pageNumber: number;
  selectedText: string;
  rects: HighlightRect[];
};

type AnnotationResponse = {
  annotations?: SavedHighlight[];
  annotation?: SavedHighlight;
  canEdit?: boolean;
  ok?: boolean;
  error?: string;
};

function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}

async function readApiResponse(
  response: Response
): Promise<AnnotationResponse> {
  let data: AnnotationResponse;

  try {
    data = (await response.json()) as AnnotationResponse;
  } catch {
    throw new Error(
      `Unexpected server response: HTTP ${response.status}`
    );
  }

  if (!response.ok) {
    throw new Error(
      data.error || `HTTP ${response.status}`
    );
  }

  return data;
}

export default function PdfViewer({
  assignmentId,
  readOnly,
}: {
  assignmentId: string;
  readOnly: boolean;
}) {
  // --------------------------------------------------
  // PDF viewer state
  // --------------------------------------------------

  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [zoom, setZoom] = useState(1);

  const [isPending, startTransition] = useTransition();

  const [pdfError, setPdfError] = useState("");
  const [apiError, setApiError] = useState("");

  // --------------------------------------------------
  // Reviewer annotation state
  // --------------------------------------------------

  const [selection, setSelection] =
    useState<PendingSelection | null>(null);

  const [commentDraft, setCommentDraft] = useState("");

  const [highlights, setHighlights] =
    useState<SavedHighlight[]>([]);

  const [loadingAnnotations, setLoadingAnnotations] =
    useState(true);

  const [apiCanEdit, setCanEdit] = useState(false);
  // A delayed annotation response must never unlock a submitted Review.
  const canEdit = apiCanEdit && !readOnly;

  const [saving, setSaving] = useState(false);

  const [deletingId, setDeletingId] =
    useState<string | null>(null);

  // --------------------------------------------------
  // DOM references
  // --------------------------------------------------

  const pageRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Reviewer-specific authorized endpoints.
  const fileUrl =
    `/api/reviewer/assignments/${assignmentId}/pdf`;

  const annotationUrl =
    `/api/reviewer/assignments/${assignmentId}/annotations`;

  // --------------------------------------------------
  // GET: Load only this Reviewer's annotations.
  // --------------------------------------------------

  useEffect(() => {
    const controller = new AbortController();

    async function loadAnnotations() {
      try {
        const response = await fetch(annotationUrl, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });

        const data = await readApiResponse(response);

        if (
          !Array.isArray(data.annotations) ||
          typeof data.canEdit !== "boolean"
        ) {
          throw new Error(
            "Invalid annotation response from server."
          );
        }

        if (!controller.signal.aborted) {
          setHighlights(data.annotations);
          setCanEdit(data.canEdit);
          setApiError("");
        }
      } catch (caught) {
        if (!controller.signal.aborted) {
          setCanEdit(false);

          setApiError(
            caught instanceof Error
              ? caught.message
              : "Failed to load reviewer annotations."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingAnnotations(false);
        }
      }
    }

    void loadAnnotations();

    return () => controller.abort();
  }, [annotationUrl]);

  // --------------------------------------------------
  // Capture PDF text selection.
  // --------------------------------------------------

  function clearBrowserSelection() {
    window.getSelection()?.removeAllRanges();
  }

  function handleTextSelection() {
    if (!canEdit || loadingAnnotations) {
      return;
    }

    const browserSelection = window.getSelection();
    const container = pageRef.current;

    if (
      !browserSelection ||
      browserSelection.isCollapsed ||
      browserSelection.rangeCount === 0 ||
      !container
    ) {
      return;
    }

    const textLayer = container.querySelector(
      ".react-pdf__Page__textContent"
    );

    const pageElement = container.querySelector(
      ".react-pdf__Page"
    );

    if (!textLayer || !pageElement) {
      return;
    }

    const anchor = browserSelection.anchorNode;
    const focus = browserSelection.focusNode;

    if (
      !anchor ||
      !focus ||
      !textLayer.contains(anchor) ||
      !textLayer.contains(focus)
    ) {
      return;
    }

    const selectedText =
      browserSelection.toString().trim();

    if (!selectedText) {
      return;
    }

    const range = browserSelection.getRangeAt(0);
    const bounds = pageElement.getBoundingClientRect();

    if (bounds.width <= 0 || bounds.height <= 0) {
      return;
    }

    // Save page-relative coordinates (0 to 1).
    const rects: HighlightRect[] = Array.from(
      range.getClientRects()
    )
      .map((rect) => {
        const left = clamp(
          (rect.left - bounds.left) / bounds.width
        );

        const right = clamp(
          (rect.right - bounds.left) / bounds.width
        );

        const top = clamp(
          (rect.top - bounds.top) / bounds.height
        );

        const bottom = clamp(
          (rect.bottom - bounds.top) / bounds.height
        );

        return {
          x: left,
          y: top,
          width: Math.max(0, right - left),
          height: Math.max(0, bottom - top),
        };
      })
      .filter(
        (rect) =>
          rect.width > 0.0001 &&
          rect.height > 0.0001
      );

    if (rects.length === 0) {
      return;
    }

    // Match the server's maximum of 80 rectangles.
    if (rects.length > 80) {
      setApiError(
        "Selection is too large. Please select a shorter passage."
      );
      return;
    }

    if (selectedText.length > 4000) {
      setApiError(
        "Selected text is too long. Maximum 4000 characters."
      );
      return;
    }

    setSelection({
      pageNumber,
      selectedText,
      rects,
    });

    setCommentDraft("");
    setApiError("");
  }

  // --------------------------------------------------
  // POST: Save a Reviewer highlight and comment.
  // --------------------------------------------------

  async function addHighlight() {
    if (
      !selection ||
      !canEdit ||
      saving ||
      loadingAnnotations ||
      selection.pageNumber !== pageNumber
    ) {
      return;
    }

    setSaving(true);
    setApiError("");

    try {
      const response = await fetch(annotationUrl, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          pageNumber: selection.pageNumber,
          selectedText: selection.selectedText,
          rects: selection.rects,
          comment: commentDraft,
        }),
      });

      if (response.status === 409) {
        setCanEdit(false);
        setSelection(null);
        setCommentDraft("");
      }

      const data = await readApiResponse(response);

      if (!data.annotation) {
        throw new Error(
          "Server did not return the saved annotation."
        );
      }

      const createdAnnotation = data.annotation;

      // Show highlight only after the server saves it.
      setHighlights((previous) => [
        createdAnnotation,
        ...previous,
      ]);

      setSelection(null);
      setCommentDraft("");
      clearBrowserSelection();
    } catch (caught) {
      setApiError(
        caught instanceof Error
          ? caught.message
          : "Failed to save reviewer highlight."
      );
    } finally {
      setSaving(false);
    }
  }

  // --------------------------------------------------
  // DELETE: Remove own saved Reviewer annotation.
  // --------------------------------------------------

  async function removeHighlight(id: string) {
    if (!canEdit || deletingId !== null || saving) {
      return;
    }

    setDeletingId(id);
    setApiError("");

    try {
      const response = await fetch(annotationUrl, {
        method: "DELETE",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          annotationId: id,
        }),
      });

      if (response.status === 409) {
        setCanEdit(false);
        setSelection(null);
        setCommentDraft("");
      }

      await readApiResponse(response);

      // Only remove after successful deletion.
      setHighlights((previous) =>
        previous.filter((item) => item.id !== id)
      );
    } catch (caught) {
      setApiError(
        caught instanceof Error
          ? caught.message
          : "Failed to delete reviewer highlight."
      );
    } finally {
      setDeletingId(null);
    }
  }

  // --------------------------------------------------
  // Page navigation and zoom controls
  // --------------------------------------------------

  function changePage(next: number) {
    if (
      next < 1 ||
      next > numPages ||
      next === pageNumber
    ) {
      return;
    }

    // Preserve the smoother page transition.
    startTransition(() => {
      setPageNumber(next);
    });

    setSelection(null);
    clearBrowserSelection();

    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
      scrollRef.current.scrollLeft = 0;
    }
  }

  function changeZoom(next: number) {
    setZoom(
      Math.max(
        MIN_ZOOM,
        Math.min(MAX_ZOOM, next)
      )
    );

    setSelection(null);
    clearBrowserSelection();
  }

  const pageHighlights = highlights.filter(
    (highlight) =>
      highlight.pageNumber === pageNumber
  );

  // --------------------------------------------------
  // Reader interface
  // --------------------------------------------------

  return (
    <div className="space-y-5">
      {/* Page navigation and zoom */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-white p-4">
        <button
          type="button"
          onClick={() =>
            changePage(Math.max(1, pageNumber - 1))
          }
          disabled={pageNumber <= 1}
          className="rounded-md border px-4 py-2 disabled:opacity-40"
        >
          Previous
        </button>

        <span className="text-sm">
          Page {pageNumber} / {numPages || "..."}

          {isPending && (
            <span className="ml-2 text-gray-500">
              Rendering...
            </span>
          )}
        </span>

        <button
          type="button"
          onClick={() =>
            changePage(
              Math.min(numPages, pageNumber + 1)
            )
          }
          disabled={
            numPages === 0 ||
            pageNumber >= numPages
          }
          className="rounded-md border px-4 py-2 disabled:opacity-40"
        >
          Next
        </button>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              changeZoom(zoom - ZOOM_STEP)
            }
            disabled={zoom <= MIN_ZOOM}
            className="rounded-md border px-3 py-2 disabled:opacity-40"
            aria-label="Zoom out"
          >
            -
          </button>

          <input
            type="range"
            min={50}
            max={300}
            step={25}
            value={Math.round(zoom * 100)}
            onChange={(event) =>
              changeZoom(
                Number(event.target.value) / 100
              )
            }
            aria-label="PDF zoom"
            className="w-24 accent-blue-700 sm:w-36"
          />

          <span className="min-w-14 text-center text-sm">
            {Math.round(zoom * 100)}%
          </span>

          <button
            type="button"
            onClick={() =>
              changeZoom(zoom + ZOOM_STEP)
            }
            disabled={zoom >= MAX_ZOOM}
            className="rounded-md border px-3 py-2 disabled:opacity-40"
            aria-label="Zoom in"
          >
            +
          </button>

          <button
            type="button"
            onClick={() => changeZoom(1)}
            className="rounded-md border px-3 py-2 text-sm"
          >
            Reset
          </button>
        </div>
      </div>

      {/* Independent PDF scrolling */}
      <div
        ref={scrollRef}
        className="max-h-[72vh] overflow-auto overscroll-contain rounded-lg border bg-gray-200 p-4"
        style={{
          scrollbarGutter: "stable",
        }}
      >
        <div className="flex min-w-max justify-center">
          <div
            ref={pageRef}
            onMouseUp={
              canEdit && !loadingAnnotations
                ? handleTextSelection
                : undefined
            }
            className="relative inline-block"
          >
            <Document
              file={fileUrl}
              onLoadSuccess={({
                numPages: total,
              }) => {
                setNumPages(total);
                setPdfError("");
              }}
              onLoadError={(loadError) => {
                setPdfError(loadError.message);
              }}
              loading={
                <p>Loading PDF...</p>
              }
              error={
                <p role="alert">Unable to load PDF.</p>
              }
            >
              <Page
                pageNumber={pageNumber}
                width={Math.round(680 * zoom)}
                renderTextLayer={true}
                renderAnnotationLayer={false}
              />
            </Document>

            {/* Saved Reviewer highlights */}
            <div className="pointer-events-none absolute inset-0 z-10">
              {pageHighlights.flatMap((highlight) =>
                highlight.rects.map((rect, index) => (
                  <div
                    key={`${highlight.id}-${index}`}
                    className="absolute bg-yellow-300/45"
                    style={{
                      left: `${rect.x * 100}%`,
                      top: `${rect.y * 100}%`,
                      width: `${rect.width * 100}%`,
                      height: `${rect.height * 100}%`,
                    }}
                  />
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      <p className="text-xs text-gray-500">
        Scroll within the PDF area to move vertically.
        Use the horizontal scrollbar when zoomed in.
      </p>

      {/* Error messages */}
      {pdfError && (
        <p
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          PDF loading error: {pdfError}
        </p>
      )}

      {apiError && (
        <p
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {apiError}
        </p>
      )}

      {/* Review annotation editor */}
      {canEdit && (
        <section className="rounded-lg border bg-white p-5">
          <h2 className="text-lg font-semibold">
            Selected Text
          </h2>

          {selection ? (
            <div className="mt-4 space-y-4">
              <blockquote className="whitespace-pre-wrap border-l-4 border-blue-600 bg-blue-50 p-4 text-sm">
                {selection.selectedText}
              </blockquote>

              <div>
                <label
                  htmlFor="review-comment"
                  className="block text-sm font-medium"
                >
                  Reviewer Comment (optional)
                </label>

                <textarea
                  id="review-comment"
                  value={commentDraft}
                  onChange={(event) =>
                    setCommentDraft(event.target.value)
                  }
                  rows={3}
                  maxLength={2000}
                  placeholder="Comment on this passage..."
                  className="mt-2 w-full rounded-md border border-gray-300 p-3 text-sm"
                />
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => void addHighlight()}
                  disabled={saving || loadingAnnotations}
                  className="rounded-md bg-yellow-400 px-5 py-2 font-medium text-black hover:bg-yellow-500 disabled:opacity-50"
                >
                  {saving
                    ? "Saving..."
                    : "Save Highlight"}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelection(null);
                    setCommentDraft("");
                    clearBrowserSelection();
                  }}
                  className="rounded-md border px-4 py-2"
                >
                  Clear Selection
                </button>
              </div>
            </div>
          ) : (
            <p className="mt-3 text-sm text-gray-500">
              Select PDF text to add a private
              reviewer highlight and comment.
            </p>
          )}
        </section>
      )}

      {!loadingAnnotations && !canEdit && !apiError && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
          This review is read-only. Existing annotations
          remain visible, but editing is disabled.
        </div>
      )}

      {/* Reviewer-specific saved annotations */}
      <section className="rounded-lg border bg-white p-5">
        <h2 className="text-lg font-semibold">
          My Review Highlights ({highlights.length})
        </h2>

        {loadingAnnotations ? (
          <p className="mt-3 text-sm text-gray-500">
            Loading saved reviewer highlights...
          </p>
        ) : highlights.length === 0 ? (
          <p className="mt-3 text-sm text-gray-500">
            No reviewer highlights saved yet.
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {highlights.map((highlight) => (
              <div
                key={highlight.id}
                className="rounded-md border border-yellow-200 bg-yellow-50 p-4"
              >
                <p className="text-xs text-gray-500">
                  Page {highlight.pageNumber}
                </p>

                <p className="mt-2 whitespace-pre-wrap text-sm">
                  {highlight.selectedText}
                </p>

                {highlight.comment && (
                  <div className="mt-3 rounded-md bg-white p-3">
                    <p className="text-xs font-semibold text-gray-600">
                      Reviewer Comment
                    </p>

                    <p className="mt-1 whitespace-pre-wrap text-sm">
                      {highlight.comment}
                    </p>
                  </div>
                )}

                {canEdit && (
                  <button
                    type="button"
                    disabled={deletingId !== null}
                    onClick={() =>
                      void removeHighlight(highlight.id)
                    }
                    className="mt-3 text-sm text-red-700 hover:underline disabled:opacity-50"
                  >
                    {deletingId === highlight.id
                      ? "Deleting..."
                      : "Remove Highlight"}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
