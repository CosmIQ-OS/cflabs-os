/**
 * CONTRACT: InboxModule (see DESIGN.md §7.2, R8, R10, R14)
 *
 * GUARANTEES:
 *   - Persists Conversations and ordered Messages strictly inside Lab RLS.
 *   - Deduplicates inbound messages by `(labId, conversationId, externalMessageId)`.
 *   - Manages `ConversationOwner` transitions (`ai` | `human` | `escalated`)
 *     and pricing-flag state deterministically.
 *
 * EXPECTS:
 *   - `pool` connected as `cflabs_app_role` and explicit `LabScope`.
 *
 * FAILURE BEHAVIOR:
 *   - Duplicate externalMessageId → throws `DuplicateEventError` with no duplicate row.
 *   - Missing Conversation → throws `NotFoundError`.
 *
 * DOES NOT:
 *   - Run LLM inference or evaluate intake questions (owned by `enquiry`).
 */

import { and, asc, desc, eq } from "drizzle-orm";
import type { Pool } from "pg";
import { runInLabTx, withLabTransaction, type AppDb } from "@/db/client";
import {
  auditLogs,
  contacts,
  conversations,
  customers,
  messages,
  type ChannelKind,
  type ConversationOwner,
} from "@/db/schema";
import {
  DuplicateEventError,
  NotFoundError,
  TransportError,
  ValidationError,
} from "@/shared/errors";
import { assertPermission, type LabScope } from "@/shared/scope";
import { getDecryptedLabCredentials } from "@/modules/identity/credentials";
import type { OnboardingState } from "@/modules/onboarding/domain";
import { sendBrevoEmail } from "./adapters/brevo-email";
import { sendMetaWhatsAppMessage } from "./adapters/whatsapp-meta";
import { assertCanSendFreeformReply, isIdleHandbackDue } from "./domain";

export interface ConversationRecord {
  id: string;
  labId: string;
  contactId: string;
  customerId: string;
  contactName: string;
  companyName: string;
  customerStatus: "confirmed" | "unconfirmed";
  awaitingStaffReview: boolean;
  onboardingState: OnboardingState | null;
  channel: ChannelKind;
  owner: ConversationOwner;
  escalationReason: string | null;
  priceFlagged: boolean;
  lastCustomerMessageAt: Date;
  updatedAt: Date;
}

export interface MessageRecord {
  id: string;
  conversationId: string;
  direction: "inbound" | "outbound";
  authorType: "contact" | "ai" | "staff" | "campaign";
  body: string;
  deliveryStatus: "queued" | "sent" | "delivered" | "read" | "failed";
  metadata: Record<string, unknown>;
  createdAt: Date;
}

export async function findOrCreateConversation(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  input: {
    contactId: string;
    channel: ChannelKind;
    conversationId?: string;
  },
  existingTx?: AppDb,
): Promise<ConversationRecord> {
  return runInLabTx(pool, scope, async (tx) => {
    let convId = input.conversationId;

    if (!convId) {
      const existing = await tx
        .select({ id: conversations.id })
        .from(conversations)
        .where(
          and(
            eq(conversations.labId, scope.labId),
            eq(conversations.contactId, input.contactId),
            eq(conversations.channel, input.channel),
          ),
        )
        .orderBy(desc(conversations.updatedAt))
        .limit(1);

      if (existing[0]) {
        convId = existing[0].id;
      } else {
        const inserted = await tx
          .insert(conversations)
          .values({
            labId: scope.labId,
            contactId: input.contactId,
            channel: input.channel,
            owner: "ai",
          })
          .returning({ id: conversations.id });
        convId = inserted[0]!.id;
      }
    }

    const rows = await tx
      .select({
        id: conversations.id,
        labId: conversations.labId,
        contactId: conversations.contactId,
        customerId: contacts.customerId,
        contactName: contacts.name,
        companyName: customers.companyName,
        customerStatus: customers.status,
        awaitingStaffReview: customers.awaitingStaffReview,
        onboardingState: conversations.onboardingState,
        channel: conversations.channel,
        owner: conversations.owner,
        escalationReason: conversations.escalationReason,
        priceFlagged: conversations.priceFlagged,
        lastCustomerMessageAt: conversations.lastCustomerMessageAt,
        updatedAt: conversations.updatedAt,
      })
      .from(conversations)
      .innerJoin(contacts, eq(conversations.contactId, contacts.id))
      .innerJoin(customers, eq(contacts.customerId, customers.id))
      .where(
        and(eq(conversations.id, convId), eq(conversations.labId, scope.labId)),
      )
      .limit(1);

    const record = rows[0];
    if (!record) throw new NotFoundError("Conversation", convId);
    return record;
  }, existingTx);
}

export async function appendInboundMessage(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  input: {
    conversationId: string;
    body: string;
    externalMessageId?: string | null;
    metadata?: Record<string, unknown>;
  },
  existingTx?: AppDb,
): Promise<MessageRecord> {
  return runInLabTx(pool, scope, async (tx) => {
    if (input.externalMessageId) {
      const dup = await tx
        .select({ id: messages.id })
        .from(messages)
        .where(
          and(
            eq(messages.labId, scope.labId),
            eq(messages.conversationId, input.conversationId),
            eq(messages.externalMessageId, input.externalMessageId),
          ),
        )
        .limit(1);
      if (dup[0]) {
        throw new DuplicateEventError(
          `Inbound message ${input.externalMessageId} already processed`,
        );
      }
    }

    const now = new Date();
    const inserted = await tx
      .insert(messages)
      .values({
        labId: scope.labId,
        conversationId: input.conversationId,
        direction: "inbound",
        authorType: "contact",
        body: input.body,
        externalMessageId: input.externalMessageId ?? null,
        deliveryStatus: "delivered",
        metadata: input.metadata ?? {},
      })
      .returning({
        id: messages.id,
        conversationId: messages.conversationId,
        direction: messages.direction,
        authorType: messages.authorType,
        body: messages.body,
        deliveryStatus: messages.deliveryStatus,
        metadata: messages.metadata,
        createdAt: messages.createdAt,
      });

    await tx
      .update(conversations)
      .set({ lastCustomerMessageAt: now, updatedAt: now })
      .where(
        and(
          eq(conversations.id, input.conversationId),
          eq(conversations.labId, scope.labId),
        ),
      );

    return inserted[0]!;
  }, existingTx);
}

export async function appendOutboundMessage(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  input: {
    conversationId: string;
    authorType: "ai" | "staff" | "campaign";
    authorUserId?: string | null;
    body: string;
    deliveryStatus?: "queued" | "sent" | "delivered" | "read" | "failed";
    metadata?: Record<string, unknown>;
  },
  existingTx?: AppDb,
): Promise<MessageRecord> {
  return runInLabTx(pool, scope, async (tx) => {
    const inserted = await tx
      .insert(messages)
      .values({
        labId: scope.labId,
        conversationId: input.conversationId,
        direction: "outbound",
        authorType: input.authorType,
        authorUserId: input.authorUserId ?? null,
        body: input.body,
        deliveryStatus: input.deliveryStatus ?? "delivered",
        metadata: input.metadata ?? {},
      })
      .returning({
        id: messages.id,
        conversationId: messages.conversationId,
        direction: messages.direction,
        authorType: messages.authorType,
        body: messages.body,
        deliveryStatus: messages.deliveryStatus,
        metadata: messages.metadata,
        createdAt: messages.createdAt,
      });

    await tx
      .update(conversations)
      .set({ updatedAt: new Date() })
      .where(
        and(
          eq(conversations.id, input.conversationId),
          eq(conversations.labId, scope.labId),
        ),
      );

    return inserted[0]!;
  }, existingTx);
}

export async function flagConversationPrice(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  conversationId: string,
  existingTx?: AppDb,
): Promise<void> {
  await runInLabTx(pool, scope, async (tx) => {
    await tx
      .update(conversations)
      .set({ priceFlagged: true, updatedAt: new Date() })
      .where(
        and(
          eq(conversations.id, conversationId),
          eq(conversations.labId, scope.labId),
        ),
      );
  }, existingTx);
}

export async function escalateConversation(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  conversationId: string,
  reason: string,
  existingTx?: AppDb,
): Promise<void> {
  await runInLabTx(pool, scope, async (tx) => {
    await tx
      .update(conversations)
      .set({
        owner: "escalated",
        escalationReason: reason,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(conversations.id, conversationId),
          eq(conversations.labId, scope.labId),
        ),
      );
  }, existingTx);
}

export async function updateConversationOnboardingState(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  conversationId: string,
  state: OnboardingState | null,
  existingTx?: AppDb,
): Promise<void> {
  await runInLabTx(pool, scope, async (tx) => {
    await tx
      .update(conversations)
      .set({
        onboardingState: state,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(conversations.id, conversationId),
          eq(conversations.labId, scope.labId),
        ),
      );
  }, existingTx);
}

export async function getConversationMessages(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  conversationId: string,
  existingTx?: AppDb,
): Promise<MessageRecord[]> {
  return runInLabTx(pool, scope, async (tx) => {
    return tx
      .select({
        id: messages.id,
        conversationId: messages.conversationId,
        direction: messages.direction,
        authorType: messages.authorType,
        body: messages.body,
        deliveryStatus: messages.deliveryStatus,
        metadata: messages.metadata,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .where(
        and(
          eq(messages.labId, scope.labId),
          eq(messages.conversationId, conversationId),
        ),
      )
      .orderBy(asc(messages.createdAt));
  }, existingTx);
}

export async function listConversationsWithInitialMessages(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  opts?: { channel?: ChannelKind },
): Promise<{
  conversations: ConversationRecord[];
  initialMessages: MessageRecord[];
}> {
  return withLabTransaction(pool, scope, async (tx) => {
    const cond = opts?.channel
      ? and(
          eq(conversations.labId, scope.labId),
          eq(conversations.channel, opts.channel),
        )
      : eq(conversations.labId, scope.labId);

    const convRows = await tx
      .select({
        id: conversations.id,
        labId: conversations.labId,
        contactId: conversations.contactId,
        customerId: contacts.customerId,
        contactName: contacts.name,
        companyName: customers.companyName,
        customerStatus: customers.status,
        awaitingStaffReview: customers.awaitingStaffReview,
        onboardingState: conversations.onboardingState,
        channel: conversations.channel,
        owner: conversations.owner,
        escalationReason: conversations.escalationReason,
        priceFlagged: conversations.priceFlagged,
        lastCustomerMessageAt: conversations.lastCustomerMessageAt,
        updatedAt: conversations.updatedAt,
      })
      .from(conversations)
      .innerJoin(contacts, eq(conversations.contactId, contacts.id))
      .innerJoin(customers, eq(contacts.customerId, customers.id))
      .where(cond)
      .orderBy(desc(conversations.updatedAt));

    const firstId = convRows[0]?.id;
    const initialMessages = firstId
      ? await tx
          .select({
            id: messages.id,
            conversationId: messages.conversationId,
            direction: messages.direction,
            authorType: messages.authorType,
            body: messages.body,
            deliveryStatus: messages.deliveryStatus,
            metadata: messages.metadata,
            createdAt: messages.createdAt,
          })
          .from(messages)
          .where(
            and(
              eq(messages.labId, scope.labId),
              eq(messages.conversationId, firstId),
            ),
          )
          .orderBy(asc(messages.createdAt))
      : [];

    return { conversations: convRows, initialMessages };
  });
}

export async function listConversations(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  opts?: { channel?: ChannelKind },
): Promise<ConversationRecord[]> {
  return withLabTransaction(pool, scope, async (tx) => {
    const cond = opts?.channel
      ? and(
          eq(conversations.labId, scope.labId),
          eq(conversations.channel, opts.channel),
        )
      : eq(conversations.labId, scope.labId);

    return tx
      .select({
        id: conversations.id,
        labId: conversations.labId,
        contactId: conversations.contactId,
        customerId: contacts.customerId,
        contactName: contacts.name,
        companyName: customers.companyName,
        customerStatus: customers.status,
        awaitingStaffReview: customers.awaitingStaffReview,
        onboardingState: conversations.onboardingState,
        channel: conversations.channel,
        owner: conversations.owner,
        escalationReason: conversations.escalationReason,
        priceFlagged: conversations.priceFlagged,
        lastCustomerMessageAt: conversations.lastCustomerMessageAt,
        updatedAt: conversations.updatedAt,
      })
      .from(conversations)
      .innerJoin(contacts, eq(conversations.contactId, contacts.id))
      .innerJoin(customers, eq(contacts.customerId, customers.id))
      .where(cond)
      .orderBy(desc(conversations.updatedAt));
  });
}

export async function takeOverConversation(
  pool: Pool,
  scope: LabScope,
  conversationId: string,
  existingTx?: AppDb,
): Promise<ConversationRecord> {
  assertPermission(scope, "inbox:act");
  const now = new Date();

  return runInLabTx(pool, scope, async (tx) => {
    const updated = await tx
      .update(conversations)
      .set({
        owner: "human",
        takenOverAt: now,
        takenOverBy: scope.actorId,
        updatedAt: now,
      })
      .where(
        and(
          eq(conversations.id, conversationId),
          eq(conversations.labId, scope.labId),
        ),
      )
      .returning({ id: conversations.id });

    if (!updated[0]) throw new NotFoundError("Conversation", conversationId);

    await tx.insert(auditLogs).values({
      labId: scope.labId,
      actorUserId: scope.actorId,
      actorRole: scope.role,
      action: "inbox.conversation.taken_over",
      entityType: "conversation",
      entityId: conversationId,
      metadata: {},
    });

    return findOrCreateConversation(
      pool,
      scope,
      { contactId: "", channel: "web_simulator", conversationId },
      tx,
    );
  }, existingTx);
}

export async function handBackToAi(
  pool: Pool,
  scope: LabScope,
  conversationId: string,
  existingTx?: AppDb,
): Promise<ConversationRecord> {
  assertPermission(scope, "inbox:act");
  const now = new Date();

  return runInLabTx(pool, scope, async (tx) => {
    const updated = await tx
      .update(conversations)
      .set({
        owner: "ai",
        escalationReason: null,
        takenOverAt: null,
        takenOverBy: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(conversations.id, conversationId),
          eq(conversations.labId, scope.labId),
        ),
      )
      .returning({ id: conversations.id });

    if (!updated[0]) throw new NotFoundError("Conversation", conversationId);

    await tx.insert(auditLogs).values({
      labId: scope.labId,
      actorUserId: scope.actorId,
      actorRole: scope.role,
      action: "inbox.conversation.handed_back_to_ai",
      entityType: "conversation",
      entityId: conversationId,
      metadata: {},
    });

    return findOrCreateConversation(
      pool,
      scope,
      { contactId: "", channel: "web_simulator", conversationId },
      tx,
    );
  }, existingTx);
}

export async function updateMessageDelivery(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  messageId: string,
  input: {
    deliveryStatus: "queued" | "sent" | "delivered" | "read" | "failed";
    externalMessageId?: string | null;
    deliveryError?: string | null;
  },
): Promise<void> {
  await withLabTransaction(pool, scope, async (tx) => {
    const patch: {
      deliveryStatus: "queued" | "sent" | "delivered" | "read" | "failed";
      externalMessageId?: string | null;
      deliveryError?: string | null;
    } = {
      deliveryStatus: input.deliveryStatus,
    };
    if (input.externalMessageId !== undefined) {
      patch.externalMessageId = input.externalMessageId;
    }
    if (input.deliveryError !== undefined) {
      patch.deliveryError = input.deliveryError;
    }
    await tx
      .update(messages)
      .set(patch)
      .where(and(eq(messages.id, messageId), eq(messages.labId, scope.labId)));
  });
}

export async function sendStaffReply(
  pool: Pool,
  scope: LabScope,
  conversationId: string,
  input: { body: string; templateName?: string | null },
): Promise<{ conversation: ConversationRecord; message: MessageRecord }> {
  assertPermission(scope, "inbox:act");
  const body = input.body.trim();
  if (!body) {
    throw new ValidationError("Reply message cannot be empty");
  }

  // Combine conversation lookup + 24h guard + auto-takeover + contact lookup into 1 transaction
  const { conv, contact } = await withLabTransaction(pool, scope, async (tx) => {
    const existing = await findOrCreateConversation(
      pool,
      scope,
      { contactId: "", channel: "web_simulator", conversationId },
      tx,
    );

    // Enforce WhatsApp 24-hour session window guard (R10)
    assertCanSendFreeformReply({
      channel: existing.channel,
      lastCustomerMessageAt: existing.lastCustomerMessageAt,
      templateName: input.templateName,
    });

    // Replying as staff automatically ensures human ownership
    const activeConv =
      existing.owner !== "human"
        ? await takeOverConversation(pool, scope, conversationId, tx)
        : existing;

    let contactRow: { name: string; phoneE164: string | null; email: string | null } | null = null;
    if (activeConv.channel === "whatsapp" || activeConv.channel === "email") {
      const rows = await tx
        .select({
          name: contacts.name,
          phoneE164: contacts.phoneE164,
          email: contacts.email,
        })
        .from(contacts)
        .where(
          and(
            eq(contacts.id, activeConv.contactId),
            eq(contacts.labId, scope.labId),
          ),
        )
        .limit(1);
      contactRow = rows[0] ?? null;
    }

    return { conv: activeConv, contact: contactRow };
  });

  let deliveryStatus: "sent" | "delivered" | "failed" = "delivered";
  let externalMessageId: string | null = null;
  let deliveryError: string | null = null;

  if (conv.channel === "whatsapp" || conv.channel === "email") {
    if (conv.channel === "whatsapp") {
      const creds = await getDecryptedLabCredentials(
        pool,
        scope,
        "meta_whatsapp",
      );
      if (creds) {
        if (!contact?.phoneE164) {
          deliveryStatus = "failed";
          deliveryError = "Contact has no phone number for WhatsApp delivery";
        } else {
          try {
            const sent = await sendMetaWhatsAppMessage(creds, {
              toPhoneE164: contact.phoneE164,
              body,
              templateName: input.templateName,
            });
            externalMessageId = sent.externalMessageId;
            deliveryStatus = "sent";
          } catch (err) {
            deliveryStatus = "failed";
            deliveryError =
              err instanceof TransportError || err instanceof Error
                ? err.message
                : "WhatsApp delivery failed";
          }
        }
      }
    } else if (conv.channel === "email") {
      const creds = await getDecryptedLabCredentials(pool, scope, "brevo");
      if (creds) {
        if (!contact?.email) {
          deliveryStatus = "failed";
          deliveryError = "Contact has no email address for Brevo delivery";
        } else {
          try {
            const sent = await sendBrevoEmail(creds, {
              toEmail: contact.email,
              toName: contact.name,
              subject: `Re: Testing Enquiry (${conv.companyName})`,
              textContent: body,
            });
            externalMessageId = sent.externalMessageId;
            deliveryStatus = "sent";
          } catch (err) {
            deliveryStatus = "failed";
            deliveryError =
              err instanceof TransportError || err instanceof Error
                ? err.message
                : "Brevo email delivery failed";
          }
        }
      }
    }
  }

  const message = await withLabTransaction(pool, scope, async (tx) => {
    const inserted = await tx
      .insert(messages)
      .values({
        labId: scope.labId,
        conversationId,
        direction: "outbound",
        authorType: "staff",
        authorUserId: scope.actorId,
        body,
        templateName: input.templateName ?? null,
        externalMessageId,
        deliveryStatus,
        deliveryError,
        metadata: {},
      })
      .returning({
        id: messages.id,
        conversationId: messages.conversationId,
        direction: messages.direction,
        authorType: messages.authorType,
        body: messages.body,
        deliveryStatus: messages.deliveryStatus,
        metadata: messages.metadata,
        createdAt: messages.createdAt,
      });

    await tx
      .update(conversations)
      .set({ updatedAt: new Date() })
      .where(
        and(
          eq(conversations.id, conversationId),
          eq(conversations.labId, scope.labId),
        ),
      );

    return inserted[0]!;
  });

  return { conversation: conv, message };
}

export async function retryFailedMessage(
  pool: Pool,
  scope: LabScope,
  messageId: string,
): Promise<MessageRecord> {
  assertPermission(scope, "inbox:act");

  const context = await withLabTransaction(pool, scope, async (tx) => {
    const found = await tx
      .select({
        id: messages.id,
        conversationId: messages.conversationId,
        body: messages.body,
        templateName: messages.templateName,
        deliveryStatus: messages.deliveryStatus,
        externalMessageId: messages.externalMessageId,
        channel: conversations.channel,
        contactName: contacts.name,
        phoneE164: contacts.phoneE164,
        email: contacts.email,
        companyName: customers.companyName,
      })
      .from(messages)
      .innerJoin(conversations, eq(messages.conversationId, conversations.id))
      .innerJoin(contacts, eq(conversations.contactId, contacts.id))
      .innerJoin(customers, eq(contacts.customerId, customers.id))
      .where(and(eq(messages.id, messageId), eq(messages.labId, scope.labId)))
      .limit(1);

    const row = found[0];
    if (!row) throw new NotFoundError("Message", messageId);
    if (row.deliveryStatus !== "failed") {
      throw new ValidationError("Only failed messages can be retried");
    }
    return row;
  });

  let nextStatus: "sent" | "delivered" | "failed" = "delivered";
  let nextExternalId: string | null = context.externalMessageId;
  let nextError: string | null = null;

  if (context.channel === "whatsapp") {
    const creds = await getDecryptedLabCredentials(
      pool,
      scope,
      "meta_whatsapp",
    );
    if (creds) {
      if (!context.phoneE164) {
        nextStatus = "failed";
        nextError = "Contact has no phone number for WhatsApp delivery";
      } else {
        try {
          const sent = await sendMetaWhatsAppMessage(creds, {
            toPhoneE164: context.phoneE164,
            body: context.body,
            templateName: context.templateName,
          });
          nextExternalId = sent.externalMessageId;
          nextStatus = "sent";
        } catch (err) {
          nextStatus = "failed";
          nextError =
            err instanceof TransportError || err instanceof Error
              ? err.message
              : "WhatsApp retry failed";
        }
      }
    }
  } else if (context.channel === "email") {
    const creds = await getDecryptedLabCredentials(pool, scope, "brevo");
    if (creds) {
      if (!context.email) {
        nextStatus = "failed";
        nextError = "Contact has no email address for Brevo delivery";
      } else {
        try {
          const sent = await sendBrevoEmail(creds, {
            toEmail: context.email,
            toName: context.contactName,
            subject: `Re: Testing Enquiry (${context.companyName})`,
            textContent: context.body,
          });
          nextExternalId = sent.externalMessageId;
          nextStatus = "sent";
        } catch (err) {
          nextStatus = "failed";
          nextError =
            err instanceof TransportError || err instanceof Error
              ? err.message
              : "Brevo email retry failed";
        }
      }
    }
  }

  return withLabTransaction(pool, scope, async (tx) => {
    const updated = await tx
      .update(messages)
      .set({
        deliveryStatus: nextStatus,
        externalMessageId: nextExternalId,
        deliveryError: nextError,
      })
      .where(and(eq(messages.id, messageId), eq(messages.labId, scope.labId)))
      .returning({
        id: messages.id,
        conversationId: messages.conversationId,
        direction: messages.direction,
        authorType: messages.authorType,
        body: messages.body,
        deliveryStatus: messages.deliveryStatus,
        metadata: messages.metadata,
        createdAt: messages.createdAt,
      });

    await tx.insert(auditLogs).values({
      labId: scope.labId,
      actorUserId: scope.actorId,
      actorRole: scope.role,
      action: "inbox.message.retried",
      entityType: "message",
      entityId: messageId,
      metadata: {
        conversationId: context.conversationId,
        deliveryStatus: nextStatus,
      },
    });

    return updated[0]!;
  });
}

export async function runIdleAutoResumeForLab(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  idleHandbackHours: number,
  now: Date = new Date(),
): Promise<number> {
  return withLabTransaction(pool, scope, async (tx) => {
    const humanConvs = await tx
      .select({
        id: conversations.id,
        owner: conversations.owner,
        updatedAt: conversations.updatedAt,
      })
      .from(conversations)
      .where(
        and(
          eq(conversations.labId, scope.labId),
          eq(conversations.owner, "human"),
        ),
      );

    let resumed = 0;
    for (const conv of humanConvs) {
      if (
        isIdleHandbackDue({
          owner: conv.owner,
          updatedAt: conv.updatedAt,
          idleHandbackHours,
          now,
        })
      ) {
        await tx
          .update(conversations)
          .set({
            owner: "ai",
            takenOverAt: null,
            takenOverBy: null,
            updatedAt: now,
          })
          .where(
            and(
              eq(conversations.id, conv.id),
              eq(conversations.labId, scope.labId),
            ),
          );

        await tx.insert(auditLogs).values({
          labId: scope.labId,
          actorUserId: null,
          actorRole: "system_worker",
          action: "inbox.conversation.idle_auto_resumed",
          entityType: "conversation",
          entityId: conv.id,
          metadata: { idleHandbackHours },
        });
        resumed++;
      }
    }

    return resumed;
  });
}
