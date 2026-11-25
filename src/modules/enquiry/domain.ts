/**
 * CONTRACT: EnquiryDomain (Pure Domain Core — see DESIGN.md §7.3, R11.2, R12, R15-R17)
 *
 * GUARANTEES:
 *   - 100% pure functions with zero DB, HTTP, or LLM dependencies (testable with
 *     plain JSON data and zero mocks).
 *   - `detectPriceIntent` deterministically catches pricing/discount/margin asks.
 *   - `containsPricingLeak` catches accidental currency/discount/margin strings
 *     in any outbound AI reply before it can reach a Contact.
 *   - `evaluateIntakeProgress` deterministically computes merged intake answers,
 *     remaining required questions, and `Partial` vs `New` Lead readiness.
 *
 * EXPECTS:
 *   - Untrusted inbound message strings and Service `IntakeQuestion[]` schemas.
 *
 * DOES NOT:
 *   - Call LLMs, query databases, or perform I/O.
 */

import type { IntakeQuestion } from "@/modules/catalog/domain";

export const STANDARD_NO_PRICE_REPLY =
  "Thank you for asking! Pricing and formal quotations are prepared by our laboratory team after reviewing your testing requirements. I've flagged your enquiry for our team, and I'd be happy to capture your sample details now so they can send your quotation promptly.";

export const STANDARD_ESCALATION_REPLY =
  "I'll check with our lab team and get back to you.";

export const STANDARD_OPT_OUT_REPLY =
  "You have been unsubscribed from future marketing messages on this channel. You can still message us anytime for testing enquiries.";

const OPT_OUT_PATTERNS: readonly RegExp[] = [
  /^\s*(stop|unsubscribe|opt[\s-]?out|cancel\s+marketing|stop\s+all)\s*[.!]?\s*$/i,
];

export function detectOptOutCommand(text: string): boolean {
  return OPT_OUT_PATTERNS.some((re) => re.test(text));
}

const PRICE_INTENT_PATTERNS: readonly RegExp[] = [
  /\b(price|pricing|prices|cost|costs|rate|rates|tariff|tariffs|fee|fees|charges?)\b/i,
  /\b(quote|quotation|quotations|estimate|budget)\b/i,
  /\b(discount|discounts|margin|margins|cheaper|negotiate)\b/i,
  /\bhow\s+much\b/i,
  /(?:₹|\brs\.?\s*\d|\binr\b|\busd\b|\$\s*\d)/i,
];

const OUTBOUND_PRICE_LEAK_PATTERNS: readonly RegExp[] = [
  /(?:₹\s*\d|rs\.?\s*\d|inr\s*\d|\$\s*\d|\busd\s*\d)/i,
  /\b\d+\s*%\s*(discount|off|margin)\b/i,
];

const HUMAN_REQUEST_PATTERNS: readonly RegExp[] = [
  /\b(talk|speak|connect)\s+(to|with)\s+(a\s+)?(human|person|agent|staff|representative|manager|someone)\b/i,
  /\b(call\s+me|human\s+agent|real\s+person)\b/i,
];

export function detectPriceIntent(text: string): boolean {
  return PRICE_INTENT_PATTERNS.some((re) => re.test(text));
}

export function containsPricingLeak(outboundText: string): boolean {
  return OUTBOUND_PRICE_LEAK_PATTERNS.some((re) => re.test(outboundText));
}

export function detectHumanRequest(text: string): boolean {
  return HUMAN_REQUEST_PATTERNS.some((re) => re.test(text));
}

export interface IntakeEvaluationResult {
  mergedAnswers: Record<string, string>;
  missingRequired: IntakeQuestion[];
  nextQuestion: IntakeQuestion | null;
  isComplete: boolean;
}

export function evaluateIntakeProgress(
  questions: readonly IntakeQuestion[],
  existingAnswers: Record<string, string>,
  newAnswers: Record<string, string>,
): IntakeEvaluationResult {
  const mergedAnswers: Record<string, string> = { ...existingAnswers };

  for (const [key, val] of Object.entries(newAnswers)) {
    if (typeof val === "string" && val.trim().length > 0) {
      mergedAnswers[key] = val.trim();
    }
  }

  const missingRequired = questions.filter(
    (q) => q.required && !mergedAnswers[q.key]?.trim(),
  );
  const nextQuestion = missingRequired[0] ?? null;

  return {
    mergedAnswers,
    missingRequired,
    nextQuestion,
    isComplete: questions.length > 0 && missingRequired.length === 0,
  };
}
