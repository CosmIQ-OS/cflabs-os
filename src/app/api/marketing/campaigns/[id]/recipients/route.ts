import { NextResponse } from "next/server";
import { resolveSession } from "@/modules/identity";
import { getCampaignRecipients } from "@/modules/marketing";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const recipients = await getCampaignRecipients(pool, scope, id);
    return NextResponse.json({ recipients });
  } catch (err) {
    return handleRouteError(err);
  }
}
