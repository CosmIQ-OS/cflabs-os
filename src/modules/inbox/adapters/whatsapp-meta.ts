/**
 * CONTRACT: MetaWhatsAppAdapter (Infrastructure Adapter — see DESIGN.md §7.2, R8.1, R22.1)
 *
 * GUARANTEES:
 *   - `verifyMetaWebhookSignature` verifies `X-Hub-Signature-256` with
 *     timing-safe HMAC-SHA256 comparison.
 *   - `parseMetaWhatsAppWebhook` extracts normalized inbound text messages
 *     without crashing on status-only or unsupported payloads.
 *   - `sendMetaWhatsAppMessage` sends either a free-form text reply (within
 *     24h window) or a Meta-approved template message via Graph API v21.0.
 *
 * EXPECTS:
 *   - Per-Lab `MetaWhatsappConfig` decrypted from `core.lab_credentials`.
 *
 * FAILURE BEHAVIOR:
 *   - Non-2xx Meta Graph API response → throws `TransportError` with status details.
 *
 * DOES NOT:
 *   - Access the database or enforce business policies (owned by `inbox`/`enquiry`).
 */

import crypto from "node:crypto";
import type { MetaWhatsappConfig } from "@/modules/identity/credentials";
import { TransportError } from "@/shared/errors";

export interface ParsedWhatsAppInbound {
  externalMessageId: string;
  fromPhoneE164: string;
  contactName: string;
  body: string;
  phoneNumberId: string;
}

export type MetaWhatsAppDeliveryStatus = "sent" | "delivered" | "read" | "failed";

export interface ParsedWhatsAppStatus {
  externalMessageId: string;
  status: MetaWhatsAppDeliveryStatus;
  errorMessage: string | null;
}

const VALID_WA_STATUSES = new Set<MetaWhatsAppDeliveryStatus>([
  "sent",
  "delivered",
  "read",
  "failed",
]);

export function parseMetaWhatsAppStatuses(
  payload: unknown,
): ParsedWhatsAppStatus[] {
  const results: ParsedWhatsAppStatus[] = [];
  if (!payload || typeof payload !== "object") return results;

  const entries = (payload as { entry?: unknown[] }).entry;
  if (!Array.isArray(entries)) return results;

  for (const entry of entries) {
    const changes = (entry as { changes?: unknown[] }).changes;
    if (!Array.isArray(changes)) continue;

    for (const change of changes) {
      const value = (change as { value?: Record<string, unknown> }).value;
      if (!value) continue;

      const statuses = Array.isArray(value.statuses)
        ? (value.statuses as Array<Record<string, unknown>>)
        : [];

      for (const s of statuses) {
        const id = typeof s.id === "string" ? s.id : null;
        const rawStatus =
          typeof s.status === "string" ? s.status.toLowerCase() : "";
        if (
          !id ||
          !VALID_WA_STATUSES.has(rawStatus as MetaWhatsAppDeliveryStatus)
        ) {
          continue;
        }

        let errorMessage: string | null = null;
        if (Array.isArray(s.errors) && s.errors.length > 0) {
          const first = s.errors[0] as {
            code?: number | string;
            title?: string;
            message?: string;
            error_data?: { details?: string };
          };
          const parts = [
            first.code !== undefined ? `[${first.code}]` : null,
            first.title ?? null,
            first.error_data?.details ?? first.message ?? null,
          ].filter(Boolean);
          errorMessage =
            parts.length > 0 ? parts.join(" ") : "WhatsApp delivery failed";
        }

        results.push({
          externalMessageId: id,
          status: rawStatus as MetaWhatsAppDeliveryStatus,
          errorMessage,
        });
      }
    }
  }

  return results;
}

export function verifyMetaWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string,
): boolean {
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) {
    return false;
  }
  const providedHex = signatureHeader.slice("sha256=".length).trim();
  const expectedHex = crypto
    .createHmac("sha256", appSecret)
    .update(rawBody, "utf8")
    .digest("hex");

  const provided = Buffer.from(providedHex, "hex");
  const expected = Buffer.from(expectedHex, "hex");
  if (provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(provided, expected);
}

export function parseMetaWhatsAppWebhook(
  payload: unknown,
): ParsedWhatsAppInbound[] {
  const results: ParsedWhatsAppInbound[] = [];
  if (!payload || typeof payload !== "object") return results;

  const entries = (payload as { entry?: unknown[] }).entry;
  if (!Array.isArray(entries)) return results;

  for (const entry of entries) {
    const changes = (entry as { changes?: unknown[] }).changes;
    if (!Array.isArray(changes)) continue;

    for (const change of changes) {
      const value = (change as { value?: Record<string, unknown> }).value;
      if (!value) continue;

      const phoneNumberId =
        typeof (value.metadata as { phone_number_id?: unknown } | undefined)
          ?.phone_number_id === "string"
          ? ((value.metadata as { phone_number_id: string }).phone_number_id)
          : "";

      const contactsArr = Array.isArray(value.contacts)
        ? (value.contacts as Array<{ wa_id?: string; profile?: { name?: string } }>)
        : [];
      const nameByWaId = new Map<string, string>();
      for (const c of contactsArr) {
        if (c.wa_id && c.profile?.name) {
          nameByWaId.set(c.wa_id, c.profile.name);
        }
      }

      const msgs = Array.isArray(value.messages)
        ? (value.messages as Array<Record<string, unknown>>)
        : [];

      for (const m of msgs) {
        const id = typeof m.id === "string" ? m.id : null;
        const from = typeof m.from === "string" ? m.from : null;
        const textObj = m.text as { body?: unknown } | undefined;
        const body = typeof textObj?.body === "string" ? textObj.body.trim() : "";

        if (!id || !from || !body) continue;

        const fromPhoneE164 = from.startsWith("+") ? from : `+${from}`;
        results.push({
          externalMessageId: id,
          fromPhoneE164,
          contactName: nameByWaId.get(from) || fromPhoneE164,
          body,
          phoneNumberId,
        });
      }
    }
  }

  return results;
}

export async function sendMetaWhatsAppMessage(
  config: MetaWhatsappConfig,
  input: {
    toPhoneE164: string;
    body: string;
    templateName?: string | null;
    languageCode?: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<{ externalMessageId: string }> {
  const to = input.toPhoneE164.replace(/^\+/, "");
  const payload = input.templateName
    ? {
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: input.templateName,
          language: { code: input.languageCode || "en" },
          components: input.body
            ? [
                {
                  type: "body",
                  parameters: [{ type: "text", text: input.body }],
                },
              ]
            : undefined,
        },
      }
    : {
        messaging_product: "whatsapp",
        to,
        type: "text",
        text: { body: input.body },
      };

  const res = await fetchImpl(
    `https://graph.facebook.com/v21.0/${config.phoneNumberId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    },
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new TransportError(
      `Meta WhatsApp API error (${res.status}): ${errText.slice(0, 200)}`,
    );
  }

  const data = (await res.json()) as { messages?: Array<{ id?: string }> };
  return {
    externalMessageId: data.messages?.[0]?.id ?? `wa-${Date.now()}`,
  };
}
