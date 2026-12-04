/**
 * CONTRACT: EnquiryOrchestrator (see DESIGN.md §7.3, R8-R17)
 *
 * GUARANTEES:
 *   - Persists every inbound Contact message before invoking any AI logic.
 *   - Never invokes the LLM when `Conversation.owner !== 'ai'` (human takeover
 *     or escalated conversations remain silent).
 *   - Deterministically intercepts pricing/discount/margin asks with
 *     `STANDARD_NO_PRICE_REPLY` + sets `price_flagged = true` (Pricing Firewall).
 *   - Runs outbound `containsPricingLeak` safety check on every AI reply.
 *   - Progressively upserts Leads (`Partial` -> `New` or `Unsupported`) based on
 *     the Lab's Service `IntakeQuestion[]` schema.
 *   - Escalates ungrounded questions or LLM failures without fabricating answers.
 *
 * EXPECTS:
 *   - `pool` connected as `cflabs_app_role`, explicit `LabScope`, and injected
 *     `LlmClient` (defaults to Gemini if `GEMINI_API_KEY` is set, else fallback).
 *
 * DOES NOT:
 *   - Read pricing tables, calculate quotes, or call external channel webhooks directly.
 */

import type { Pool } from "pg";
import { withLabTransaction } from "@/db/client";
import {
  listServices,
  searchLabGrounding,
  type GroundingSearchResult,
  type ServiceRecord,
} from "@/modules/catalog";
import {
  enrichContactFromIntake,
  findOrCreateContact,
  recordChannelOptOut,
} from "@/modules/crm";
import {
  appendInboundMessage,
  appendOutboundMessage,
  escalateConversation,
  findOrCreateConversation,
  flagConversationPrice,
  getConversationMessages,
  type ConversationRecord,
  type MessageRecord,
} from "@/modules/inbox";
import {
  getLeadByConversation,
  upsertProgressiveLead,
  type LeadRecord,
} from "@/modules/leads";
import { handleOnboardingGateTurn } from "@/modules/onboarding";
import type { OnboardingDraft, OnboardingState } from "@/modules/onboarding/domain";
import type { ChannelKind, ConversationOwner } from "@/db/schema";
import type { LabScope } from "@/shared/scope";
import {
  containsPricingLeak,
  detectHumanRequest,
  detectOptOutCommand,
  detectPriceIntent,
  evaluateIntakeProgress,
  STANDARD_ESCALATION_REPLY,
  STANDARD_NO_PRICE_REPLY,
  STANDARD_OPT_OUT_REPLY,
} from "./domain";
import { resolveDefaultLlmClient, type LlmClient } from "./llm-client";

export interface HandleInboundEnquiryInput {
  labName: string;
  channel: ChannelKind;
  body: string;
  conversationId?: string;
  contactId?: string;
  contactName?: string;
  companyName?: string;
  phoneE164?: string | null;
  email?: string | null;
  externalMessageId?: string | null;
}

export interface OnboardingSnapshot {
  verificationStatus: "confirmed" | "unconfirmed";
  awaitingStaffReview: boolean;
  state: OnboardingState | null;
  captured: OnboardingDraft;
}

export interface EnquiryTurnResult {
  conversation: ConversationRecord;
  inboundMessage: MessageRecord;
  outboundMessage: MessageRecord | null;
  lead: LeadRecord | null;
  aiReplied: boolean;
  action:
    | "silenced_by_owner"
    | "opt_out_recorded"
    | "price_firewall_refusal"
    | "human_requested"
    | "onboarding_prompt"
    | "onboarding_unregistered_escalated"
    | "onboarding_max_retries_escalated"
    | "faq_answer"
    | "intake_progress"
    | "unsupported_service"
    | "escalate";
  groundingTitles: string[];
  provider: string;
  onboarding: OnboardingSnapshot;
}

function buildOnboardingSnapshot(
  contact: {
    customerStatus: "confirmed" | "unconfirmed";
    awaitingStaffReview: boolean;
    gstinText: string | null;
    companyName: string;
    name: string;
    phoneE164: string | null;
    email: string | null;
  },
  state: OnboardingState | null,
): OnboardingSnapshot {
  const captured: OnboardingDraft = {
    ...(contact.gstinText ? { gstinText: contact.gstinText } : {}),
    ...(contact.companyName ? { companyName: contact.companyName } : {}),
    ...(contact.name ? { contactName: contact.name } : {}),
    ...(contact.phoneE164 ? { phoneE164: contact.phoneE164 } : {}),
    ...(contact.email ? { email: contact.email } : {}),
    ...(state?.draft ?? {}),
  };
  return {
    verificationStatus: contact.customerStatus,
    awaitingStaffReview: contact.awaitingStaffReview,
    state,
    captured,
  };
}

export async function handleInboundEnquiry(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  input: HandleInboundEnquiryInput,
  llmClient: LlmClient = resolveDefaultLlmClient(),
): Promise<EnquiryTurnResult> {
  const trimmedBody = input.body.trim();
  const systemReadScope: LabScope = {
    labId: scope.labId,
    actorId: "00000000-0000-0000-0000-000000000000",
    role: "lab_admin",
  };

  // Pre-LLM TX: Resolve Contact + Conversation + persist inbound message + run
  // deterministic guards (opt-out, takeover, price firewall, human request)
  // AND preload grounding context for confirmed customers in ONE transaction.
  const preTx = await withLabTransaction(pool, scope, async (tx) => {
    const contact = await findOrCreateContact(
      pool,
      scope,
      {
        contactId: input.contactId,
        name: input.contactName,
        companyName: input.companyName,
        phoneE164: input.phoneE164,
        email: input.email,
      },
      tx,
    );

    const conversation = await findOrCreateConversation(
      pool,
      scope,
      {
        contactId: contact.id,
        channel: input.channel,
        conversationId: input.conversationId,
      },
      tx,
    );

    const inboundMessage = await appendInboundMessage(
      pool,
      scope,
      {
        conversationId: conversation.id,
        body: trimmedBody,
        externalMessageId: input.externalMessageId,
      },
      tx,
    );

    const existingLead = await getLeadByConversation(pool, scope, conversation.id, tx);
    const initialOnboarding = buildOnboardingSnapshot(
      contact,
      conversation.onboardingState,
    );

    // 1b. Immediate Marketing Consent Opt-Out (`STOP` / `UNSUBSCRIBE`, R22.1)
    if (
      (input.channel === "whatsapp" || input.channel === "email") &&
      detectOptOutCommand(input.body)
    ) {
      await recordChannelOptOut(pool, scope, contact.id, input.channel, tx);
      const outboundMessage = await appendOutboundMessage(
        pool,
        scope,
        {
          conversationId: conversation.id,
          authorType: "ai",
          body: STANDARD_OPT_OUT_REPLY,
          metadata: { action: "opt_out_recorded", channel: input.channel },
        },
        tx,
      );
      return {
        earlyResult: {
          conversation,
          inboundMessage,
          outboundMessage,
          lead: existingLead,
          aiReplied: true,
          action: "opt_out_recorded" as const,
          groundingTitles: [],
          provider: "deterministic-consent-guard",
          onboarding: initialOnboarding,
        },
      };
    }

    // 2. Respect Takeover Exclusivity (R14)
    if (conversation.owner !== "ai") {
      return {
        earlyResult: {
          conversation,
          inboundMessage,
          outboundMessage: null,
          lead: existingLead,
          aiReplied: false,
          action: "silenced_by_owner" as const,
          groundingTitles: [],
          provider: llmClient.providerName,
          onboarding: initialOnboarding,
        },
      };
    }

    // 3. Deterministic Pricing Firewall Guard (R12)
    if (detectPriceIntent(input.body)) {
      await flagConversationPrice(pool, scope, conversation.id, tx);
      const outboundMessage = await appendOutboundMessage(
        pool,
        scope,
        {
          conversationId: conversation.id,
          authorType: "ai",
          body: STANDARD_NO_PRICE_REPLY,
          metadata: {
            action: "price_firewall_refusal",
            priceFlagged: true,
            provider: "deterministic-price-guard",
          },
        },
        tx,
      );
      return {
        earlyResult: {
          conversation: { ...conversation, priceFlagged: true },
          inboundMessage,
          outboundMessage,
          lead: existingLead,
          aiReplied: true,
          action: "price_firewall_refusal" as const,
          groundingTitles: [],
          provider: "deterministic-price-guard",
          onboarding: initialOnboarding,
        },
      };
    }

    // 4. Explicit Human Request Escalation (R14.2)
    if (detectHumanRequest(input.body)) {
      const reason = "Customer requested to speak with a human staff member";
      await escalateConversation(pool, scope, conversation.id, reason, tx);
      const outboundMessage = await appendOutboundMessage(
        pool,
        scope,
        {
          conversationId: conversation.id,
          authorType: "ai",
          body: "Of course — I've escalated your conversation to our lab team with full context. A staff member will reply shortly.",
          metadata: { action: "human_requested", escalationReason: reason },
        },
        tx,
      );
      return {
        earlyResult: {
          conversation: { ...conversation, owner: "escalated" as const, escalationReason: reason },
          inboundMessage,
          outboundMessage,
          lead: existingLead,
          aiReplied: true,
          action: "human_requested" as const,
          groundingTitles: [],
          provider: "deterministic-escalation-guard",
          onboarding: initialOnboarding,
        },
      };
    }

    // For already-confirmed contacts, preload grounding + history inside this
    // same transaction so no extra transaction is needed before the LLM call.
    let preloaded: {
      allActiveServices: ServiceRecord[];
      grounding: GroundingSearchResult;
      priorMessages: MessageRecord[];
    } | null = null;

    if (contact.customerStatus === "confirmed") {
      const allActiveServices = await listServices(
        pool,
        systemReadScope,
        { activeOnly: true },
        tx,
      );
      const grounding = await searchLabGrounding(pool, scope, trimmedBody, 5, tx);
      const priorMessages = await getConversationMessages(
        pool,
        scope,
        conversation.id,
        tx,
      );
      preloaded = { allActiveServices, grounding, priorMessages };
    }

    return {
      earlyResult: null,
      contact,
      conversation,
      inboundMessage,
      existingLead,
      preloaded,
    };
  });

  if (preTx.earlyResult) {
    return preTx.earlyResult;
  }

  const { contact, conversation, inboundMessage, existingLead, preloaded } = preTx;

  // 4b. Legal AI Customer Onboarding Gate (R1-R9) — strictly after R2.1 guards
  let activeContact = contact;
  let activeConversation = conversation;
  let enquiryMessageText = trimmedBody;
  let onboardingPrefix: string | null = null;

  if (activeContact.customerStatus !== "confirmed") {
    const gateOutcome = await handleOnboardingGateTurn(
      pool,
      scope,
      {
        labName: input.labName,
        contact: activeContact,
        conversation: activeConversation,
        latestMessage: enquiryMessageText,
      },
      llmClient,
    );

    if (gateOutcome.status === "awaiting_details") {
      const outboundMessage = await appendOutboundMessage(pool, scope, {
        conversationId: activeConversation.id,
        authorType: "ai",
        body: gateOutcome.reply,
        metadata: {
          action: "onboarding_prompt",
          attempts: gateOutcome.onboardingState.attempts,
          unregisteredFlow: gateOutcome.onboardingState.unregisteredFlow,
        },
      });
      return {
        conversation: gateOutcome.conversation,
        inboundMessage,
        outboundMessage,
        lead: existingLead,
        aiReplied: true,
        action: "onboarding_prompt",
        groundingTitles: [],
        provider: "legal-ai-onboarding-gate",
        onboarding: buildOnboardingSnapshot(
          {
            ...activeContact,
            companyName: gateOutcome.conversation.companyName,
            name: gateOutcome.conversation.contactName,
          },
          gateOutcome.onboardingState,
        ),
      };
    }

    if (gateOutcome.status === "escalated_unregistered") {
      const outboundMessage = await appendOutboundMessage(pool, scope, {
        conversationId: activeConversation.id,
        authorType: "ai",
        body: gateOutcome.reply,
        metadata: {
          action: "onboarding_unregistered_escalated",
          escalationReason: gateOutcome.escalationReason,
        },
      });
      return {
        conversation: gateOutcome.conversation,
        inboundMessage,
        outboundMessage,
        lead: existingLead,
        aiReplied: true,
        action: "onboarding_unregistered_escalated",
        groundingTitles: [],
        provider: "legal-ai-onboarding-gate",
        onboarding: buildOnboardingSnapshot(
          {
            ...activeContact,
            companyName: gateOutcome.conversation.companyName,
            name: gateOutcome.conversation.contactName,
            customerStatus: "unconfirmed",
            awaitingStaffReview: true,
          },
          gateOutcome.onboardingState,
        ),
      };
    }

    if (gateOutcome.status === "escalated_max_retries") {
      const outboundMessage = await appendOutboundMessage(pool, scope, {
        conversationId: activeConversation.id,
        authorType: "ai",
        body: gateOutcome.reply,
        metadata: {
          action: "onboarding_max_retries_escalated",
          escalationReason: gateOutcome.escalationReason,
        },
      });
      return {
        conversation: gateOutcome.conversation,
        inboundMessage,
        outboundMessage,
        lead: existingLead,
        aiReplied: true,
        action: "onboarding_max_retries_escalated",
        groundingTitles: [],
        provider: "legal-ai-onboarding-gate",
        onboarding: buildOnboardingSnapshot(
          activeContact,
          gateOutcome.onboardingState,
        ),
      };
    }

    // status === "confirmed_continue"
    activeContact = gateOutcome.contact;
    activeConversation = gateOutcome.conversation;
    onboardingPrefix = gateOutcome.onboardingNote;

    if (!gateOutcome.effectiveEnquiryMessage) {
      const welcomeReply = `${onboardingPrefix ? `${onboardingPrefix} ` : ""}How can I assist you with food testing services or lab questions today?`;
      const outboundMessage = await appendOutboundMessage(pool, scope, {
        conversationId: activeConversation.id,
        authorType: "ai",
        body: welcomeReply,
        metadata: { action: "faq_answer", onboardingCompleted: true },
      });
      return {
        conversation: activeConversation,
        inboundMessage,
        outboundMessage,
        lead: existingLead,
        aiReplied: true,
        action: "faq_answer",
        groundingTitles: [],
        provider: "legal-ai-onboarding-gate",
        onboarding: buildOnboardingSnapshot(activeContact, null),
      };
    }

    // Carry forward preserved opening enquiry into Enquiry AI on the same turn (R6)
    enquiryMessageText = gateOutcome.effectiveEnquiryMessage;
  }

  const confirmedOnboarding = buildOnboardingSnapshot(
    activeContact,
    activeConversation.onboardingState,
  );

  // 5. Retrieve strictly Lab-scoped Services & Knowledge Base (reuse preloaded TX data when available)
  const { allActiveServices, grounding, priorMessages } = preloaded
    ? preloaded
    : await withLabTransaction(pool, scope, async (tx) => {
        const activeServices = await listServices(
          pool,
          systemReadScope,
          { activeOnly: true },
          tx,
        );
        const foundGrounding = await searchLabGrounding(
          pool,
          scope,
          enquiryMessageText,
          5,
          tx,
        );
        const messagesList = await getConversationMessages(
          pool,
          scope,
          activeConversation.id,
          tx,
        );
        return {
          allActiveServices: activeServices,
          grounding: foundGrounding,
          priorMessages: messagesList,
        };
      });

  const history = priorMessages
    .slice(0, -1) // exclude latest inbound already passed separately
    .map((m) => ({
      role: (m.direction === "inbound" ? "user" : "assistant") as "user" | "assistant",
      content: m.body,
    }));

  // 6. Invoke LlmClient (fail closed to escalation on provider error; 0 DB tx held)
  let decision;
  try {
    decision = await llmClient.generateEnquiryDecision({
      labName: input.labName,
      latestMessage: enquiryMessageText,
      history,
      allActiveServices,
      matchedKnowledge: grounding.knowledge,
      activeLead: existingLead
        ? {
            serviceId: existingLead.serviceId,
            status: existingLead.status,
            intakeAnswers: existingLead.intakeAnswers,
          }
        : null,
    });
  } catch (err) {
    const reason =
      err instanceof Error ? `LLM unavailable: ${err.message}` : "LLM unavailable";
    const outboundMessage = await withLabTransaction(pool, scope, async (tx) => {
      await escalateConversation(pool, scope, activeConversation.id, reason, tx);
      return appendOutboundMessage(
        pool,
        scope,
        {
          conversationId: activeConversation.id,
          authorType: "ai",
          body: STANDARD_ESCALATION_REPLY,
          metadata: { action: "escalate", escalationReason: reason },
        },
        tx,
      );
    });
    return {
      conversation: { ...activeConversation, owner: "escalated", escalationReason: reason },
      inboundMessage,
      outboundMessage,
      lead: existingLead,
      aiReplied: true,
      action: "escalate",
      groundingTitles: [],
      provider: llmClient.providerName,
      onboarding: confirmedOnboarding,
    };
  }

  // 7-9. Post-LLM TX: Apply pricing leak check, contact enrichment, escalation/lead
  // upsert, and outbound AI message atomically in ONE transaction.
  let finalReply = onboardingPrefix
    ? `${onboardingPrefix}\n\n${decision.reply}`
    : decision.reply;
  let priceFlagged = activeConversation.priceFlagged;
  const leakedPrice = containsPricingLeak(finalReply);
  if (leakedPrice) {
    finalReply = STANDARD_NO_PRICE_REPLY;
    priceFlagged = true;
  }

  const postTx = await withLabTransaction(pool, scope, async (tx) => {
    if (leakedPrice) {
      await flagConversationPrice(pool, scope, activeConversation.id, tx);
    }

    if (decision.extractedContact) {
      await enrichContactFromIntake(
        pool,
        scope,
        activeContact.id,
        decision.extractedContact,
        tx,
      );
    }

    let updatedLead = existingLead;
    let updatedOwner: ConversationOwner = activeConversation.owner;
    let escalationReason = activeConversation.escalationReason;

    if (decision.action === "escalate") {
      escalationReason =
        decision.escalationReason || "Ungrounded query escalated to lab team";
      updatedOwner = "escalated";
      finalReply = STANDARD_ESCALATION_REPLY;
      await escalateConversation(
        pool,
        scope,
        activeConversation.id,
        escalationReason,
        tx,
      );
    } else if (decision.action === "unsupported_service") {
      updatedLead = await upsertProgressiveLead(
        pool,
        scope,
        {
          conversationId: activeConversation.id,
          customerId: activeContact.customerId,
          contactId: activeContact.id,
          serviceId: null,
          requestedServiceText:
            decision.requestedServiceText || enquiryMessageText.slice(0, 140),
          status: "Unsupported",
          newAnswers: decision.extractedAnswers,
          sourceChannel: input.channel,
        },
        tx,
      );
    } else if (decision.action === "intake_progress" && decision.matchedServiceId) {
      const matchedService = allActiveServices.find(
        (s) => s.id === decision.matchedServiceId,
      );
      if (matchedService) {
        const evaluation = evaluateIntakeProgress(
          matchedService.intakeQuestions,
          existingLead?.intakeAnswers ?? {},
          decision.extractedAnswers,
        );
        updatedLead = await upsertProgressiveLead(
          pool,
          scope,
          {
            conversationId: activeConversation.id,
            customerId: activeContact.customerId,
            contactId: activeContact.id,
            serviceId: matchedService.id,
            requestedServiceText: matchedService.name,
            status: evaluation.isComplete ? "New" : "Partial",
            newAnswers: evaluation.mergedAnswers,
            sourceChannel: input.channel,
          },
          tx,
        );
      }
    }

    const outboundMessage = await appendOutboundMessage(
      pool,
      scope,
      {
        conversationId: activeConversation.id,
        authorType: "ai",
        body: finalReply,
        metadata: {
          action: decision.action,
          groundingTitles: decision.groundingTitles,
          leadStatus: updatedLead?.status ?? null,
          provider: llmClient.providerName,
        },
      },
      tx,
    );

    return { updatedLead, updatedOwner, escalationReason, outboundMessage };
  });

  return {
    conversation: {
      ...activeConversation,
      owner: postTx.updatedOwner,
      escalationReason: postTx.escalationReason,
      priceFlagged,
    },
    inboundMessage,
    outboundMessage: postTx.outboundMessage,
    lead: postTx.updatedLead,
    aiReplied: true,
    action: decision.action,
    groundingTitles: decision.groundingTitles,
    provider: llmClient.providerName,
    onboarding: confirmedOnboarding,
  };
}
