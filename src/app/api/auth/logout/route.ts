import { NextResponse } from "next/server";
import { logoutSession } from "@/modules/identity";
import {
  clearSessionCookie,
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";

export async function POST() {
  try {
    const token = await readSessionCookie();
    await logoutSession(getAppPool(), token);
    const response = NextResponse.json({ ok: true });
    clearSessionCookie(response);
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
