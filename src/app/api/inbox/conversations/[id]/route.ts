import { NextResponse } from "next/server";
import { resolveSession } from "@/modules/identity";
import { getConversationMessages } from "@/modules/inbox";
import { getLeadByConversation } from "@/modules/leads";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";
import { assertPermission } from "@/shared/scope";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    assertPermission(scope, "inbox:read");

    const [messages, lead] = await Promise.all([
      getConversationMessages(pool, scope, id),
      getLeadByConversation(pool, scope, id),
    ]);
    return NextResponse.json({ messages, lead });
  } catch (err) {
    return handleRouteError(err);
  }
}
