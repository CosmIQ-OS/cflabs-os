import { NextResponse } from "next/server";
import { findLabBySlug } from "@/modules/identity";
import { getDecryptedLabCredentials } from "@/modules/identity/credentials";
import { verifyBrevoWebhookSecret } from "@/modules/inbox/adapters/brevo-email";
import { handleBrevoEventWebhook } from "@/modules/marketing";
import { getAppPool, handleRouteError } from "@/shared/http";

export async function POST(
  request: Request,
  context: { params: Promise<{ labSlug: string }> },
) {
  try {
    const { labSlug } = await context.params;
    const pool = getAppPool();
    const lab = await findLabBySlug(pool, labSlug);
    if (!lab) {
      return NextResponse.json({ error: "Lab not found" }, { status: 404 });
    }

    const creds = await getDecryptedLabCredentials(
      pool,
      { labId: lab.id },
      "brevo",
    );
    if (!creds) {
      return NextResponse.json({ error: "Brevo not configured" }, { status: 404 });
    }

    const providedSecret =
      request.headers.get("x-cflabs-webhook-secret") ??
      new URL(request.url).searchParams.get("secret");
    if (!verifyBrevoWebhookSecret(providedSecret, creds.inboundWebhookSecret)) {
      return NextResponse.json({ error: "Invalid webhook secret" }, { status: 401 });
    }

    const payload = await request.json();
    const events = Array.isArray(payload) ? payload : [payload];
    for (const evt of events) {
      await handleBrevoEventWebhook(pool, lab.id, evt);
    }

    return NextResponse.json({ ok: true, processed: events.length });
  } catch (err) {
    return handleRouteError(err);
  }
}
