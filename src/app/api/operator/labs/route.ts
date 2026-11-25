import { NextResponse } from "next/server";
import {
  listAccessibleLabs,
  provisionLab,
  resolveSession,
} from "@/modules/identity";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";

export async function GET() {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const labs = await listAccessibleLabs(pool, scope);
    return NextResponse.json({ labs });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const body = await request.json();
    const lab = await provisionLab(pool, scope, body);
    return NextResponse.json({ lab }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
