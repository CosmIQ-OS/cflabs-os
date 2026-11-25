/**
 * CONTRACT: SyncDomain & DataSourceReader Port (see DESIGN.md §7.8, R23-R25, R28)
 *
 * GUARANTEES:
 *   - Defines the pluggable read-only `DataSourceReader` port (CSV/Excel in v1;
 *     AWS S3/RDS plugged in at pilot onboarding without modifying domain logic).
 *   - `parseCsvText` parses RFC-4180 CSV (including quoted commas and CRLF).
 *   - `reconcileCustomerRows` and `reconcileServiceRows` partition valid rows
 *     from invalid rows with exact 1-based row numbers and field diagnostics
 *     (partial-success import, R28).
 *
 * EXPECTS:
 *   - Array of raw string-keyed row objects from any `DataSourceReader`.
 *
 * DOES NOT:
 *   - Write to external data sources or access the database.
 */

import { z } from "zod";
import type { ConsentState, SyncRowError } from "@/db/schema";

export type RawSyncRow = Record<string, string | undefined>;

export interface DataSourceReader {
  readRows(): Promise<RawSyncRow[]>;
}

export interface ValidCustomerRow {
  rowNumber: number;
  sourceId: string | null;
  companyName: string;
  gstinText: string | null;
  contactName: string;
  phoneE164: string | null;
  email: string | null;
  tags: string[];
  requestedConsent: ConsentState;
}

export interface ValidServiceRow {
  rowNumber: number;
  sourceId: string | null;
  name: string;
  category: string;
  description: string;
  acceptedSampleTypes: string;
  sampleQuantity: string;
  standards: string;
  turnaroundTime: string;
}

const emailCheck = z.string().email();

export function parseCsvText(csvText: string): RawSyncRow[] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;

  const normalized = csvText.replace(/^\uFEFF/, ""); // strip UTF-8 BOM
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i]!;
    const next = normalized[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      currentRow.push(currentField.trim());
      currentField = "";
    } else if (ch === "\r" && next === "\n") {
      currentRow.push(currentField.trim());
      rows.push(currentRow);
      currentRow = [];
      currentField = "";
      i++;
    } else if (ch === "\n") {
      currentRow.push(currentField.trim());
      rows.push(currentRow);
      currentRow = [];
      currentField = "";
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    rows.push(currentRow);
  }

  const nonEmpty = rows.filter((r) => r.some((cell) => cell.length > 0));
  if (nonEmpty.length < 2) return [];

  const headers = nonEmpty[0]!.map((h) => h.toLowerCase().replace(/\s+/g, "_"));
  return nonEmpty.slice(1).map((cells) => {
    const obj: RawSyncRow = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = cells[idx] ?? "";
    });
    return obj;
  });
}

function normalizeConsent(
  raw: string | undefined,
  fallback: ConsentState,
): ConsentState {
  const v = (raw || "").trim().toLowerCase();
  if (v === "opted_in" || v === "yes" || v === "true" || v === "1") {
    return "opted_in";
  }
  if (v === "opted_out" || v === "no" || v === "false" || v === "0") {
    return "opted_out";
  }
  return fallback;
}

export function reconcileCustomerRows(
  rawRows: readonly RawSyncRow[],
  defaultConsent: ConsentState = "unknown",
): { valid: ValidCustomerRow[]; errors: SyncRowError[] } {
  const valid: ValidCustomerRow[] = [];
  const errors: SyncRowError[] = [];

  rawRows.forEach((row, idx) => {
    const rowNumber = idx + 2; // 1-based including header row
    const companyName = (row.company_name || row.company || "").trim();
    const contactName = (row.contact_name || row.name || "").trim();
    const emailRaw = (row.email || "").trim().toLowerCase();
    const phoneRaw = (row.phone || row.phone_e164 || "").trim();

    if (!companyName) {
      errors.push({
        rowNumber,
        field: "company_name",
        message: "Missing required company_name",
      });
      return;
    }

    if (!emailRaw && !phoneRaw) {
      errors.push({
        rowNumber,
        field: "email/phone",
        message: "At least one of email or phone is required",
      });
      return;
    }

    if (emailRaw && !emailCheck.safeParse(emailRaw).success) {
      errors.push({
        rowNumber,
        field: "email",
        message: `Invalid email address '${emailRaw}'`,
      });
      return;
    }

    const phoneE164 = phoneRaw
      ? phoneRaw.startsWith("+")
        ? phoneRaw.replace(/\s+/g, "")
        : `+${phoneRaw.replace(/\D/g, "")}`
      : null;

    const tags = (row.tags || "")
      .split(/[;|,]/)
      .map((t) => t.trim())
      .filter(Boolean);

    valid.push({
      rowNumber,
      sourceId: (row.source_id || row.id || "").trim() || null,
      companyName,
      gstinText: (row.gstin || row.gstin_text || "").trim().toUpperCase() || null,
      contactName: contactName || companyName,
      phoneE164,
      email: emailRaw || null,
      tags,
      requestedConsent: normalizeConsent(row.marketing_consent || row.consent, defaultConsent),
    });
  });

  return { valid, errors };
}

export function reconcileServiceRows(
  rawRows: readonly RawSyncRow[],
): { valid: ValidServiceRow[]; errors: SyncRowError[] } {
  const valid: ValidServiceRow[] = [];
  const errors: SyncRowError[] = [];

  rawRows.forEach((row, idx) => {
    const rowNumber = idx + 2;
    const name = (row.name || row.service_name || "").trim();
    if (!name) {
      errors.push({
        rowNumber,
        field: "name",
        message: "Missing required service name",
      });
      return;
    }

    valid.push({
      rowNumber,
      sourceId: (row.source_id || row.id || "").trim() || null,
      name,
      category: (row.category || "General").trim() || "General",
      description: (row.description || "").trim(),
      acceptedSampleTypes: (row.accepted_sample_types || "").trim(),
      sampleQuantity: (row.sample_quantity || "").trim(),
      standards: (row.standards || "").trim(),
      turnaroundTime: (row.turnaround_time || "").trim(),
    });
  });

  return { valid, errors };
}
