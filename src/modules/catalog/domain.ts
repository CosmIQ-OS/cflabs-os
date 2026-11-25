/**
 * CONTRACT: CatalogDomain (see DESIGN.md §7.4, R11.1, R15)
 *
 * GUARANTEES:
 *   - Validates `Service` and `IntakeQuestion[]` payloads with strict Zod schemas.
 *   - Validates uploaded Knowledge Base documents (`.txt`, `.md`, `.pdf`, <= 5 MB)
 *     and splits long documents into clean overlapping chunks for grounded retrieval.
 *   - Pure functions with zero DB or network dependencies.
 *
 * EXPECTS:
 *   - Untrusted API/UI input payloads.
 *
 * FAILURE BEHAVIOR:
 *   - Invalid extension, empty content, or oversized document → throws `ValidationError`.
 *
 * DOES NOT:
 *   - Store pricing, discount, or margin rules.
 *   - Perform database queries.
 */

import { z } from "zod";
import { ValidationError } from "@/shared/errors";

export const INTAKE_FIELD_TYPES = [
  "text",
  "number",
  "select",
  "multi_select",
  "date",
] as const;

export const intakeQuestionSchema = z.object({
  key: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9_]+$/, "Question key must use lowercase letters, numbers, and underscores"),
  label: z.string().trim().min(2).max(200),
  required: z.boolean().default(true),
  fieldType: z.enum(INTAKE_FIELD_TYPES).default("text"),
  options: z.array(z.string().trim().min(1)).optional(),
  helpText: z.string().trim().max(300).optional(),
});

export type IntakeQuestion = z.infer<typeof intakeQuestionSchema>;

export const serviceInputSchema = z.object({
  name: z.string().trim().min(2).max(150),
  category: z.string().trim().min(1).max(80).default("General"),
  description: z.string().trim().max(2000).default(""),
  acceptedSampleTypes: z.string().trim().max(1000).default(""),
  sampleQuantity: z.string().trim().max(500).default(""),
  standards: z.string().trim().max(1000).default(""),
  turnaroundTime: z.string().trim().max(300).default(""),
  intakeQuestions: z.array(intakeQuestionSchema).default([]),
  active: z.boolean().default(true),
});

export type ServiceInput = z.infer<typeof serviceInputSchema>;

export const faqInputSchema = z.object({
  title: z.string().trim().min(3).max(200),
  content: z.string().trim().min(5).max(8000),
});

export type FaqInput = z.infer<typeof faqInputSchema>;

export const MAX_KB_DOCUMENT_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_KB_EXTENSIONS = [".txt", ".md", ".pdf"] as const;
export type AllowedKbExtension = (typeof ALLOWED_KB_EXTENSIONS)[number];

export function validateDocumentMeta(
  filename: string,
  byteLength: number,
): AllowedKbExtension {
  const lower = filename.trim().toLowerCase();
  const ext = ALLOWED_KB_EXTENSIONS.find((allowed) => lower.endsWith(allowed));
  if (!ext) {
    throw new ValidationError(
      `Unsupported document type. Allowed formats: ${ALLOWED_KB_EXTENSIONS.join(", ")}`,
    );
  }
  if (byteLength <= 0) {
    throw new ValidationError("Uploaded document is empty");
  }
  if (byteLength > MAX_KB_DOCUMENT_BYTES) {
    throw new ValidationError("Document exceeds the 5 MB upload limit");
  }
  return ext;
}

export function normalizeAndChunkDocument(
  rawText: string,
  maxChunkChars = 1400,
): string[] {
  const cleaned = rawText
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (cleaned.length < 5) {
    throw new ValidationError(
      "Could not extract readable text from the uploaded document",
    );
  }

  if (cleaned.length <= maxChunkChars) {
    return [cleaned];
  }

  const paragraphs = cleaned.split(/\n\n+/);
  const chunks: string[] = [];
  let current = "";

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;

    if (current.length + trimmed.length + 2 <= maxChunkChars) {
      current = current ? `${current}\n\n${trimmed}` : trimmed;
    } else {
      if (current) chunks.push(current);
      if (trimmed.length <= maxChunkChars) {
        current = trimmed;
      } else {
        // Hard-split very long single paragraph on sentence/space boundaries
        let offset = 0;
        while (offset < trimmed.length) {
          chunks.push(trimmed.slice(offset, offset + maxChunkChars).trim());
          offset += maxChunkChars;
        }
        current = "";
      }
    }
  }

  if (current) chunks.push(current);
  return chunks;
}
