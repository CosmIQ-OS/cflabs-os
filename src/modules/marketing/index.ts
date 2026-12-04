/**
 * CONTRACT: MarketingModule (see DESIGN.md §7.7, R18-R22, R27)
 *
 * GUARANTEES:
 *   - Enforces `marketing:read` / `marketing:write` RBAC and `withLabTransaction` RLS.
 *   - `previewCampaignAudience` returns exact opted-in vs excluded counts before launch.
 *   - `launchCampaign` enforces idempotency via `(labId, idempotencyKey)`, verifies
 *     template approval, re-checks `ConsentGuard` per Contact, and isolates per-recipient
 *     failures without aborting healthy deliveries.
 *   - `retryFailedCampaignRecipient` re-dispatches a single failed recipient after
 *     re-verifying consent.
 *
 * EXPECTS:
 *   - `pool` connected as `cflabs_app_role` and explicit `LabScope`.
 *
 * FAILURE BEHAVIOR:
 *   - Duplicate `idempotencyKey` → returns existing Campaign with `deduplicated: true`.
 *   - Unapproved WhatsApp template or empty opted-in audience → `ValidationError`.
 *
 * DOES NOT:
 *   - Send to `opted_out` or `unknown` Contacts.
 *   - Read pricing or margin tables.
 */

import { and, desc, eq } from "drizzle-orm";
import type { Pool } from "pg";
import { withLabTransaction } from "@/db/client";
import {
  auditLogs,
  campaignRecipients,
  campaigns,
  contacts,
  customers,
  templates,
  type CampaignStatus,
  type MarketingChannel,
  type RecipientDeliveryStatus,
  type TemplateApprovalStatus,
} from "@/db/schema";
import { recordChannelOptOut } from "@/modules/crm";
import { getDecryptedLabCredentials } from "@/modules/identity/credentials";
import { sendBrevoEmail } from "@/modules/inbox/adapters/brevo-email";
import { sendMetaWhatsAppMessage } from "@/modules/inbox/adapters/whatsapp-meta";
import { NotFoundError, ValidationError } from "@/shared/errors";
import { assertPermission, type LabScope } from "@/shared/scope";
import {
  assertTemplateReadyForLaunch,
  evaluateAudienceConsent,
  launchCampaignInputSchema,
  renderTemplate,
  templateInputSchema,
  type AudienceCandidate,
} from "./domain";

export interface TemplateRecord {
  id: string;
  labId: string;
  channel: MarketingChannel;
  externalTemplateId: string | null;
  name: string;
  subject: string | null;
  body: string;
  variables: string[];
  approvalStatus: TemplateApprovalStatus;
  updatedAt: Date;
}

export interface CampaignRecord {
  id: string;
  labId: string;
  templateId: string;
  templateName: string;
  name: string;
  channel: MarketingChannel;
  status: CampaignStatus;
  optedInCount: number;
  excludedOptOutCount: number;
  scheduledAt: Date | null;
  createdAt: Date;
}

export interface CampaignRecipientRecord {
  id: string;
  campaignId: string;
  contactId: string;
  contactName: string;
  companyName: string;
  address: string | null;
  deliveryStatus: RecipientDeliveryStatus;
  errorMessage: string | null;
  updatedAt: Date;
}

export interface CampaignTransport {
  send(input: {
    channel: MarketingChannel;
    toAddress: string;
    toName: string;
    templateName: string;
    subject: string | null;
    renderedBody: string;
  }): Promise<{ externalMessageId: string }>;
}

export function createDefaultCampaignTransport(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
): CampaignTransport {
  return {
    async send(input) {
      if (input.channel === "whatsapp") {
        const creds = await getDecryptedLabCredentials(pool, scope, "meta_whatsapp");
        if (!creds) {
          // Demo sandbox mode when BYO Meta credentials are not configured yet
          return { externalMessageId: `sandbox-wa-${Date.now()}` };
        }
        return sendMetaWhatsAppMessage(creds, {
          toPhoneE164: input.toAddress,
          body: input.renderedBody,
          templateName: input.templateName,
        });
      }

      const creds = await getDecryptedLabCredentials(pool, scope, "brevo");
      if (!creds) {
        return { externalMessageId: `sandbox-email-${Date.now()}` };
      }
      return sendBrevoEmail(creds, {
        toEmail: input.toAddress,
        toName: input.toName,
        subject: input.subject || input.templateName,
        textContent: input.renderedBody,
      });
    },
  };
}

export async function listTemplates(
  pool: Pool,
  scope: LabScope,
): Promise<TemplateRecord[]> {
  assertPermission(scope, "marketing:read");
  return withLabTransaction(pool, scope, async (tx) => {
    return tx
      .select({
        id: templates.id,
        labId: templates.labId,
        channel: templates.channel,
        externalTemplateId: templates.externalTemplateId,
        name: templates.name,
        subject: templates.subject,
        body: templates.body,
        variables: templates.variables,
        approvalStatus: templates.approvalStatus,
        updatedAt: templates.updatedAt,
      })
      .from(templates)
      .where(eq(templates.labId, scope.labId))
      .orderBy(desc(templates.updatedAt));
  });
}

export async function createTemplate(
  pool: Pool,
  scope: LabScope,
  rawInput: unknown,
): Promise<TemplateRecord> {
  assertPermission(scope, "marketing:write");
  const parsed = templateInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid template details", {
      issues: parsed.error.flatten().fieldErrors,
    });
  }

  return withLabTransaction(pool, scope, async (tx) => {
    const inserted = await tx
      .insert(templates)
      .values({
        labId: scope.labId,
        channel: parsed.data.channel,
        externalTemplateId: parsed.data.externalTemplateId ?? null,
        name: parsed.data.name,
        subject: parsed.data.subject ?? null,
        body: parsed.data.body,
        variables: parsed.data.variables,
        approvalStatus: parsed.data.approvalStatus,
      })
      .returning({
        id: templates.id,
        labId: templates.labId,
        channel: templates.channel,
        externalTemplateId: templates.externalTemplateId,
        name: templates.name,
        subject: templates.subject,
        body: templates.body,
        variables: templates.variables,
        approvalStatus: templates.approvalStatus,
        updatedAt: templates.updatedAt,
      });

    const record = inserted[0]!;
    await tx.insert(auditLogs).values({
      labId: scope.labId,
      actorUserId: scope.actorId,
      actorRole: scope.role,
      action: "marketing.template.created",
      entityType: "template",
      entityId: record.id,
      metadata: { name: record.name, channel: record.channel },
    });
    return record;
  });
}

async function loadAudienceCandidates(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
): Promise<AudienceCandidate[]> {
  return withLabTransaction(pool, scope, async (tx) => {
    const rows = await tx
      .select({
        contactId: contacts.id,
        contactName: contacts.name,
        companyName: customers.companyName,
        phoneE164: contacts.phoneE164,
        email: contacts.email,
        whatsappConsent: contacts.whatsappConsent,
        emailConsent: contacts.emailConsent,
        customerTags: customers.tags,
      })
      .from(contacts)
      .innerJoin(customers, eq(contacts.customerId, customers.id))
      .where(eq(contacts.labId, scope.labId));

    return rows;
  });
}

export async function previewCampaignAudience(
  pool: Pool,
  scope: LabScope,
  input: { channel: MarketingChannel; tag?: string },
): Promise<{
  optedInCount: number;
  excludedOptOutCount: number;
  excludedMissingAddressCount: number;
  sampleRecipients: Array<{ contactName: string; companyName: string }>;
}> {
  assertPermission(scope, "marketing:read");
  const candidates = await loadAudienceCandidates(pool, scope);
  const evalRes = evaluateAudienceConsent(candidates, input.channel, {
    tag: input.tag,
  });

  return {
    optedInCount: evalRes.eligible.length,
    excludedOptOutCount: evalRes.excludedOptOutCount,
    excludedMissingAddressCount: evalRes.excludedMissingAddressCount,
    sampleRecipients: evalRes.eligible.slice(0, 5).map((r) => ({
      contactName: r.contactName,
      companyName: r.companyName,
    })),
  };
}

export async function launchCampaign(
  pool: Pool,
  scope: LabScope,
  rawInput: unknown,
  transport: CampaignTransport = createDefaultCampaignTransport(pool, scope),
): Promise<{
  campaign: CampaignRecord;
  deduplicated: boolean;
  sentCount: number;
  failedCount: number;
}> {
  assertPermission(scope, "marketing:write");
  const parsed = launchCampaignInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid campaign launch payload", {
      issues: parsed.error.flatten().fieldErrors,
    });
  }

  // 1. Idempotency check (R22.3: double-click / retry never duplicates broadcast)
  const existingByKey = await withLabTransaction(pool, scope, async (tx) => {
    const rows = await tx
      .select({
        id: campaigns.id,
        labId: campaigns.labId,
        templateId: campaigns.templateId,
        templateName: templates.name,
        name: campaigns.name,
        channel: campaigns.channel,
        status: campaigns.status,
        optedInCount: campaigns.optedInCount,
        excludedOptOutCount: campaigns.excludedOptOutCount,
        scheduledAt: campaigns.scheduledAt,
        createdAt: campaigns.createdAt,
      })
      .from(campaigns)
      .innerJoin(templates, eq(campaigns.templateId, templates.id))
      .where(
        and(
          eq(campaigns.labId, scope.labId),
          eq(campaigns.idempotencyKey, parsed.data.idempotencyKey),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  });

  if (existingByKey) {
    return {
      campaign: existingByKey,
      deduplicated: true,
      sentCount: 0,
      failedCount: 0,
    };
  }

  // 2. Load & validate template
  const tpl = await withLabTransaction(pool, scope, async (tx) => {
    const rows = await tx
      .select()
      .from(templates)
      .where(
        and(
          eq(templates.id, parsed.data.templateId),
          eq(templates.labId, scope.labId),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  });
  if (!tpl) throw new NotFoundError("Template", parsed.data.templateId);
  assertTemplateReadyForLaunch(tpl);

  // 3. Re-evaluate ConsentGuard immediately before dispatch (Consent Supremacy)
  const candidates = await loadAudienceCandidates(pool, scope);
  const audience = evaluateAudienceConsent(
    candidates,
    tpl.channel,
    parsed.data.audienceFilter,
  );
  if (audience.eligible.length === 0) {
    throw new ValidationError(
      "No opted-in Contacts match this audience filter and channel",
    );
  }

  const isScheduledFuture =
    parsed.data.scheduledAt &&
    new Date(parsed.data.scheduledAt).getTime() > Date.now();

  // 4. Create Campaign + Recipient snapshot rows
  const campaignId = await withLabTransaction(pool, scope, async (tx) => {
    const inserted = await tx
      .insert(campaigns)
      .values({
        labId: scope.labId,
        templateId: tpl.id,
        name: parsed.data.name,
        channel: tpl.channel,
        customContent: parsed.data.customContent,
        audienceFilter: parsed.data.audienceFilter,
        scheduledAt: parsed.data.scheduledAt
          ? new Date(parsed.data.scheduledAt)
          : null,
        idempotencyKey: parsed.data.idempotencyKey,
        status: isScheduledFuture ? "scheduled" : "sending",
        optedInCount: audience.eligible.length,
        excludedOptOutCount: audience.excludedOptOutCount,
        createdBy: scope.actorId,
      })
      .returning({ id: campaigns.id });

    const id = inserted[0]!.id;

    await tx.insert(campaignRecipients).values(
      audience.eligible.map((c) => ({
        labId: scope.labId,
        campaignId: id,
        contactId: c.contactId,
        deliveryStatus: "queued" as const,
      })),
    );

    await tx.insert(auditLogs).values({
      labId: scope.labId,
      actorUserId: scope.actorId,
      actorRole: scope.role,
      action: "marketing.campaign.launched",
      entityType: "campaign",
      entityId: id,
      metadata: {
        name: parsed.data.name,
        channel: tpl.channel,
        optedInCount: audience.eligible.length,
        excludedOptOutCount: audience.excludedOptOutCount,
      },
    });

    return id;
  });

  // 5. Dispatch immediately (or leave queued if scheduled for future)
  let sentCount = 0;
  let failedCount = 0;

  if (!isScheduledFuture) {
    for (const recipient of audience.eligible) {
      const toAddress =
        tpl.channel === "whatsapp" ? recipient.phoneE164! : recipient.email!;
      const renderedBody = renderTemplate(tpl.body, {
        contact_name: recipient.contactName,
        customer_name: recipient.companyName,
        ...parsed.data.customContent,
      });

      try {
        const res = await transport.send({
          channel: tpl.channel,
          toAddress,
          toName: recipient.contactName,
          templateName: tpl.externalTemplateId || tpl.name,
          subject: tpl.subject,
          renderedBody,
        });

        await withLabTransaction(pool, scope, async (tx) => {
          await tx
            .update(campaignRecipients)
            .set({
              deliveryStatus: "sent",
              externalMessageId: res.externalMessageId,
              errorMessage: null,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(campaignRecipients.campaignId, campaignId),
                eq(campaignRecipients.contactId, recipient.contactId),
                eq(campaignRecipients.labId, scope.labId),
              ),
            );
        });
        sentCount++;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : "Delivery failed";
        await withLabTransaction(pool, scope, async (tx) => {
          await tx
            .update(campaignRecipients)
            .set({
              deliveryStatus: "failed",
              errorMessage: errMsg.slice(0, 300),
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(campaignRecipients.campaignId, campaignId),
                eq(campaignRecipients.contactId, recipient.contactId),
                eq(campaignRecipients.labId, scope.labId),
              ),
            );
        });
        failedCount++;
      }
    }

    const finalStatus: CampaignStatus =
      failedCount > 0 ? "partially_failed" : "completed";
    await withLabTransaction(pool, scope, async (tx) => {
      await tx
        .update(campaigns)
        .set({ status: finalStatus, updatedAt: new Date() })
        .where(and(eq(campaigns.id, campaignId), eq(campaigns.labId, scope.labId)));
    });
  }

  const all = await listCampaigns(pool, scope);
  const created = all.find((c) => c.id === campaignId)!;
  return {
    campaign: created,
    deduplicated: false,
    sentCount,
    failedCount,
  };
}

export async function listCampaigns(
  pool: Pool,
  scope: LabScope,
): Promise<CampaignRecord[]> {
  assertPermission(scope, "marketing:read");
  return withLabTransaction(pool, scope, async (tx) => {
    return tx
      .select({
        id: campaigns.id,
        labId: campaigns.labId,
        templateId: campaigns.templateId,
        templateName: templates.name,
        name: campaigns.name,
        channel: campaigns.channel,
        status: campaigns.status,
        optedInCount: campaigns.optedInCount,
        excludedOptOutCount: campaigns.excludedOptOutCount,
        scheduledAt: campaigns.scheduledAt,
        createdAt: campaigns.createdAt,
      })
      .from(campaigns)
      .innerJoin(templates, eq(campaigns.templateId, templates.id))
      .where(eq(campaigns.labId, scope.labId))
      .orderBy(desc(campaigns.createdAt));
  });
}

/**
 * Fetches both templates and campaigns inside a single Lab RLS transaction
 * (1 pooled connection instead of 2 parallel cold connections on `/marketing`).
 */
export async function listMarketingOverview(
  pool: Pool,
  scope: LabScope,
): Promise<{ templates: TemplateRecord[]; campaigns: CampaignRecord[] }> {
  assertPermission(scope, "marketing:read");
  return withLabTransaction(pool, scope, async (tx) => {
    const templateRows = await tx
      .select({
        id: templates.id,
        labId: templates.labId,
        channel: templates.channel,
        externalTemplateId: templates.externalTemplateId,
        name: templates.name,
        subject: templates.subject,
        body: templates.body,
        variables: templates.variables,
        approvalStatus: templates.approvalStatus,
        updatedAt: templates.updatedAt,
      })
      .from(templates)
      .where(eq(templates.labId, scope.labId))
      .orderBy(desc(templates.updatedAt));

    const campaignRows = await tx
      .select({
        id: campaigns.id,
        labId: campaigns.labId,
        templateId: campaigns.templateId,
        templateName: templates.name,
        name: campaigns.name,
        channel: campaigns.channel,
        status: campaigns.status,
        optedInCount: campaigns.optedInCount,
        excludedOptOutCount: campaigns.excludedOptOutCount,
        scheduledAt: campaigns.scheduledAt,
        createdAt: campaigns.createdAt,
      })
      .from(campaigns)
      .innerJoin(templates, eq(campaigns.templateId, templates.id))
      .where(eq(campaigns.labId, scope.labId))
      .orderBy(desc(campaigns.createdAt));

    return { templates: templateRows, campaigns: campaignRows };
  });
}

export async function getCampaignRecipients(
  pool: Pool,
  scope: LabScope,
  campaignId: string,
): Promise<CampaignRecipientRecord[]> {
  assertPermission(scope, "marketing:read");
  return withLabTransaction(pool, scope, async (tx) => {
    const rows = await tx
      .select({
        id: campaignRecipients.id,
        campaignId: campaignRecipients.campaignId,
        contactId: campaignRecipients.contactId,
        contactName: contacts.name,
        companyName: customers.companyName,
        phoneE164: contacts.phoneE164,
        email: contacts.email,
        channel: campaigns.channel,
        deliveryStatus: campaignRecipients.deliveryStatus,
        errorMessage: campaignRecipients.errorMessage,
        updatedAt: campaignRecipients.updatedAt,
      })
      .from(campaignRecipients)
      .innerJoin(campaigns, eq(campaignRecipients.campaignId, campaigns.id))
      .innerJoin(contacts, eq(campaignRecipients.contactId, contacts.id))
      .innerJoin(customers, eq(contacts.customerId, customers.id))
      .where(
        and(
          eq(campaignRecipients.labId, scope.labId),
          eq(campaignRecipients.campaignId, campaignId),
        ),
      );

    return rows.map((r) => ({
      id: r.id,
      campaignId: r.campaignId,
      contactId: r.contactId,
      contactName: r.contactName,
      companyName: r.companyName,
      address: r.channel === "whatsapp" ? r.phoneE164 : r.email,
      deliveryStatus: r.deliveryStatus,
      errorMessage: r.errorMessage,
      updatedAt: r.updatedAt,
    }));
  });
}

export async function retryFailedCampaignRecipient(
  pool: Pool,
  scope: LabScope,
  recipientId: string,
  transport: CampaignTransport = createDefaultCampaignTransport(pool, scope),
): Promise<CampaignRecipientRecord> {
  assertPermission(scope, "marketing:write");

  const target = await withLabTransaction(pool, scope, async (tx) => {
    const rows = await tx
      .select({
        id: campaignRecipients.id,
        campaignId: campaignRecipients.campaignId,
        contactId: campaignRecipients.contactId,
        deliveryStatus: campaignRecipients.deliveryStatus,
        channel: campaigns.channel,
        customContent: campaigns.customContent,
        templateName: templates.name,
        externalTemplateId: templates.externalTemplateId,
        subject: templates.subject,
        body: templates.body,
        contactName: contacts.name,
        companyName: customers.companyName,
        phoneE164: contacts.phoneE164,
        email: contacts.email,
        whatsappConsent: contacts.whatsappConsent,
        emailConsent: contacts.emailConsent,
      })
      .from(campaignRecipients)
      .innerJoin(campaigns, eq(campaignRecipients.campaignId, campaigns.id))
      .innerJoin(templates, eq(campaigns.templateId, templates.id))
      .innerJoin(contacts, eq(campaignRecipients.contactId, contacts.id))
      .innerJoin(customers, eq(contacts.customerId, customers.id))
      .where(
        and(
          eq(campaignRecipients.id, recipientId),
          eq(campaignRecipients.labId, scope.labId),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  });

  if (!target) throw new NotFoundError("CampaignRecipient", recipientId);
  if (target.deliveryStatus !== "failed") {
    throw new ValidationError("Only failed deliveries can be retried");
  }

  // Re-verify consent before retry!
  const consent =
    target.channel === "whatsapp" ? target.whatsappConsent : target.emailConsent;
  if (consent !== "opted_in") {
    await withLabTransaction(pool, scope, async (tx) => {
      await tx
        .update(campaignRecipients)
        .set({
          deliveryStatus: "skipped_opt_out",
          errorMessage: "Contact opted out before retry",
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(campaignRecipients.id, recipientId),
            eq(campaignRecipients.labId, scope.labId),
          ),
        );
    });
    throw new ValidationError("Contact has opted out; retry skipped");
  }

  const toAddress =
    target.channel === "whatsapp" ? target.phoneE164! : target.email!;
  const renderedBody = renderTemplate(target.body, {
    contact_name: target.contactName,
    customer_name: target.companyName,
    ...target.customContent,
  });

  const res = await transport.send({
    channel: target.channel,
    toAddress,
    toName: target.contactName,
    templateName: target.externalTemplateId || target.templateName,
    subject: target.subject,
    renderedBody,
  });

  await withLabTransaction(pool, scope, async (tx) => {
    await tx
      .update(campaignRecipients)
      .set({
        deliveryStatus: "sent",
        externalMessageId: res.externalMessageId,
        errorMessage: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(campaignRecipients.id, recipientId),
          eq(campaignRecipients.labId, scope.labId),
        ),
      );
  });

  const list = await getCampaignRecipients(pool, scope, target.campaignId);
  return list.find((r) => r.id === recipientId)!;
}

export async function handleBrevoEventWebhook(
  pool: Pool,
  labId: string,
  event: { event?: string; "message-id"?: string; email?: string },
): Promise<void> {
  const scope = { labId };
  const eventType = (event.event || "").toLowerCase();
  const msgId = event["message-id"];

  if (eventType === "unsubscribed" && event.email) {
    const contactRow = await withLabTransaction(pool, scope, async (tx) => {
      const found = await tx
        .select({ id: contacts.id })
        .from(contacts)
        .where(
          and(
            eq(contacts.labId, labId),
            eq(contacts.email, event.email!.trim().toLowerCase()),
          ),
        )
        .limit(1);
      return found[0] ?? null;
    });
    if (contactRow) {
      await recordChannelOptOut(pool, scope, contactRow.id, "email");
    }
    return;
  }

  if (!msgId) return;
  const statusMap: Record<string, RecipientDeliveryStatus> = {
    delivered: "delivered",
    unique_opened: "opened",
    opened: "opened",
    click: "clicked",
    hard_bounce: "failed",
    soft_bounce: "failed",
  };
  const nextStatus = statusMap[eventType];
  if (!nextStatus) return;

  await withLabTransaction(pool, scope, async (tx) => {
    await tx
      .update(campaignRecipients)
      .set({ deliveryStatus: nextStatus, updatedAt: new Date() })
      .where(
        and(
          eq(campaignRecipients.labId, labId),
          eq(campaignRecipients.externalMessageId, msgId),
        ),
      );
  });
}
