import { NextResponse } from "next/server";
import { resolveSession } from "@/modules/identity";
import { listLeads } from "@/modules/leads";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";

export async function GET() {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const leads = await listLeads(pool, scope);
    return NextResponse.json({ leads });
  } catch (err) {
    return handleRouteError(err);
  }
}
