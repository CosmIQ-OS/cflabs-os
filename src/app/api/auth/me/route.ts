import { NextResponse } from "next/server";
import { listAccessibleLabs, resolveSession } from "@/modules/identity";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";

export async function GET() {
  try {
    const token = await readSessionCookie();
    const pool = getAppPool();
    const context = await resolveSession(pool, token);
    const accessibleLabs = await listAccessibleLabs(pool, context.scope);
    return NextResponse.json({
      user: context.user,
      activeLab: context.activeLab,
      accessibleLabs,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
