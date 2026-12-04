/**
 * CONTRACT: OnboardingDomain (see Legal AI Onboarding Gate Plan §2.2, §2.3, §3.1)
 *
 * GUARANTEES:
 *   - Strictly pure (zero DB, zero network, zero env reads).
 *   - Validates and normalizes Indian 15-character GSTIN (format + mod-36 checksum),
 *     E.164 phone numbers (10-digit Indian mobile defaults to +91), emails, and
 *     Customer/Contact display names (rejecting placeholder strings).
 *   - Evaluates onboarding completeness for both registered (5 fields) and
 *     unregistered/no-GSTIN (4 fields) flows, and generates a single concise prompt
 *     for all missing or invalid fields.
 *
 * DOES NOT:
 *   - Call external GST APIs, query Postgres, or invoke LLMs.
 */

export const MAX_ONBOARDING_ATTEMPTS = 3;

export interface OnboardingDraft {
  gstinText?: string;
  companyName?: string;
  contactName?: string;
  phoneE164?: string;
  email?: string;
}

export interface OnboardingState {
  pendingOpeningEnquiry: string | null;
  attempts: number;
  unregisteredFlow: boolean;
  draft: OnboardingDraft;
  lastErrors: Partial<Record<keyof OnboardingDraft, string>>;
}

export type OnboardingFieldKey =
  | "gstinText"
  | "companyName"
  | "contactName"
  | "phoneE164"
  | "email";

export interface OnboardingEvaluation {
  mergedDraft: OnboardingDraft;
  missingFields: OnboardingFieldKey[];
  invalidFields: Partial<Record<OnboardingFieldKey, string>>;
  isComplete: boolean;
}

export interface ValidationResult {
  valid: boolean;
  normalized: string | null;
  error?: string;
}

const GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const E164_REGEX = /^\+[1-9]\d{7,14}$/;

const PLACEHOLDER_NAMES = new Set([
  "unconfirmed prospect",
  "website visitor",
  "unknown",
  "guest",
]);

export function normalizeGstin(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

function computeGstinChecksumChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const codePoint = GSTIN_CHARS.indexOf(first14[i]!);
    const factor = i % 2 === 0 ? 1 : 2;
    const product = codePoint * factor;
    const quotient = Math.floor(product / 36);
    const remainder = product % 36;
    sum += quotient + remainder;
  }
  const checkCodePoint = (36 - (sum % 36)) % 36;
  return GSTIN_CHARS[checkCodePoint]!;
}

export function validateGstin(raw: string): ValidationResult {
  const normalized = normalizeGstin(raw);
  if (!normalized) {
    return { valid: false, normalized: null, error: "GSTIN is required." };
  }
  if (!GSTIN_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized: null,
      error: "Please provide a valid 15-character Indian GSTIN (e.g., 27AAPFU0939F1ZV).",
    };
  }
  const stateCode = Number.parseInt(normalized.slice(0, 2), 10);
  if (stateCode < 1 || stateCode > 38) {
    return {
      valid: false,
      normalized: null,
      error: "GSTIN has an invalid Indian state code (first 2 digits).",
    };
  }
  const expectedCheck = computeGstinChecksumChar(normalized.slice(0, 14));
  if (normalized[14] !== expectedCheck) {
    return {
      valid: false,
      normalized: null,
      error: "GSTIN checksum is invalid — please double-check the 15-character GSTIN.",
    };
  }
  return { valid: true, normalized };
}

export function normalizePhoneE164(raw: string): ValidationResult {
  const stripped = raw.trim().replace(/[\s\-().]/g, "");
  if (!stripped) {
    return { valid: false, normalized: null, error: "Phone number is required." };
  }

  let candidate = stripped;
  if (/^[6-9]\d{9}$/.test(stripped)) {
    candidate = `+91${stripped}`;
  } else if (/^0[6-9]\d{9}$/.test(stripped)) {
    candidate = `+91${stripped.slice(1)}`;
  } else if (/^91[6-9]\d{9}$/.test(stripped)) {
    candidate = `+${stripped}`;
  } else if (/^00[1-9]\d{7,14}$/.test(stripped)) {
    candidate = `+${stripped.slice(2)}`;
  }

  if (!E164_REGEX.test(candidate)) {
    return {
      valid: false,
      normalized: null,
      error: "Please provide a valid phone number (e.g., +919876543210 or 10-digit Indian mobile).",
    };
  }

  return { valid: true, normalized: candidate };
}

export function validateEmail(raw: string): ValidationResult {
  const normalized = raw.trim().toLowerCase();
  if (!normalized || !EMAIL_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized: null,
      error: "Please provide a valid email address.",
    };
  }
  return { valid: true, normalized };
}

export function validateDisplayName(
  raw: string,
  fieldLabel: "Company Name" | "Contact Person",
): ValidationResult {
  const normalized = raw.trim().replace(/\s+/g, " ");
  if (normalized.length < 2) {
    return {
      valid: false,
      normalized: null,
      error: `${fieldLabel} must be at least 2 characters.`,
    };
  }
  if (PLACEHOLDER_NAMES.has(normalized.toLowerCase())) {
    return {
      valid: false,
      normalized: null,
      error: `Please share your actual ${fieldLabel}.`,
    };
  }
  if (EMAIL_REGEX.test(normalized) || E164_REGEX.test(normalized.replace(/[\s\-().]/g, ""))) {
    return {
      valid: false,
      normalized: null,
      error: `${fieldLabel} should be a name rather than an email or phone number.`,
    };
  }
  return { valid: true, normalized };
}

export function detectNoGstinIntent(message: string): boolean {
  const text = message.trim();
  if (!text) return false;
  return (
    /\b(no\s+gst(?:in)?|don'?t\s+have\s+(?:a\s+)?gst(?:in)?|do\s+not\s+have\s+(?:a\s+)?gst(?:in)?|without\s+gst(?:in)?|not\s+gst\s*registered|unregistered(?:\s+business|\s+company|\s+entity)?|haven'?t\s+registered\s+for\s+gst|no\s+gst\s+number)\b/i.test(
      text,
    )
  );
}

export function evaluateOnboardingState(input: {
  draft: OnboardingDraft;
  unregisteredFlow: boolean;
}): OnboardingEvaluation {
  const mergedDraft: OnboardingDraft = {};
  const missingFields: OnboardingFieldKey[] = [];
  const invalidFields: Partial<Record<OnboardingFieldKey, string>> = {};

  const requiredFields: OnboardingFieldKey[] = input.unregisteredFlow
    ? ["companyName", "contactName", "phoneE164", "email"]
    : ["gstinText", "companyName", "contactName", "phoneE164", "email"];

  for (const field of requiredFields) {
    const raw = input.draft[field];
    if (!raw || !raw.trim()) {
      missingFields.push(field);
      continue;
    }

    let check: ValidationResult;
    if (field === "gstinText") {
      check = validateGstin(raw);
    } else if (field === "phoneE164") {
      check = normalizePhoneE164(raw);
    } else if (field === "email") {
      check = validateEmail(raw);
    } else if (field === "companyName") {
      check = validateDisplayName(raw, "Company Name");
    } else {
      check = validateDisplayName(raw, "Contact Person");
    }

    if (check.valid && check.normalized) {
      mergedDraft[field] = check.normalized;
    } else {
      // Placeholder names pre-filled from DB shouldn't surface as validation errors; treat as missing.
      if (
        (field === "companyName" || field === "contactName") &&
        (PLACEHOLDER_NAMES.has(raw.trim().toLowerCase()) ||
          EMAIL_REGEX.test(raw.trim()) ||
          E164_REGEX.test(raw.trim().replace(/[\s\-().]/g, "")))
      ) {
        missingFields.push(field);
      } else {
        invalidFields[field] = check.error || "Invalid value.";
        missingFields.push(field);
      }
    }
  }

  return {
    mergedDraft,
    missingFields,
    invalidFields,
    isComplete: missingFields.length === 0 && Object.keys(invalidFields).length === 0,
  };
}

const FIELD_LABELS: Record<OnboardingFieldKey, string> = {
  gstinText: "GST Number (15-character GSTIN)",
  companyName: "Company Name",
  contactName: "Contact Person",
  phoneE164: "Phone Number",
  email: "Email Address",
};

export function buildOnboardingPrompt(input: {
  labName: string;
  evaluation: OnboardingEvaluation;
  unregisteredFlow: boolean;
  openingEnquiryAcknowledged: boolean;
  invalidGstinAttempted: boolean;
}): string {
  const lines: string[] = [];

  if (input.openingEnquiryAcknowledged) {
    lines.push(
      `Thanks for reaching out to ${input.labName} — I've noted your enquiry and will help you with it right after a quick business verification.`,
    );
  } else if (input.unregisteredFlow) {
    lines.push(
      `No problem at all if you don't have a GSTIN yet. Please share the remaining details below so our ${input.labName} team can review and assist you:`,
    );
  } else {
    lines.push(
      `Welcome to ${input.labName}! Before I can assist with testing enquiries, please complete a quick business verification.`,
    );
  }

  if (input.invalidGstinAttempted && input.evaluation.invalidFields.gstinText) {
    lines.push(
      `Note: ${input.evaluation.invalidFields.gstinText} If your business is unregistered and you do not have a GSTIN, just let me know.`,
    );
  }

  const otherInvalidEntries = Object.entries(input.evaluation.invalidFields).filter(
    ([key]) => key !== "gstinText",
  ) as Array<[OnboardingFieldKey, string]>;
  if (otherInvalidEntries.length > 0) {
    for (const [key, err] of otherInvalidEntries) {
      lines.push(`- ${FIELD_LABELS[key]}: ${err}`);
    }
  }

  const fieldsToRequest = input.evaluation.missingFields.filter(
    (f) => !(f in input.evaluation.invalidFields),
  );
  if (fieldsToRequest.length > 0 || input.evaluation.missingFields.length > 0) {
    const list =
      otherInvalidEntries.length === 0 && !input.invalidGstinAttempted
        ? input.evaluation.missingFields
        : input.evaluation.missingFields.filter(
            (f) => f === "gstinText" ? !input.invalidGstinAttempted : !(f in input.evaluation.invalidFields),
          );

    if (list.length > 0) {
      lines.push("Could you please share:");
      for (const field of list) {
        lines.push(`- ${FIELD_LABELS[field]}`);
      }
    }
  }

  lines.push("You can reply with these details in a single message in any order.");
  return lines.join("\n");
}
