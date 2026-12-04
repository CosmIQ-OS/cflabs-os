/**
 * CONTRACT: OnboardingModule (see Legal AI Onboarding Gate Plan §3.1, §3.3)
 *
 * GUARANTEES:
 *   - Handles one turn of the Legal AI Customer Onboarding Gate for an
 *     `unconfirmed` Contact across WhatsApp, Email, and Web Simulator.
 *   - Pre-fills known channel/DB fields, preserves opening enquiries (R6),
 *     extracts natural-language fields via `LlmClient.extractOnboardingFields`
 *     with deterministic fallback on transport error, and persists partial
 *     progress in `core.conversations.onboarding_state`.
 *   - Deduplicates Customers by normalized GSTIN (links to existing confirmed
 *     Customer immediately; reuses/enriches existing unconfirmed Customer;
 *     confirms new valid GSTIN immediately once all 5 fields are valid).
 *   - Handles Unregistered/No-GSTIN fallback (4 fields -> `unconfirmed` +
 *     `awaitingStaffReview = true` + escalate) and 3-attempt max-retry
 *     escalation with partial details attached.
 *
 * DOES NOT:
 *   - Bypass R2.1 safety guards (caller runs those strictly before this gate).
 *   - Run Enquiry AI or Pricing Firewall checks directly.
 */

import type { Pool } from "pg";
import { withLabTransaction } from "@/db/client";
import {
  completeCustomerOnboarding,
  findCustomerByGstin,
  linkContactToCustomer,
  type ContactRecord,
} from "@/modules/crm";
import {
  extractOnboardingFieldsDeterministically,
  type LlmClient,
  type OnboardingExtraction,
} from "@/modules/enquiry/llm-client";
import {
  escalateConversation,
  updateConversationOnboardingState,
  type ConversationRecord,
} from "@/modules/inbox";
import type { LabScope } from "@/shared/scope";
import {
  buildOnboardingPrompt,
  detectNoGstinIntent,
  evaluateOnboardingState,
  MAX_ONBOARDING_ATTEMPTS,
  validateGstin,
  type OnboardingDraft,
  type OnboardingState,
} from "./domain";

export interface OnboardingGateInput {
  labName: string;
  contact: ContactRecord;
  conversation: ConversationRecord;
  latestMessage: string;
}

export type OnboardingGateOutcome =
  | {
      status: "confirmed_continue";
      contact: ContactRecord;
      conversation: ConversationRecord;
      effectiveEnquiryMessage: string | null;
      onboardingNote: string | null;
    }
  | {
      status: "awaiting_details";
      conversation: ConversationRecord;
      reply: string;
      onboardingState: OnboardingState;
    }
  | {
      status: "escalated_unregistered";
      conversation: ConversationRecord;
      reply: string;
      escalationReason: string;
      onboardingState: OnboardingState;
    }
  | {
      status: "escalated_max_retries";
      conversation: ConversationRecord;
      reply: string;
      escalationReason: string;
      onboardingState: OnboardingState;
    };

const GREETING_ONLY_REGEX =
  /^(?:hi+|hello+|hey+|good\s+(?:morning|afternoon|evening)|namaste|greetings)[!.,\s]*$/i;

function isOpeningEnquiry(message: string, extraction: OnboardingExtraction): boolean {
  const trimmed = message.trim();
  if (!trimmed || GREETING_ONLY_REGEX.test(trimmed)) return false;

  // If the message already looks purely like onboarding credentials/declarations, don't treat it as a testing enquiry
  const extractedCount = [
    extraction.gstinText,
    extraction.companyName,
    extraction.contactName,
    extraction.phoneE164,
    extraction.email,
  ].filter(Boolean).length;
  if (extraction.declaresNoGstin && trimmed.length < 80) return false;
  if (extractedCount >= 2 && !/\?/.test(trimmed) && !/\b(test|testing|nabl|fssai|sample|analy|turnaround|accredit)\b/i.test(trimmed)) {
    return false;
  }

  return trimmed.length >= 6;
}

function formatPartialDetailsSummary(draft: OnboardingDraft): string {
  const parts: string[] = [];
  if (draft.gstinText) parts.push(`GSTIN: ${draft.gstinText}`);
  if (draft.companyName) parts.push(`Company: ${draft.companyName}`);
  if (draft.contactName) parts.push(`Contact: ${draft.contactName}`);
  if (draft.phoneE164) parts.push(`Phone: ${draft.phoneE164}`);
  if (draft.email) parts.push(`Email: ${draft.email}`);
  return parts.length > 0 ? parts.join(", ") : "none captured";
}

export async function handleOnboardingGateTurn(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  input: OnboardingGateInput,
  llmClient: LlmClient,
): Promise<OnboardingGateOutcome> {
  const { labName, conversation, latestMessage } = input;
  let activeContact = input.contact;
  const existingState = conversation.onboardingState;
  const isFirstTurn = existingState === null;

  // 1. Pre-fill known channel/DB fields merged with persisted draft (R5.1, R5.3)
  const baseDraft: OnboardingDraft = {
    ...(activeContact.gstinText ? { gstinText: activeContact.gstinText } : {}),
    ...(activeContact.companyName ? { companyName: activeContact.companyName } : {}),
    ...(activeContact.name ? { contactName: activeContact.name } : {}),
    ...(activeContact.phoneE164 ? { phoneE164: activeContact.phoneE164 } : {}),
    ...(activeContact.email ? { email: activeContact.email } : {}),
    ...(existingState?.draft ?? {}),
  };

  const preEval = evaluateOnboardingState({
    draft: baseDraft,
    unregisteredFlow: existingState?.unregisteredFlow ?? false,
  });

  // 2. Extract fields from latest message (LLM with deterministic fallback on transport error)
  const extractionCtx = {
    labName,
    latestMessage,
    existingDraft: preEval.mergedDraft,
    missingFields: preEval.missingFields,
  };
  let extraction: OnboardingExtraction;
  try {
    extraction = await llmClient.extractOnboardingFields(extractionCtx);
  } catch {
    extraction = extractOnboardingFieldsDeterministically(extractionCtx);
  }

  // 3. Preserve opening enquiry on first turn if enquiry-like (R6)
  const pendingOpeningEnquiry = isFirstTurn
    ? isOpeningEnquiry(latestMessage, extraction)
      ? latestMessage.trim()
      : null
    : existingState.pendingOpeningEnquiry;

  // 4. Merge newly extracted fields into draft
  const candidateDraft: OnboardingDraft = {
    ...baseDraft,
    ...(extraction.gstinText ? { gstinText: extraction.gstinText } : {}),
    ...(extraction.companyName ? { companyName: extraction.companyName } : {}),
    ...(extraction.contactName ? { contactName: extraction.contactName } : {}),
    ...(extraction.phoneE164 ? { phoneE164: extraction.phoneE164 } : {}),
    ...(extraction.email ? { email: extraction.email } : {}),
  };

  const declaresNoGstin =
    Boolean(extraction.declaresNoGstin) || detectNoGstinIntent(latestMessage);
  let unregisteredFlow = existingState?.unregisteredFlow ?? false;
  if (declaresNoGstin) {
    unregisteredFlow = true;
    delete candidateDraft.gstinText;
  }

  // 5. If GSTIN was provided and valid, check Lab's DB first (R4, R4.1)
  const gstinCheck = candidateDraft.gstinText
    ? validateGstin(candidateDraft.gstinText)
    : null;
  const invalidGstinAttempted = Boolean(
    extraction.gstinText && gstinCheck && !gstinCheck.valid,
  );

  // 5-9. Execute all post-extraction onboarding DB checks & updates in ONE transaction
  // (LLM extraction above runs strictly outside any DB transaction).
  return withLabTransaction(pool, scope, async (tx) => {
    if (gstinCheck?.valid && gstinCheck.normalized) {
      unregisteredFlow = false;
      const matchedCustomer = await findCustomerByGstin(
        pool,
        scope,
        gstinCheck.normalized,
        tx,
      );

      if (matchedCustomer && matchedCustomer.status === "confirmed") {
        // Link Contact to existing confirmed Customer, delete empty placeholder, proceed immediately!
        const contactEval = evaluateOnboardingState({
          draft: candidateDraft,
          unregisteredFlow: true,
        });
        activeContact = await linkContactToCustomer(
          pool,
          scope,
          {
            contactId: activeContact.id,
            targetCustomerId: matchedCustomer.id,
            conversationId: conversation.id,
            contactPatch: {
              name: contactEval.mergedDraft.contactName,
              phoneE164: contactEval.mergedDraft.phoneE164,
              email: contactEval.mergedDraft.email,
            },
          },
          tx,
        );
        await updateConversationOnboardingState(
          pool,
          scope,
          conversation.id,
          null,
          tx,
        );

        const updatedConv: ConversationRecord = {
          ...conversation,
          customerId: activeContact.customerId,
          companyName: activeContact.companyName,
          contactName: activeContact.name,
          customerStatus: "confirmed",
          awaitingStaffReview: false,
          onboardingState: null,
        };

        return {
          status: "confirmed_continue",
          contact: activeContact,
          conversation: updatedConv,
          effectiveEnquiryMessage: pendingOpeningEnquiry,
          onboardingNote: `Thank you! I've linked your contact to **${matchedCustomer.companyName}** (${gstinCheck.normalized}).`,
        };
      }

      if (
        matchedCustomer &&
        matchedCustomer.status === "unconfirmed" &&
        matchedCustomer.id !== activeContact.customerId
      ) {
        // Reuse & enrich existing unconfirmed Customer
        activeContact = await linkContactToCustomer(
          pool,
          scope,
          {
            contactId: activeContact.id,
            targetCustomerId: matchedCustomer.id,
            conversationId: conversation.id,
          },
          tx,
        );
        if (
          !candidateDraft.companyName ||
          candidateDraft.companyName.toLowerCase() === "unconfirmed prospect"
        ) {
          candidateDraft.companyName = matchedCustomer.companyName;
        }
      }
    }

    // 6. Evaluate completeness against required fields (5 for registered, 4 for unregistered)
    const evaluation = evaluateOnboardingState({
      draft: candidateDraft,
      unregisteredFlow,
    });

    // 7. Complete + Registered (valid GSTIN + all 5 fields) -> Instant Confirmation (R4.1, R4.2)
    if (evaluation.isComplete && !unregisteredFlow) {
      activeContact = await completeCustomerOnboarding(
        pool,
        scope,
        {
          contactId: activeContact.id,
          customerId: activeContact.customerId,
          draft: evaluation.mergedDraft,
          status: "confirmed",
          awaitingStaffReview: false,
        },
        tx,
      );
      await updateConversationOnboardingState(pool, scope, conversation.id, null, tx);

      const updatedConv: ConversationRecord = {
        ...conversation,
        customerId: activeContact.customerId,
        companyName: activeContact.companyName,
        contactName: activeContact.name,
        customerStatus: "confirmed",
        awaitingStaffReview: false,
        onboardingState: null,
      };

      return {
        status: "confirmed_continue",
        contact: activeContact,
        conversation: updatedConv,
        effectiveEnquiryMessage: pendingOpeningEnquiry,
        onboardingNote: `Thank you! Your business details for **${activeContact.companyName}** are confirmed.`,
      };
    }

    // 8. Complete + Unregistered / No-GSTIN (4 fields captured) -> Save unconfirmed + awaitingStaffReview + Escalate (R8)
    if (evaluation.isComplete && unregisteredFlow) {
      activeContact = await completeCustomerOnboarding(
        pool,
        scope,
        {
          contactId: activeContact.id,
          customerId: activeContact.customerId,
          draft: evaluation.mergedDraft,
          status: "unconfirmed",
          awaitingStaffReview: true,
        },
        tx,
      );

      const finalState: OnboardingState = {
        pendingOpeningEnquiry,
        attempts: existingState?.attempts ?? 0,
        unregisteredFlow: true,
        draft: evaluation.mergedDraft,
        lastErrors: {},
      };
      await updateConversationOnboardingState(
        pool,
        scope,
        conversation.id,
        finalState,
        tx,
      );

      const escalationReason = `Unregistered / No-GSTIN Customer awaiting staff review (${formatPartialDetailsSummary(evaluation.mergedDraft)})`;
      await escalateConversation(pool, scope, conversation.id, escalationReason, tx);

      const updatedConv: ConversationRecord = {
        ...conversation,
        customerId: activeContact.customerId,
        companyName: activeContact.companyName,
        contactName: activeContact.name,
        customerStatus: "unconfirmed",
        awaitingStaffReview: true,
        owner: "escalated",
        escalationReason,
        onboardingState: finalState,
      };

      const reply = `Thank you, ${activeContact.name}! I've saved your details for **${activeContact.companyName}** and forwarded your conversation to our ${labName} team for quick manual verification. A staff member will follow up with you shortly.`;

      return {
        status: "escalated_unregistered",
        conversation: updatedConv,
        reply,
        escalationReason,
        onboardingState: finalState,
      };
    }

    // 9. Incomplete or Invalid -> Persist state & enforce 3-attempt max-retry guardrail (R5.3, R9)
    const hadExplicitInvalidInput = Object.keys(evaluation.invalidFields).length > 0;
    const nextAttempts = isFirstTurn
      ? hadExplicitInvalidInput
        ? 1
        : 0
      : (existingState?.attempts ?? 0) + 1;

    const nextState: OnboardingState = {
      pendingOpeningEnquiry,
      attempts: nextAttempts,
      unregisteredFlow,
      draft: evaluation.mergedDraft,
      lastErrors: evaluation.invalidFields,
    };

    await updateConversationOnboardingState(
      pool,
      scope,
      conversation.id,
      nextState,
      tx,
    );

    if (nextAttempts >= MAX_ONBOARDING_ATTEMPTS) {
      const escalationReason = `Onboarding verification reached max retries (${MAX_ONBOARDING_ATTEMPTS}). Partial details captured: ${formatPartialDetailsSummary(evaluation.mergedDraft)}`;
      await escalateConversation(pool, scope, conversation.id, escalationReason, tx);

      const updatedConv: ConversationRecord = {
        ...conversation,
        customerId: activeContact.customerId,
        companyName: activeContact.companyName,
        contactName: activeContact.name,
        owner: "escalated",
        escalationReason,
        onboardingState: nextState,
      };

      const reply = `Thanks for your patience — I've escalated your conversation to our ${labName} team along with the details shared so far so a staff member can complete your verification and assist you directly.`;

      return {
        status: "escalated_max_retries",
        conversation: updatedConv,
        reply,
        escalationReason,
        onboardingState: nextState,
      };
    }

    const reply = buildOnboardingPrompt({
      labName,
      evaluation,
      unregisteredFlow,
      openingEnquiryAcknowledged: isFirstTurn && Boolean(pendingOpeningEnquiry),
      invalidGstinAttempted,
    });

    return {
      status: "awaiting_details",
      conversation: {
        ...conversation,
        customerId: activeContact.customerId,
        companyName: activeContact.companyName,
        contactName: activeContact.name,
        onboardingState: nextState,
      },
      reply,
      onboardingState: nextState,
    };
  });
}
