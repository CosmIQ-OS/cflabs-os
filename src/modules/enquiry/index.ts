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
import { listServices, searchLabGrounding } from "@/modules/catalog";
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
  contactName?: string;
  companyName?: string;
  phoneE164?: string | null;
  email?: string | null;
  externalMessageId?: string | null;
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
    | "faq_answer"
    | "intake_progress"
    | "unsupported_service"
    | "escalate";
  groundingTitles: string[];
  provider: string;
}

export async function handleInboundEnquiry(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  input: HandleInboundEnquiryInput,
  llmClient: LlmClient = resolveDefaultLlmClient(),
): Promise<EnquiryTurnResult> {
  // 1. Resolve Contact + Conversation + persist inbound message first
  const contact = await findOrCreateContact(pool, scope, {
    name: input.contactName,
    companyName: input.companyName,
    phoneE164: input.phoneE164,
    email: input.email,
  });

  const conversation = await findOrCreateConversation(pool, scope, {
    contactId: contact.id,
    channel: input.channel,
    conversationId: input.conversationId,
  });

  const inboundMessage = await appendInboundMessage(pool, scope, {
    conversationId: conversation.id,
    body: input.body.trim(),
    externalMessageId: input.externalMessageId,
  });

  const existingLead = await getLeadByConversation(pool, scope, conversation.id);

  // 1b. Immediate Marketing Consent Opt-Out (`STOP` / `UNSUBSCRIBE`, R22.1)
  if (
    (input.channel === "whatsapp" || input.channel === "email") &&
    detectOptOutCommand(input.body)
  ) {
    await recordChannelOptOut(pool, scope, contact.id, input.channel);
    const outboundMessage = await appendOutboundMessage(pool, scope, {
      conversationId: conversation.id,
      authorType: "ai",
      body: STANDARD_OPT_OUT_REPLY,
      metadata: { action: "opt_out_recorded", channel: input.channel },
    });
    return {
      conversation,
      inboundMessage,
      outboundMessage,
      lead: existingLead,
      aiReplied: true,
      action: "opt_out_recorded",
      groundingTitles: [],
      provider: "deterministic-consent-guard",
    };
  }

  // 2. Respect Takeover Exclusivity (R14)
  if (conversation.owner !== "ai") {
    return {
      conversation,
      inboundMessage,
      outboundMessage: null,
      lead: existingLead,
      aiReplied: false,
      action: "silenced_by_owner",
      groundingTitles: [],
      provider: llmClient.providerName,
    };
  }

  // 3. Deterministic Pricing Firewall Guard (R12)
  if (detectPriceIntent(input.body)) {
    await flagConversationPrice(pool, scope, conversation.id);
    const outboundMessage = await appendOutboundMessage(pool, scope, {
      conversationId: conversation.id,
      authorType: "ai",
      body: STANDARD_NO_PRICE_REPLY,
      metadata: {
        action: "price_firewall_refusal",
        priceFlagged: true,
        provider: "deterministic-price-guard",
      },
    });
    return {
      conversation: { ...conversation, priceFlagged: true },
      inboundMessage,
      outboundMessage,
      lead: existingLead,
      aiReplied: true,
      action: "price_firewall_refusal",
      groundingTitles: [],
      provider: "deterministic-price-guard",
    };
  }

  // 4. Explicit Human Request Escalation (R14.2)
  if (detectHumanRequest(input.body)) {
    const reason = "Customer requested to speak with a human staff member";
    await escalateConversation(pool, scope, conversation.id, reason);
    const outboundMessage = await appendOutboundMessage(pool, scope, {
      conversationId: conversation.id,
      authorType: "ai",
      body: "Of course — I've escalated your conversation to our lab team with full context. A staff member will reply shortly.",
      metadata: { action: "human_requested", escalationReason: reason },
    });
    return {
      conversation: { ...conversation, owner: "escalated", escalationReason: reason },
      inboundMessage,
      outboundMessage,
      lead: existingLead,
      aiReplied: true,
      action: "human_requested",
      groundingTitles: [],
      provider: "deterministic-escalation-guard",
    };
  }

  // 5. Retrieve strictly Lab-scoped Services & Knowledge Base
  const systemReadScope: LabScope = {
    labId: scope.labId,
    actorId: "00000000-0000-0000-0000-000000000000",
    role: "lab_admin",
  };
  const [allActiveServices, grounding, priorMessages] = await Promise.all([
    listServices(pool, systemReadScope, { activeOnly: true }),
    searchLabGrounding(pool, scope, input.body, 5),
    getConversationMessages(pool, scope, conversation.id),
  ]);

  const history = priorMessages
    .slice(0, -1) // exclude latest inbound already passed separately
    .map((m) => ({
      role: (m.direction === "inbound" ? "user" : "assistant") as "user" | "assistant",
      content: m.body,
    }));

  // 6. Invoke LlmClient (fail closed to escalation on provider error)
  let decision;
  try {
    decision = await llmClient.generateEnquiryDecision({
      labName: input.labName,
      latestMessage: input.body.trim(),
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
    await escalateConversation(pool, scope, conversation.id, reason);
    const outboundMessage = await appendOutboundMessage(pool, scope, {
      conversationId: conversation.id,
      authorType: "ai",
      body: STANDARD_ESCALATION_REPLY,
      metadata: { action: "escalate", escalationReason: reason },
    });
    return {
      conversation: { ...conversation, owner: "escalated", escalationReason: reason },
      inboundMessage,
      outboundMessage,
      lead: existingLead,
      aiReplied: true,
      action: "escalate",
      groundingTitles: [],
      provider: llmClient.providerName,
    };
  }

  // 7. Outbound Pricing Leak Safety Check (defense-in-depth)
  let finalReply = decision.reply;
  let priceFlagged = conversation.priceFlagged;
  if (containsPricingLeak(finalReply)) {
    await flagConversationPrice(pool, scope, conversation.id);
    finalReply = STANDARD_NO_PRICE_REPLY;
    priceFlagged = true;
  }

  // 8. Enrich Contact if details were shared during intake
  if (decision.extractedContact) {
    await enrichContactFromIntake(pool, scope, contact.id, decision.extractedContact);
  }

  // 9. Apply Escalation or Progressive Lead Capture
  let updatedLead = existingLead;
  let updatedOwner: ConversationOwner = conversation.owner;
  let escalationReason = conversation.escalationReason;

  if (decision.action === "escalate") {
    escalationReason =
      decision.escalationReason || "Ungrounded query escalated to lab team";
    updatedOwner = "escalated";
    finalReply = STANDARD_ESCALATION_REPLY;
    await escalateConversation(pool, scope, conversation.id, escalationReason);
  } else if (decision.action === "unsupported_service") {
    updatedLead = await upsertProgressiveLead(pool, scope, {
      conversationId: conversation.id,
      customerId: contact.customerId,
      contactId: contact.id,
      serviceId: null,
      requestedServiceText: decision.requestedServiceText || input.body.slice(0, 140),
      status: "Unsupported",
      newAnswers: decision.extractedAnswers,
      sourceChannel: input.channel,
    });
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
      updatedLead = await upsertProgressiveLead(pool, scope, {
        conversationId: conversation.id,
        customerId: contact.customerId,
        contactId: contact.id,
        serviceId: matchedService.id,
        requestedServiceText: matchedService.name,
        status: evaluation.isComplete ? "New" : "Partial",
        newAnswers: evaluation.mergedAnswers,
        sourceChannel: input.channel,
      });
    }
  }

  const outboundMessage = await appendOutboundMessage(pool, scope, {
    conversationId: conversation.id,
    authorType: "ai",
    body: finalReply,
    metadata: {
      action: decision.action,
      groundingTitles: decision.groundingTitles,
      leadStatus: updatedLead?.status ?? null,
      provider: llmClient.providerName,
    },
  });

  return {
    conversation: {
      ...conversation,
      owner: updatedOwner,
      escalationReason,
      priceFlagged,
    },
    inboundMessage,
    outboundMessage,
    lead: updatedLead,
    aiReplied: true,
    action: decision.action,
    groundingTitles: decision.groundingTitles,
    provider: llmClient.providerName,
  };
}
