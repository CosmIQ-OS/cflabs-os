import { NextResponse } from "next/server";
import { createService, listServices } from "@/modules/catalog";
import { resolveSession } from "@/modules/identity";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";

export async function GET() {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const items = await listServices(pool, scope);
    return NextResponse.json({ services: items });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const body = await request.json();
    const created = await createService(pool, scope, body);
    return NextResponse.json({ service: created }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
