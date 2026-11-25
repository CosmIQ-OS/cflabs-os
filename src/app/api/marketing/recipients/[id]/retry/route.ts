import { NextResponse } from "next/server";
import { resolveSession } from "@/modules/identity";
import { retryFailedCampaignRecipient } from "@/modules/marketing";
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
    const recipient = await retryFailedCampaignRecipient(pool, scope, id);
    return NextResponse.json({ recipient });
  } catch (err) {
    return handleRouteError(err);
  }
}
