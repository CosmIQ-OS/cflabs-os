import { NextResponse } from "next/server";
import { z } from "zod";
import { handleInboundEnquiry } from "@/modules/enquiry";
import { resolveSession } from "@/modules/identity";
import { getConversationMessages } from "@/modules/inbox";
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
  contactName: z.string().trim().max(120).optional(),
  companyName: z.string().trim().max(120).optional(),
});

export async function GET(request: Request) {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    assertPermission(scope, "inbox:read");

    const { searchParams } = new URL(request.url);
    const conversationId = searchParams.get("conversationId");
    if (!conversationId) {
      return NextResponse.json({ messages: [], lead: null });
    }

    const [messages, lead] = await Promise.all([
      getConversationMessages(pool, scope, conversationId),
      getLeadByConversation(pool, scope, conversationId),
    ]);
    return NextResponse.json({ messages, lead });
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
      contactName: parsed.data.contactName || "Demo Buyer",
      companyName: parsed.data.companyName || "Kerala Spice Exporters",
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
