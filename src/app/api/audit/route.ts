import { NextResponse } from "next/server";
import { resolveSession } from "@/modules/identity";
import { listAuditLogs } from "@/modules/observability";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";

export async function GET(request: Request) {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const { searchParams } = new URL(request.url);
    const rawLimit = Number(searchParams.get("limit") ?? 100);
    const rawOffset = Number(searchParams.get("offset") ?? 0);
    const limit = Number.isFinite(rawLimit)
      ? Math.min(Math.max(Math.trunc(rawLimit), 1), 100)
      : 100;
    const offset = Number.isFinite(rawOffset)
      ? Math.max(Math.trunc(rawOffset), 0)
      : 0;
    const entries = await listAuditLogs(pool, scope, limit, offset);
    return NextResponse.json({ entries });
  } catch (err) {
    return handleRouteError(err);
  }
}
