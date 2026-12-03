import { NextResponse } from "next/server";
import { resetPassword } from "@/modules/identity";
import { getAppPool, handleRouteError } from "@/shared/http";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    await resetPassword(getAppPool(), body);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
