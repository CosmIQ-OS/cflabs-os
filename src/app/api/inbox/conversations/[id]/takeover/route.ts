import { NextResponse } from "next/server";
import { resolveSession } from "@/modules/identity";
import { takeOverConversation } from "@/modules/inbox";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const conversation = await takeOverConversation(pool, scope, id);
    return NextResponse.json({ conversation });
  } catch (err) {
    return handleRouteError(err);
  }
}
