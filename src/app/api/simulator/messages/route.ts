import { NextResponse } from "next/server";
import { z } from "zod";
import { withLabTransaction } from "@/db/client";
import { handleInboundEnquiry } from "@/modules/enquiry";
import { resolveSession } from "@/modules/identity";
import {
  findOrCreateConversation,
  getConversationMessages,
} from "@/modules/inbox";
import { getLeadByConversation } from "@/modules/leads";
import { ValidationError } from "@/shared/errors";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";
import { assertPermission } from "@/shared/scope";

const sendSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  conversationId: z.string().uuid().optional(),
  contactId: z.string().uuid().optional(),
  contactName: z.string().trim().max(120).optional(),
  companyName: z.string().trim().max(120).optional(),
  phoneE164: z.string().trim().max(32).optional(),
  email: z.string().trim().max(160).optional(),
});

export async function GET(request: Request) {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    assertPermission(scope, "inbox:read");

    const { searchParams } = new URL(request.url);
    const conversationId = searchParams.get("conversationId");
    if (!conversationId) {
      return NextResponse.json({ messages: [], lead: null, onboarding: null });
    }

    const { messages, lead, conversation } = await withLabTransaction(
      pool,
      scope,
      async (tx) => {
        const msgs = await getConversationMessages(pool, scope, conversationId, tx);
        const ld = await getLeadByConversation(pool, scope, conversationId, tx);
        const conv = await findOrCreateConversation(
          pool,
          scope,
          {
            contactId: "",
            channel: "web_simulator",
            conversationId,
          },
          tx,
        );
        return { messages: msgs, lead: ld, conversation: conv };
      },
    );
    return NextResponse.json({
      messages,
      lead,
      onboarding: {
        verificationStatus: conversation.customerStatus,
        awaitingStaffReview: conversation.awaitingStaffReview,
        state: conversation.onboardingState,
        captured: conversation.onboardingState?.draft ?? {},
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const pool = getAppPool();
    const { scope, activeLab } = await resolveSession(
      pool,
      await readSessionCookie(),
    );
    assertPermission(scope, "inbox:act");

    const raw = await request.json();
    const parsed = sendSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ValidationError("Please enter a message to send");
    }

    const result = await handleInboundEnquiry(pool, scope, {
      labName: activeLab.name,
      channel: "web_simulator",
      body: parsed.data.body,
      conversationId: parsed.data.conversationId,
      contactId: parsed.data.contactId,
      contactName: parsed.data.contactName || undefined,
      companyName: parsed.data.companyName || undefined,
      phoneE164: parsed.data.phoneE164 || undefined,
      email: parsed.data.email || undefined,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
