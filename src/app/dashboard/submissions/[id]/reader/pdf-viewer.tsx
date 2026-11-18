
"use client";

import { useEffect, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";

import "react-pdf/dist/Page/TextLayer.css";
import "react-pdf/dist/Page/AnnotationLayer.css";

// Use the matching React-PDF worker.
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

type ApiPayload = {
  annotations?: SavedHighlight[];
  annotation?: SavedHighlight;
  error?: string;
  ok?: boolean;
};

function clamp(value: number) {
  return Math.max(0, Math.min(1, value));
}

async function readApiResponse(
  response: Response
): Promise<ApiPayload> {
  const data = (await response.json()) as ApiPayload;

  if (!response.ok) {
    throw new Error(
      data.error || `HTTP ${response.status}`
    );
  }

  return data;
}

export default function PdfViewer({
  submissionId,
  readOnly,
}: {
  submissionId: string;
  readOnly: boolean;
}) {
  // PDF viewer state
  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [zoom, setZoom] = useState(1);

  const [pdfError, setPdfError] = useState("");
  const [apiError, setApiError] = useState("");

  // Annotation state
  const [selection, setSelection] =
    useState<PendingSelection | null>(null);

  const [commentDraft, setCommentDraft] = useState("");

  const [highlights, setHighlights] =
    useState<SavedHighlight[]>([]);

  const [loadingAnnotations, setLoadingAnnotations] =
    useState(true);

  const [saving, setSaving] = useState(false);

  const [deletingId, setDeletingId] =
    useState<string | null>(null);

  // DOM references
  const pageRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Authorized API endpoints
  const fileUrl =
    `/api/submissions/${submissionId}/pdf/view`;

  const annotationUrl =
    `/api/submissions/${submissionId}/annotations`;

  // --------------------------------------------------
  // Load annotations from PostgreSQL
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

        if (!controller.signal.aborted) {
          setHighlights(data.annotations ?? []);
        }
      } catch (caught) {
        if (!controller.signal.aborted) {
          setApiError(
            caught instanceof Error
              ? caught.message
              : "Could not load saved highlights."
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
  // Text selection
  // --------------------------------------------------

  function clearBrowserSelection() {
    window.getSelection()?.removeAllRanges();
  }

  function handleTextSelection() {
    // Submitted papers are read-only.
    // Native browser text selection still works.
    if (readOnly) {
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

    // Convert browser coordinates to page-relative values.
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

    setSelection({
      pageNumber,
      selectedText,
      rects,
    });

    setCommentDraft("");
    setApiError("");
  }

  // --------------------------------------------------
  // Save annotation to PostgreSQL
  // --------------------------------------------------

  async function addHighlight() {
    if (
      readOnly ||
      !selection ||
      saving ||
      loadingAnnotations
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

      const data = await readApiResponse(response);

      if (!data.annotation) {
        throw new Error(
          "Server did not return the saved annotation."
        );
      }

      const createdAnnotation = data.annotation;

      // Update UI only after database save succeeds.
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
          : "Failed to save highlight."
      );
    } finally {
      setSaving(false);
    }
  }

  // --------------------------------------------------
  // Delete annotation from PostgreSQL
  // --------------------------------------------------

  async function removeHighlight(id: string) {
    if (
      readOnly ||
      deletingId !== null ||
      saving
    ) {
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

      await readApiResponse(response);

      // Remove from UI only after successful deletion.
      setHighlights((previous) =>
        previous.filter((item) => item.id !== id)
      );
    } catch (caught) {
      setApiError(
        caught instanceof Error
          ? caught.message
          : "Failed to delete highlight."
      );
    } finally {
      setDeletingId(null);
    }
  }

  // --------------------------------------------------
  // Page and zoom controls
  // --------------------------------------------------

  function changePage(next: number) {
    setPageNumber(next);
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
  // User interface
  // --------------------------------------------------

  return (
    <div className="space-y-5">
      {/* Navigation and zoom controls */}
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

        {/* Zoom controls */}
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

      {/* Read-only information */}
      {readOnly && (
        <div
          role="status"
          className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900"
        >
          Read-only mode: You can view the PDF,
          select and copy text, and read existing
          annotations. New annotations and deletion
          are disabled.
        </div>
      )}

      {/* Scrollable PDF viewer */}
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
              readOnly
                ? undefined
                : handleTextSelection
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
              onLoadError={(loadError) =>
                setPdfError(loadError.message)
              }
              loading={
                <p>Loading PDF...</p>
              }
              error={
                <p>Unable to load PDF.</p>
              }
            >
              <Page
                pageNumber={pageNumber}
                width={Math.round(680 * zoom)}
                renderTextLayer={true}
                renderAnnotationLayer={false}
              />
            </Document>

            {/* Saved highlight overlay */}
            <div className="pointer-events-none absolute inset-0 z-10">
              {pageHighlights.flatMap(
                (highlight) =>
                  highlight.rects.map(
                    (rect, index) => (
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
                    )
                  )
              )}
            </div>
          </div>
        </div>
      </div>

      <p className="text-xs text-gray-500">
        Scroll inside the PDF area to move
        vertically. Use the horizontal scrollbar
        to view the full page when zoomed in.
      </p>

      {/* Error messages */}
      {pdfError && (
        <p
          role="alert"
          className="text-sm text-red-600"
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

      {/* Add annotation - DRAFT only */}
      {!readOnly && (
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
                  htmlFor="annotation-comment"
                  className="block text-sm font-medium"
                >
                  Comment (optional)
                </label>

                <textarea
                  id="annotation-comment"
                  value={commentDraft}
                  onChange={(event) =>
                    setCommentDraft(
                      event.target.value
                    )
                  }
                  maxLength={2000}
                  rows={3}
                  placeholder="Write a comment about this passage..."
                  className="mt-2 w-full rounded-md border border-gray-300 p-3 text-sm"
                />
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() =>
                    void addHighlight()
                  }
                  disabled={
                    saving ||
                    loadingAnnotations
                  }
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
              Select PDF text to create a
              highlight.
            </p>
          )}
        </section>
      )}

      {/* Existing annotations */}
      <section className="rounded-lg border bg-white p-5">
        <h2 className="text-lg font-semibold">
          Saved Highlights ({highlights.length})
        </h2>

        {readOnly && (
          <p className="mt-2 text-sm text-gray-500">
            This paper has been submitted.
            Existing author-draft annotations
            are read-only.
          </p>
        )}

        {loadingAnnotations ? (
          <p className="mt-3 text-sm text-gray-500">
            Loading saved highlights...
          </p>
        ) : highlights.length === 0 ? (
          <p className="mt-3 text-sm text-gray-500">
            No saved highlights yet.
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {highlights.map(
              (highlight) => (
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

                  {/* Saved comment */}
                  {highlight.comment && (
                    <div className="mt-3 rounded-md bg-white p-3">
                      <p className="text-xs font-semibold text-gray-600">
                        Comment
                      </p>

                      <p className="mt-1 whitespace-pre-wrap text-sm">
                        {highlight.comment}
                      </p>
                    </div>
                  )}

                  {/* Delete only when DRAFT */}
                  {!readOnly && (
                    <button
                      type="button"
                      disabled={
                        deletingId !== null
                      }
                      onClick={() =>
                        void removeHighlight(
                          highlight.id
                        )
                      }
                      className="mt-3 text-sm text-red-700 hover:underline disabled:opacity-50"
                    >
                      {deletingId === highlight.id
                        ? "Deleting..."
                        : "Remove Highlight"}
                    </button>
                  )}
                </div>
              )
            )}
          </div>
        )}
      </section>
    </div>
  );
}
