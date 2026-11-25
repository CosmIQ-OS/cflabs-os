import { NextResponse } from "next/server";
import { resolveSession } from "@/modules/identity";
import { sendStaffReply } from "@/modules/inbox";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const body = await request.json();
    const result = await sendStaffReply(pool, scope, id, {
      body: typeof body?.body === "string" ? body.body : "",
      templateName:
        typeof body?.templateName === "string" ? body.templateName : null,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
