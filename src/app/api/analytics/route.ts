import { NextResponse } from "next/server";
import { resolveSession } from "@/modules/identity";
import { getLabAnalytics } from "@/modules/observability";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";

export async function GET() {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const analytics = await getLabAnalytics(pool, scope);
    return NextResponse.json({ analytics });
  } catch (err) {
    return handleRouteError(err);
  }
}
