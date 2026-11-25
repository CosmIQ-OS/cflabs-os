/**
 * CONTRACT: ConversationPolicy (Pure Domain Core — see DESIGN.md §7.2, R10, R14)
 *
 * GUARANTEES:
 *   - Pure functions with zero DB, HTTP, or vendor dependencies.
 *   - `isWhatsappWindowOpen` accurately derives whether a WhatsApp conversation
 *     is still within Meta's 24-hour customer-service window.
 *   - `assertCanSendFreeformReply` throws `WindowExpiredError` if a staff member
 *     attempts to send free-form text on an expired WhatsApp window.
 *   - `isIdleHandbackDue` deterministically decides whether a human-owned
 *     conversation has exceeded the Lab's `idleHandbackHours` threshold.
 *
 * EXPECTS:
 *   - Valid `Date` timestamps and positive `idleHandbackHours`.
 *
 * DOES NOT:
 *   - Persist ownership changes or send channel messages.
 */

import type { ChannelKind, ConversationOwner } from "@/db/schema";
import { WindowExpiredError } from "@/shared/errors";

export const WHATSAPP_WINDOW_MS = 24 * 60 * 60 * 1000;

export function isWhatsappWindowOpen(
  lastCustomerMessageAt: Date,
  now: Date = new Date(),
): boolean {
  return now.getTime() - lastCustomerMessageAt.getTime() < WHATSAPP_WINDOW_MS;
}

export function assertCanSendFreeformReply(input: {
  channel: ChannelKind;
  lastCustomerMessageAt: Date;
  templateName?: string | null;
  now?: Date;
}): void {
  if (input.channel !== "whatsapp") return;
  if (input.templateName && input.templateName.trim().length > 0) return;

  if (!isWhatsappWindowOpen(input.lastCustomerMessageAt, input.now)) {
    throw new WindowExpiredError();
  }
}

export function isIdleHandbackDue(input: {
  owner: ConversationOwner;
  updatedAt: Date;
  idleHandbackHours: number;
  now?: Date;
}): boolean {
  if (input.owner !== "human") return false;
  const now = input.now ?? new Date();
  const thresholdMs = input.idleHandbackHours * 60 * 60 * 1000;
  return now.getTime() - input.updatedAt.getTime() >= thresholdMs;
}
