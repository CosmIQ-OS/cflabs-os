import { NextResponse } from "next/server";
import { handleInboundEnquiry } from "@/modules/enquiry";
import { findLabBySlug } from "@/modules/identity";
import { getDecryptedLabCredentials } from "@/modules/identity/credentials";
import { updateMessageDelivery } from "@/modules/inbox";
import {
  parseBrevoInboundWebhook,
  sendBrevoEmail,
  verifyBrevoWebhookSecret,
} from "@/modules/inbox/adapters/brevo-email";
import { DuplicateEventError } from "@/shared/errors";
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
      return NextResponse.json(
        { error: "Brevo credentials not configured" },
        { status: 404 },
      );
    }

    const providedSecret =
      request.headers.get("x-cflabs-webhook-secret") ??
      new URL(request.url).searchParams.get("secret");
    if (!verifyBrevoWebhookSecret(providedSecret, creds.inboundWebhookSecret)) {
      return NextResponse.json({ error: "Invalid webhook secret" }, { status: 401 });
    }

    const payload = await request.json();
    const inboundEmails = parseBrevoInboundWebhook(payload);

    let processed = 0;
    for (const email of inboundEmails) {
      try {
        const result = await handleInboundEnquiry(pool, { labId: lab.id }, {
          labName: lab.name,
          channel: "email",
          body: email.body,
          contactName: email.fromName,
          email: email.fromEmail,
          externalMessageId: email.externalMessageId,
        });

        if (result.aiReplied && result.outboundMessage) {
          const replySubject = email.subject.toLowerCase().startsWith("re:")
            ? email.subject
            : `Re: ${email.subject || `${lab.name} Testing Enquiry`}`;

          try {
            const sent = await sendBrevoEmail(creds, {
              toEmail: email.fromEmail,
              toName: email.fromName,
              subject: replySubject,
              textContent: result.outboundMessage.body,
              inReplyTo: email.externalMessageId,
            });
            await updateMessageDelivery(
              pool,
              { labId: lab.id },
              result.outboundMessage.id,
              {
                deliveryStatus: "sent",
                externalMessageId: sent.externalMessageId,
                deliveryError: null,
              },
            );
          } catch (sendErr) {
            await updateMessageDelivery(
              pool,
              { labId: lab.id },
              result.outboundMessage.id,
              {
                deliveryStatus: "failed",
                deliveryError:
                  sendErr instanceof Error
                    ? sendErr.message
                    : "Brevo email delivery failed",
              },
            );
          }
        }
        processed++;
      } catch (err) {
        if (err instanceof DuplicateEventError) {
          continue;
        }
        throw err;
      }
    }

    return NextResponse.json({ ok: true, processed });
  } catch (err) {
    return handleRouteError(err);
  }
}
