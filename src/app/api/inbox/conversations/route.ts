import { NextResponse } from "next/server";
import { resolveSession } from "@/modules/identity";
import { listConversations } from "@/modules/inbox";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";
import { assertPermission } from "@/shared/scope";

export async function GET() {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    assertPermission(scope, "inbox:read");
    const conversations = await listConversations(pool, scope);
    return NextResponse.json({ conversations });
  } catch (err) {
    return handleRouteError(err);
  }
}
