/**
 * CONTRACT: LeadsModule (see DESIGN.md §7.6, R17)
 *
 * GUARANTEES:
 *   - Progressively creates and updates a Lab-scoped Lead per Conversation
 *     (`Partial` -> `New` once required intake answers are complete, or
 *     `Unsupported` when the requested service is not offered).
 *   - Merges newly extracted intake answers with previously captured answers
 *     without losing earlier fields.
 *
 * EXPECTS:
 *   - `pool` connected as `cflabs_app_role` and explicit `LabScope`.
 *
 * FAILURE BEHAVIOR:
 *   - Unauthorized reads → `ForbiddenError`.
 *
 * DOES NOT:
 *   - Draft quotations, compute prices, or send customer messages.
 */

import { and, desc, eq } from "drizzle-orm";
import type { Pool } from "pg";
import { z } from "zod";
import { runInLabTx, withLabTransaction, type AppDb } from "@/db/client";
import {
  auditLogs,
  contacts,
  customers,
  leads,
  services,
  type ChannelKind,
  type LeadApprovalGate,
  type LeadApprovalStatus,
  type LeadPaymentStatus,
  type LeadStatus,
} from "@/db/schema";
import { NotFoundError, ValidationError } from "@/shared/errors";
import { assertPermission, type LabScope } from "@/shared/scope";

export const updateLeadInputSchema = z.object({
  status: z
    .enum(["Partial", "New", "Follow-up", "Won", "Lost", "Unsupported"])
    .optional(),
  notes: z.string().max(4000).optional(),
  assignedUserId: z.string().uuid().nullable().optional(),
  paymentStatus: z
    .enum(["not_requested", "pending", "paid", "failed", "refunded"])
    .optional(),
  paymentAmount: z.number().int().nonnegative().nullable().optional(),
  paymentReference: z.string().trim().max(200).nullable().optional(),
  followUpAt: z.coerce.date().nullable().optional(),
});

export const leadApprovalActionSchema = z.object({
  action: z.enum([
    "request",
    "approve",
    "reject",
    "ask_customer",
    "follow_up",
  ]),
  message: z.string().trim().max(4000).optional(),
  templateName: z.string().trim().max(120).nullable().optional(),
});

export interface LeadRecord {
  id: string;
  labId: string;
  conversationId: string;
  customerId: string;
  contactId: string;
  serviceId: string | null;
  serviceName: string | null;
  requestedServiceText: string | null;
  status: LeadStatus;
  intakeAnswers: Record<string, string>;
  sourceChannel: ChannelKind;
  contactName: string;
  companyName: string;
  notes: string;
  approvalGate: LeadApprovalGate | null;
  approvalStatus: LeadApprovalStatus;
  approvalRequestedAt: Date | null;
  approvalDecidedAt: Date | null;
  approvalDecidedBy: string | null;
  paymentStatus: LeadPaymentStatus;
  paymentAmount: number | null;
  paymentReference: string | null;
  followUpAt: Date | null;
  followUpCount: number;
  lastFollowUpAt: Date | null;
  updatedAt: Date;
}

const leadSelection = {
  id: leads.id,
  labId: leads.labId,
  conversationId: leads.conversationId,
  customerId: leads.customerId,
  contactId: leads.contactId,
  serviceId: leads.serviceId,
  serviceName: services.name,
  requestedServiceText: leads.requestedServiceText,
  status: leads.status,
  intakeAnswers: leads.intakeAnswers,
  sourceChannel: leads.sourceChannel,
  contactName: contacts.name,
  companyName: customers.companyName,
  notes: leads.notes,
  approvalGate: leads.approvalGate,
  approvalStatus: leads.approvalStatus,
  approvalRequestedAt: leads.approvalRequestedAt,
  approvalDecidedAt: leads.approvalDecidedAt,
  approvalDecidedBy: leads.approvalDecidedBy,
  paymentStatus: leads.paymentStatus,
  paymentAmount: leads.paymentAmount,
  paymentReference: leads.paymentReference,
  followUpAt: leads.followUpAt,
  followUpCount: leads.followUpCount,
  lastFollowUpAt: leads.lastFollowUpAt,
  updatedAt: leads.updatedAt,
} as const;

const APPROVAL_GATE_BY_STATUS: Record<LeadStatus, LeadApprovalGate | null> = {
  Partial: "H1",
  New: "H3",
  "Follow-up": "H5",
  Unsupported: "H2",
  Won: null,
  Lost: null,
};

const APPROVAL_MESSAGES: Record<LeadApprovalGate, string> = {
  H1: "Thanks for your enquiry. We have verified your customer details and will prepare your quotation shortly.",
  H2: "Thanks for the details. We have confirmed the custom test scope and will prepare your quotation shortly.",
  H3: "Your quotation is ready. Please review it and let us know if you have any questions.",
  H4: "Just following up on your testing enquiry. Please let us know if you need any help moving forward.",
  H5: "We have reviewed your negotiation request. An updated quotation is on its way.",
};

const ASK_CUSTOMER_MESSAGE =
  "Could you please share a few more details so we can proceed with your testing request?";
const FOLLOW_UP_MESSAGE =
  "Just following up on your testing enquiry. Please let us know if you need any help moving forward.";

export function deriveApprovalGate(
  status: LeadStatus,
): LeadApprovalGate | null {
  return APPROVAL_GATE_BY_STATUS[status];
}

function nextStatusAfterApproval(
  gate: LeadApprovalGate,
  current: LeadStatus,
): LeadStatus {
  if (gate === "H1" || gate === "H2") return "New";
  if (gate === "H3" || gate === "H5") return "Follow-up";
  return current;
}

export async function getLeadByConversation(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  conversationId: string,
  existingTx?: AppDb,
): Promise<LeadRecord | null> {
  return runInLabTx(pool, scope, async (tx) => {
    const rows = await tx
      .select(leadSelection)
      .from(leads)
      .innerJoin(contacts, eq(leads.contactId, contacts.id))
      .innerJoin(customers, eq(leads.customerId, customers.id))
      .leftJoin(services, eq(leads.serviceId, services.id))
      .where(
        and(
          eq(leads.labId, scope.labId),
          eq(leads.conversationId, conversationId),
        ),
      )
      .limit(1);

    return rows[0] ?? null;
  }, existingTx);
}

async function getLeadById(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  leadId: string,
): Promise<LeadRecord | null> {
  return withLabTransaction(pool, scope, async (tx) => {
    const rows = await tx
      .select(leadSelection)
      .from(leads)
      .innerJoin(contacts, eq(leads.contactId, contacts.id))
      .innerJoin(customers, eq(leads.customerId, customers.id))
      .leftJoin(services, eq(leads.serviceId, services.id))
      .where(and(eq(leads.labId, scope.labId), eq(leads.id, leadId)))
      .limit(1);

    return rows[0] ?? null;
  });
}

export async function upsertProgressiveLead(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  input: {
    conversationId: string;
    customerId: string;
    contactId: string;
    serviceId?: string | null;
    requestedServiceText?: string | null;
    status: "Partial" | "New" | "Unsupported";
    newAnswers: Record<string, string>;
    sourceChannel: ChannelKind;
  },
  existingTx?: AppDb,
): Promise<LeadRecord> {
  return runInLabTx(pool, scope, async (tx) => {
    const existing = await tx
      .select()
      .from(leads)
      .where(
        and(
          eq(leads.labId, scope.labId),
          eq(leads.conversationId, input.conversationId),
        ),
      )
      .limit(1);

    const prev = existing[0];
    const mergedAnswers: Record<string, string> = {
      ...(prev?.intakeAnswers ?? {}),
    };
    for (const [k, v] of Object.entries(input.newAnswers)) {
      if (typeof v === "string" && v.trim().length > 0) {
        mergedAnswers[k] = v.trim();
      }
    }

    if (!prev) {
      await tx.insert(leads).values({
        labId: scope.labId,
        conversationId: input.conversationId,
        customerId: input.customerId,
        contactId: input.contactId,
        serviceId: input.serviceId ?? null,
        requestedServiceText: input.requestedServiceText ?? null,
        status: input.status,
        intakeAnswers: mergedAnswers,
        sourceChannel: input.sourceChannel,
      });
    } else {
      await tx
        .update(leads)
        .set({
          serviceId: input.serviceId !== undefined ? input.serviceId : prev.serviceId,
          requestedServiceText:
            input.requestedServiceText !== undefined
              ? input.requestedServiceText
              : prev.requestedServiceText,
          status: input.status,
          intakeAnswers: mergedAnswers,
          updatedAt: new Date(),
        })
        .where(and(eq(leads.id, prev.id), eq(leads.labId, scope.labId)));
    }

    const lead = await getLeadByConversation(pool, scope, input.conversationId, tx);
    return lead!;
  }, existingTx);
}

export async function listLeads(
  pool: Pool,
  scope: LabScope,
): Promise<LeadRecord[]> {
  assertPermission(scope, "leads:read");
  return withLabTransaction(pool, scope, async (tx) => {
    return tx
      .select(leadSelection)
      .from(leads)
      .innerJoin(contacts, eq(leads.contactId, contacts.id))
      .innerJoin(customers, eq(leads.customerId, customers.id))
      .leftJoin(services, eq(leads.serviceId, services.id))
      .where(eq(leads.labId, scope.labId))
      .orderBy(desc(leads.updatedAt));
  });
}

export async function updateLead(
  pool: Pool,
  scope: LabScope,
  leadId: string,
  rawInput: unknown,
): Promise<LeadRecord> {
  assertPermission(scope, "leads:write");
  const parsed = updateLeadInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid lead update", {
      issues: parsed.error.flatten().fieldErrors,
    });
  }

  return withLabTransaction(pool, scope, async (tx) => {
    const patch: Partial<typeof leads.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (parsed.data.status !== undefined) patch.status = parsed.data.status;
    if (parsed.data.notes !== undefined) patch.notes = parsed.data.notes;
    if (parsed.data.assignedUserId !== undefined) {
      patch.assignedUserId = parsed.data.assignedUserId;
    }
    if (parsed.data.paymentStatus !== undefined) {
      patch.paymentStatus = parsed.data.paymentStatus;
    }
    if (parsed.data.paymentAmount !== undefined) {
      patch.paymentAmount = parsed.data.paymentAmount;
    }
    if (parsed.data.paymentReference !== undefined) {
      patch.paymentReference = parsed.data.paymentReference;
    }
    if (parsed.data.followUpAt !== undefined) {
      patch.followUpAt = parsed.data.followUpAt;
    }

    const isPaymentUpdate =
      parsed.data.paymentStatus !== undefined ||
      parsed.data.paymentAmount !== undefined ||
      parsed.data.paymentReference !== undefined;

    const updated = await tx
      .update(leads)
      .set(patch)
      .where(and(eq(leads.id, leadId), eq(leads.labId, scope.labId)))
      .returning({ id: leads.id, conversationId: leads.conversationId });

    const row = updated[0];
    if (!row) throw new NotFoundError("Lead", leadId);

    await tx.insert(auditLogs).values({
      labId: scope.labId,
      actorUserId: scope.actorId,
      actorRole: scope.role,
      action: isPaymentUpdate ? "leads.payment.updated" : "leads.lead.updated",
      entityType: "lead",
      entityId: leadId,
      metadata: parsed.data,
    });

    const refreshed = await getLeadByConversation(pool, scope, row.conversationId, tx);
    return refreshed!;
  });
}

export interface LeadApprovalResult {
  lead: LeadRecord;
  notify?: { body: string };
}

export async function applyLeadApprovalAction(
  pool: Pool,
  scope: LabScope,
  leadId: string,
  rawInput: unknown,
): Promise<LeadApprovalResult> {
  assertPermission(scope, "leads:write");
  const parsed = leadApprovalActionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid approval action", {
      issues: parsed.error.flatten().fieldErrors,
    });
  }

  const lead = await getLeadById(pool, scope, leadId);
  if (!lead) throw new NotFoundError("Lead", leadId);

  if (
    (parsed.data.action === "ask_customer" ||
      parsed.data.action === "follow_up") &&
    (lead.status === "Won" || lead.status === "Lost")
  ) {
    throw new ValidationError(
      "Completed or lost orders cannot be followed up",
    );
  }

  const now = new Date();
  const patch: Partial<typeof leads.$inferInsert> = { updatedAt: now };
  const gate = lead.approvalGate ?? deriveApprovalGate(lead.status);
  let action: string;
  let metadata: Record<string, unknown> = {};
  let notify: { body: string } | undefined;

  switch (parsed.data.action) {
    case "request": {
      if (!gate) {
        throw new ValidationError("This order no longer needs approval");
      }
      patch.approvalGate = gate;
      patch.approvalStatus = "pending";
      patch.approvalRequestedAt = now;
      patch.approvalDecidedAt = null;
      patch.approvalDecidedBy = null;
      action = "leads.approval.requested";
      metadata = { gate };
      break;
    }
    case "approve": {
      if (!gate) {
        throw new ValidationError("This order no longer needs approval");
      }
      patch.approvalGate = gate;
      patch.approvalStatus = "approved";
      patch.approvalDecidedAt = now;
      patch.approvalDecidedBy = scope.actorId;
      patch.status = nextStatusAfterApproval(gate, lead.status);
      action = "leads.approval.approved";
      metadata = { gate };
      notify = { body: APPROVAL_MESSAGES[gate] };
      break;
    }
    case "reject": {
      patch.approvalStatus = "rejected";
      patch.approvalDecidedAt = now;
      patch.approvalDecidedBy = scope.actorId;
      patch.status = "Lost";
      action = "leads.approval.rejected";
      metadata = { gate };
      break;
    }
    case "ask_customer": {
      patch.approvalGate = gate;
      patch.approvalStatus = gate ? "pending" : lead.approvalStatus;
      patch.status = "Partial";
      patch.followUpCount = lead.followUpCount + 1;
      patch.lastFollowUpAt = now;
      patch.followUpAt = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
      action = "leads.approval.ask_customer";
      metadata = { gate };
      notify = { body: parsed.data.message || ASK_CUSTOMER_MESSAGE };
      break;
    }
    case "follow_up": {
      patch.status =
        lead.status === "Won" || lead.status === "Lost"
          ? lead.status
          : "Follow-up";
      patch.followUpCount = lead.followUpCount + 1;
      patch.lastFollowUpAt = now;
      patch.followUpAt = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
      action = "leads.followup.sent";
      metadata = { gate: "H4" };
      notify = { body: parsed.data.message || FOLLOW_UP_MESSAGE };
      break;
    }
  }

  await withLabTransaction(pool, scope, async (tx) => {
    await tx
      .update(leads)
      .set(patch)
      .where(and(eq(leads.id, leadId), eq(leads.labId, scope.labId)));

    await tx.insert(auditLogs).values({
      labId: scope.labId,
      actorUserId: scope.actorId,
      actorRole: scope.role,
      action,
      entityType: "lead",
      entityId: leadId,
      metadata,
    });
  });

  const refreshed = await getLeadById(pool, scope, leadId);
  if (!refreshed) throw new NotFoundError("Lead", leadId);
  return { lead: refreshed, notify };
}
