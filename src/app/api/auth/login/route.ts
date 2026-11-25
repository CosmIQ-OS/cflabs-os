import { NextResponse } from "next/server";
import { loginUser } from "@/modules/identity";
import {
  attachSessionCookie,
  getAppPool,
  handleRouteError,
} from "@/shared/http";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { rawToken, context } = await loginUser(getAppPool(), body);
    const response = NextResponse.json({
      user: context.user,
      activeLab: context.activeLab,
    });
    attachSessionCookie(response, rawToken);
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
