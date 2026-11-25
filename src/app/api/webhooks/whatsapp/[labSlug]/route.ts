import { NextResponse } from "next/server";
import { handleInboundEnquiry } from "@/modules/enquiry";
import { findLabBySlug } from "@/modules/identity";
import { getDecryptedLabCredentials } from "@/modules/identity/credentials";
import {
  parseMetaWhatsAppWebhook,
  sendMetaWhatsAppMessage,
  verifyMetaWebhookSignature,
} from "@/modules/inbox/adapters/whatsapp-meta";
import { DuplicateEventError } from "@/shared/errors";
import { getAppPool, handleRouteError } from "@/shared/http";

export async function GET(
  request: Request,
  context: { params: Promise<{ labSlug: string }> },
) {
  try {
    const { labSlug } = await context.params;
    const pool = getAppPool();
    const lab = await findLabBySlug(pool, labSlug);
    if (!lab) return new NextResponse("Lab not found", { status: 404 });

    const creds = await getDecryptedLabCredentials(
      pool,
      { labId: lab.id },
      "meta_whatsapp",
    );
    if (!creds) {
      return new NextResponse("WhatsApp not configured", { status: 404 });
    }

    const { searchParams } = new URL(request.url);
    const mode = searchParams.get("hub.mode");
    const token = searchParams.get("hub.verify_token");
    const challenge = searchParams.get("hub.challenge");

    if (mode === "subscribe" && token === creds.verifyToken && challenge) {
      return new NextResponse(challenge, { status: 200 });
    }
    return new NextResponse("Forbidden", { status: 403 });
  } catch (err) {
    return handleRouteError(err);
  }
}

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
      "meta_whatsapp",
    );
    if (!creds) {
      return NextResponse.json(
        { error: "Meta WhatsApp credentials not configured" },
        { status: 404 },
      );
    }

    const rawBody = await request.text();
    const signature = request.headers.get("x-hub-signature-256");
    if (!verifyMetaWebhookSignature(rawBody, signature, creds.appSecret)) {
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
    }

    const payload = JSON.parse(rawBody);
    const inboundItems = parseMetaWhatsAppWebhook(payload);

    let processed = 0;
    for (const item of inboundItems) {
      try {
        const result = await handleInboundEnquiry(pool, { labId: lab.id }, {
          labName: lab.name,
          channel: "whatsapp",
          body: item.body,
          contactName: item.contactName,
          phoneE164: item.fromPhoneE164,
          externalMessageId: item.externalMessageId,
        });

        if (result.aiReplied && result.outboundMessage) {
          await sendMetaWhatsAppMessage(creds, {
            toPhoneE164: item.fromPhoneE164,
            body: result.outboundMessage.body,
          });
        }
        processed++;
      } catch (err) {
        if (err instanceof DuplicateEventError) {
          continue; // Idempotent webhook retry -> 200 OK
        }
        throw err;
      }
    }

    return NextResponse.json({ ok: true, processed });
  } catch (err) {
    return handleRouteError(err);
  }
}
