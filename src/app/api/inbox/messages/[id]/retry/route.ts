import { NextResponse } from "next/server";
import { resolveSession } from "@/modules/identity";
import { retryFailedMessage } from "@/modules/inbox";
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
    const message = await retryFailedMessage(pool, scope, id);
    return NextResponse.json({ message });
  } catch (err) {
    return handleRouteError(err);
  }
}
