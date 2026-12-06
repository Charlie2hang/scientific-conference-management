# AI Interaction Record

We used ChatGPT and Codex while building our Scientific Conference Management System. The prompts below are translated excerpts. The AI responses are summarized.

## Session 1 — Assigning More Than Two Reviewers

### Prompt
Could we add an "Add Reviewer" button, provide searchable reviewer selection, and automatically exclude reviewers who have already been selected in another selection field? How should we update the frontend, backend, and database to support this change?

### AI Response
The ChatGPT suggested storing one assignment per reviewer and sending a list of reviewer IDs to the server. It also pointed out that the Chair should only be able to make a decision after every assigned reviewer submits a review.

### What Your Team Did With It
- We allowed 2–20 reviewers per paper. The server checks eligibility and rejects duplicate IDs.
- During testing, we found that the Chair’s decision screen still assumed exactly two reviewers. We fixed its checks and progress display.
- We tested one paper with three reviewers. All three submitted reviews, the Chair rejected the paper, and the author saw the decision.

## Session 2 — Locking PDF Annotations After Submission

### Prompt
Please investigate and fix the possibility that reviewers can continue modifying PDF annotations after formally submitting their reviews.

### AI Response
Codex found a gap between checking permission and saving an annotation. A reviewer could submit the review while an annotation change was still in progress. The PDF viewer could also leave its editing controls active after submission.

### What Your Team Did With It
- We moved the final permission check and the annotation change into the same database transaction. We also made the viewer switch to read-only as soon as submission succeeds.
- We tested edits before and after submission. We also tested what happened when an annotation change and a final submission arrived at the same time.

## Session 3 — Checking PDFs for Selectable Text

### Prompt
Please review our current PDF upload and validation implementation against the project requirements. In particular, identify potential problems with PDF text extraction, annotation compatibility, and the handling of documents that do not contain selectable text.

### AI Response
Codex found that `pdf-parse` adds page markers to its combined text output. Our check counted those markers as text. A scanned paper could therefore pass validation even when a reviewer had nothing to highlight.

### What Your Team Did With It
- We changed the check to count the text extracted from each page. This excludes the generated markers. The validator requires at least 20 characters across the document.
- We tested image-only PDFs and malformed files. We also checked that reviewers could still highlight text in a supported PDF after zooming.