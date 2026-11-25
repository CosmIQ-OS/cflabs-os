import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveSession, switchActiveLab } from "@/modules/identity";
import { ValidationError } from "@/shared/errors";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";

const switchSchema = z.object({
  labId: z.string().uuid(),
});

export async function POST(request: Request) {
  try {
    const token = await readSessionCookie();
    const pool = getAppPool();
    const context = await resolveSession(pool, token);
    const body = await request.json();
    const parsed = switchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError("Valid labId UUID is required");
    }
    const activeLab = await switchActiveLab(
      pool,
      context.scope,
      token!,
      parsed.data.labId,
    );
    return NextResponse.json({ activeLab });
  } catch (err) {
    return handleRouteError(err);
  }
}
