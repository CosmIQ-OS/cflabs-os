import { NextResponse } from "next/server";
import { resolveSession } from "@/modules/identity";
import { createTemplate, listTemplates } from "@/modules/marketing";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";

export async function GET() {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const templates = await listTemplates(pool, scope);
    return NextResponse.json({ templates });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const body = await request.json();
    const template = await createTemplate(pool, scope, body);
    return NextResponse.json({ template }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
