/**
 * CONTRACT: DocumentTextExtractor (Infrastructure Adapter for `catalog`)
 *
 * GUARANTEES:
 *   - Extracts UTF-8 text from `.txt`, `.md`, and `.pdf` buffers.
 *   - Validates file extension and size via `validateDocumentMeta` before parsing.
 *
 * EXPECTS:
 *   - Raw file buffer and original filename.
 *
 * FAILURE BEHAVIOR:
 *   - Corrupt PDF or unsupported file type → throws `ValidationError` with no side effects.
 *
 * DOES NOT:
 *   - Perform OCR on scanned image-only PDFs (known v1 limitation).
 */

import { extractText, getDocumentProxy } from "unpdf";
import { ValidationError } from "@/shared/errors";
import { validateDocumentMeta } from "./domain";

export async function extractDocumentText(
  filename: string,
  buffer: Buffer,
): Promise<string> {
  const ext = validateDocumentMeta(filename, buffer.byteLength);

  if (ext === ".txt" || ext === ".md") {
    return buffer.toString("utf8");
  }

  try {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(pdf, { mergePages: true });
    return typeof text === "string" ? text : "";
  } catch {
    throw new ValidationError(
      "Could not parse the uploaded PDF file. Please upload a valid text-based PDF, Markdown, or TXT file.",
    );
  }
}
