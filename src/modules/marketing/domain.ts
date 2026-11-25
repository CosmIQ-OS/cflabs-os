/**
 * CONTRACT: MarketingDomain (Pure Domain Core — see DESIGN.md §7.7, R18-R22)
 *
 * GUARANTEES:
 *   - Pure functions with zero DB or HTTP dependencies.
 *   - `evaluateAudienceConsent` enforces Consent Supremacy: ONLY Contacts with
 *     `consent === 'opted_in'` and a valid channel address are eligible. Contacts
 *     with `opted_out` or `unknown` consent are strictly excluded and counted.
 *   - `assertTemplateReadyForLaunch` blocks unapproved WhatsApp templates.
 *   - `renderTemplate` deterministically substitutes `{{variable}}` placeholders.
 *
 * EXPECTS:
 *   - Lab-scoped candidate Contact list and channel/filter configuration.
 *
 * DOES NOT:
 *   - Send external messages or query the database.
 */

import { z } from "zod";
import type {
  ConsentState,
  MarketingChannel,
  TemplateApprovalStatus,
} from "@/db/schema";
import { ValidationError } from "@/shared/errors";

export const templateInputSchema = z.object({
  channel: z.enum(["whatsapp", "email"]),
  externalTemplateId: z.string().trim().max(120).optional().nullable(),
  name: z.string().trim().min(2).max(120),
  subject: z.string().trim().max(200).optional().nullable(),
  body: z.string().trim().min(5).max(6000),
  variables: z.array(z.string().trim().min(1)).default([]),
  approvalStatus: z.enum(["approved", "pending", "draft"]).default("draft"),
});

export const launchCampaignInputSchema = z.object({
  name: z.string().trim().min(2).max(140),
  templateId: z.string().uuid(),
  customContent: z.record(z.string()).default({}),
  audienceFilter: z.object({ tag: z.string().trim().optional() }).default({}),
  scheduledAt: z.string().datetime().optional().nullable(),
  idempotencyKey: z.string().trim().min(8).max(120),
});

export interface AudienceCandidate {
  contactId: string;
  contactName: string;
  companyName: string;
  phoneE164: string | null;
  email: string | null;
  whatsappConsent: ConsentState;
  emailConsent: ConsentState;
  customerTags: string[];
}

export interface AudienceEvaluation {
  eligible: AudienceCandidate[];
  excludedOptOutCount: number;
  excludedMissingAddressCount: number;
}

export function evaluateAudienceConsent(
  candidates: readonly AudienceCandidate[],
  channel: MarketingChannel,
  filter?: { tag?: string },
): AudienceEvaluation {
  const tagFilter = filter?.tag?.trim().toLowerCase() || null;
  const eligible: AudienceCandidate[] = [];
  let excludedOptOutCount = 0;
  let excludedMissingAddressCount = 0;

  for (const c of candidates) {
    if (
      tagFilter &&
      !c.customerTags.some((t) => t.toLowerCase() === tagFilter)
    ) {
      continue;
    }

    const address = channel === "whatsapp" ? c.phoneE164 : c.email;
    const consent =
      channel === "whatsapp" ? c.whatsappConsent : c.emailConsent;

    if (!address?.trim()) {
      excludedMissingAddressCount++;
      continue;
    }

    if (consent !== "opted_in") {
      excludedOptOutCount++;
      continue;
    }

    eligible.push(c);
  }

  return {
    eligible,
    excludedOptOutCount,
    excludedMissingAddressCount,
  };
}

export function assertTemplateReadyForLaunch(template: {
  channel: MarketingChannel;
  approvalStatus: TemplateApprovalStatus;
}): void {
  if (template.channel === "whatsapp" && template.approvalStatus !== "approved") {
    throw new ValidationError(
      "WhatsApp campaigns require a Meta-approved template before launching",
    );
  }
}

export function renderTemplate(
  body: string,
  variables: Record<string, string>,
): string {
  return body.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    const val = variables[key];
    return val !== undefined ? val : "";
  });
}
