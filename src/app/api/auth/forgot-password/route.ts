import { NextResponse } from "next/server";
import { requestPasswordReset } from "@/modules/identity";
import { getAppPool, handleRouteError } from "@/shared/http";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { rawToken } = await requestPasswordReset(getAppPool(), body);

    // No transactional email provider is wired into the base plan. In
    // development (or when explicitly enabled) return the token so the reset
    // flow is testable; production callers should deliver it out-of-band.
    const exposeToken =
      process.env.NODE_ENV !== "production" ||
      process.env.AUTH_RESET_TOKEN_IN_RESPONSE === "1";

    return NextResponse.json({
      ok: true,
      ...(exposeToken && rawToken ? { resetToken: rawToken } : {}),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
