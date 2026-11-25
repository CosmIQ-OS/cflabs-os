import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveSession } from "@/modules/identity";
import { previewCampaignAudience } from "@/modules/marketing";
import { ValidationError } from "@/shared/errors";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";

const previewSchema = z.object({
  channel: z.enum(["whatsapp", "email"]),
  tag: z.string().trim().optional(),
});

export async function POST(request: Request) {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const body = await request.json();
    const parsed = previewSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError("Channel must be 'whatsapp' or 'email'");
    }
    const preview = await previewCampaignAudience(pool, scope, parsed.data);
    return NextResponse.json({ preview });
  } catch (err) {
    return handleRouteError(err);
  }
}
