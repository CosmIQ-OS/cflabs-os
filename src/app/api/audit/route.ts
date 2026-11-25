import { NextResponse } from "next/server";
import { resolveSession } from "@/modules/identity";
import { listAuditLogs } from "@/modules/observability";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";

export async function GET() {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const entries = await listAuditLogs(pool, scope);
    return NextResponse.json({ entries });
  } catch (err) {
    return handleRouteError(err);
  }
}
