/**
 * CONTRACT: BrevoEmailAdapter (Infrastructure Adapter — see DESIGN.md §7.2, R8.2)
 *
 * GUARANTEES:
 *   - `verifyBrevoWebhookSecret` compares webhook secret with timing-safe equality.
 *   - `parseBrevoInboundWebhook` extracts inbound enquiry emails (`MessageId`,
 *     sender email/name, subject, plain text body) from Brevo Inbound Parse payloads.
 *   - `sendBrevoEmail` sends transactional replies via Brevo `/v3/smtp/email`
 *     with `In-Reply-To` and `References` headers for clean email threading.
 *
 * EXPECTS:
 *   - Per-Lab `BrevoConfig` decrypted from `core.lab_credentials`.
 *
 * FAILURE BEHAVIOR:
 *   - Non-2xx Brevo API response → throws `TransportError`.
 *
 * DOES NOT:
 *   - Run IMAP/SMTP polling or access the database.
 */

import crypto from "node:crypto";
import type { BrevoConfig } from "@/modules/identity/credentials";
import { TransportError } from "@/shared/errors";

export interface ParsedBrevoInboundEmail {
  externalMessageId: string;
  fromEmail: string;
  fromName: string;
  subject: string;
  body: string;
}

export function verifyBrevoWebhookSecret(
  providedSecret: string | null,
  expectedSecret: string,
): boolean {
  if (!providedSecret) return false;
  const a = Buffer.from(providedSecret, "utf8");
  const b = Buffer.from(expectedSecret, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function parseBrevoInboundWebhook(
  payload: unknown,
): ParsedBrevoInboundEmail[] {
  const results: ParsedBrevoInboundEmail[] = [];
  if (!payload || typeof payload !== "object") return results;

  const items = Array.isArray((payload as { items?: unknown[] }).items)
    ? ((payload as { items: Array<Record<string, unknown>> }).items)
    : [payload as Record<string, unknown>];

  for (const item of items) {
    const messageId =
      typeof item.MessageId === "string"
        ? item.MessageId
        : typeof item.Uuid === "string"
          ? item.Uuid
          : null;

    const fromObj = item.From as { Address?: string; Name?: string } | undefined;
    const fromEmail = fromObj?.Address?.trim().toLowerCase() ?? "";
    const fromName = fromObj?.Name?.trim() || fromEmail;
    const subject = typeof item.Subject === "string" ? item.Subject.trim() : "";

    const rawText =
      typeof item.RawTextBody === "string"
        ? item.RawTextBody
        : typeof item.ExtractedMarkdownMessage === "string"
          ? item.ExtractedMarkdownMessage
          : "";
    const body = rawText.trim();

    if (!messageId || !fromEmail || !body) continue;

    results.push({
      externalMessageId: messageId,
      fromEmail,
      fromName,
      subject,
      body,
    });
  }

  return results;
}

export async function sendBrevoEmail(
  config: BrevoConfig,
  input: {
    toEmail: string;
    toName?: string;
    subject: string;
    textContent: string;
    htmlContent?: string;
    inReplyTo?: string | null;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<{ externalMessageId: string }> {
  const headers: Record<string, string> = {};
  if (input.inReplyTo) {
    headers["In-Reply-To"] = input.inReplyTo;
    headers["References"] = input.inReplyTo;
  }

  const res = await fetchImpl("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": config.apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      sender: { email: config.senderEmail, name: config.senderName },
      to: [{ email: input.toEmail, name: input.toName || input.toEmail }],
      subject: input.subject,
      textContent: input.textContent,
      htmlContent: input.htmlContent,
      headers: Object.keys(headers).length > 0 ? headers : undefined,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new TransportError(
      `Brevo API error (${res.status}): ${errText.slice(0, 200)}`,
    );
  }

  const data = (await res.json()) as { messageId?: string };
  return {
    externalMessageId: data.messageId ?? `brevo-${Date.now()}`,
  };
}
