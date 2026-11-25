import { NextResponse } from "next/server";
import { resolveSession } from "@/modules/identity";
import { launchCampaign, listCampaigns } from "@/modules/marketing";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";

export async function GET() {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const campaigns = await listCampaigns(pool, scope);
    return NextResponse.json({ campaigns });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const body = await request.json();
    const result = await launchCampaign(pool, scope, body);
    return NextResponse.json(result, { status: result.deduplicated ? 200 : 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
