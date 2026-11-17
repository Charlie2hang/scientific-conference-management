
import { readFile } from "node:fs/promises";
import { validatePdf } from "../src/lib/pdf/validate";

async function main() {
  const filePath = process.argv[2];

  if (!filePath) {
    console.error(
      'Usage: npx tsx scripts/check-pdf.ts "path/to/file.pdf"'
    );
    process.exitCode = 1;
    return;
  }

  try {
    const buffer = await readFile(filePath);
    const result = await validatePdf(buffer);

    console.log(JSON.stringify(result, null, 2));

    if (!result.valid) {
      process.exitCode = 1;
    }
  } catch (error) {
    console.error("Failed to read the file:", error);
    process.exitCode = 1;
  }
}

void main();
