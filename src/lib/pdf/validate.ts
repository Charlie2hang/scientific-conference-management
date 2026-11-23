
import { PDFParse } from "pdf-parse";

export const MAX_PDF_SIZE = 15 * 1024 * 1024;
export const MAX_PDF_PAGES = 50;

export type PdfValidationResult =
  | {
      valid: true;
      sizeBytes: number;
      pageCount: number;
      hasSelectableText: true;
      metadataAuthor: string | null;
      metadataCreator: string | null;
      metadataProducer: string | null;
      warnings: string[];
    }
  | {
      valid: false;
      reason: string;
    };

function optionalText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value.trim() || null;
}

export async function validatePdf(
  buffer: Buffer
): Promise<PdfValidationResult> {
  // Step 1: Check size.
  if (buffer.length === 0 || buffer.length > MAX_PDF_SIZE) {
    return {
      valid: false,
      reason: "PDF must be between 1 byte and 15 MB.",
    };
  }

  // Step 2: Check PDF file signature.
  if (buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
    return {
      valid: false,
      reason: "File does not have a valid PDF header.",
    };
  }

  const parser = new PDFParse({
    data: new Uint8Array(buffer),
  });

  try {
    // Step 3: Parse PDF structure and metadata.
    const result = await parser.getInfo();

    const info = result as {
      total: number;
      info?: Record<string, unknown>;
      infoData?: Record<string, unknown>;
    };

    const pageCount = info.total;

    if (
      !Number.isInteger(pageCount) ||
      pageCount < 1 ||
      pageCount > MAX_PDF_PAGES
    ) {
      return {
        valid: false,
        reason: "PDF must contain between 1 and 50 pages.",
      };
    }

    // Step 4: Count page text without the parser's generated page markers.
    const textResult = await parser.getText();
    const selectableTextLength = textResult.pages.reduce(
      (total, page) => total + page.text.trim().length,
      0
    );

    if (selectableTextLength < 20) {
      return {
        valid: false,
        reason: "PDF does not contain enough selectable text.",
      };
    }

    // Step 5: Inspect metadata for anonymity warnings.
    const metadata = info.infoData ?? info.info ?? {};

    const author = optionalText(metadata.Author);
    const creator = optionalText(metadata.Creator);
    const producer = optionalText(metadata.Producer);

    const warnings: string[] = [];

    if (author) {
      warnings.push(
        "PDF Author metadata is present. Check anonymity."
      );
    }

    if (creator) {
      warnings.push(
        "PDF Creator metadata is present. Review its content."
      );
    }

    return {
      valid: true,
      sizeBytes: buffer.length,
      pageCount,
      hasSelectableText: true,
      metadataAuthor: author,
      metadataCreator: creator,
      metadataProducer: producer,
      warnings,
    };
  
  } catch (error) {
    console.error(
      "[PDF VALIDATION] Actual parsing error:",
      error
    );

    return {
      valid: false,
      reason: "PDF could not be parsed or is corrupted.",
    };
  } finally {
    await parser.destroy();
  }

}
