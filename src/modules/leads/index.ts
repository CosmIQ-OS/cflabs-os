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
import { withLabTransaction } from "@/db/client";
import {
  auditLogs,
  contacts,
  customers,
  leads,
  services,
  type ChannelKind,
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
  updatedAt: Date;
}

export async function getLeadByConversation(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  conversationId: string,
): Promise<LeadRecord | null> {
  return withLabTransaction(pool, scope, async (tx) => {
    const rows = await tx
      .select({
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
        updatedAt: leads.updatedAt,
      })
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
): Promise<LeadRecord> {
  await withLabTransaction(pool, scope, async (tx) => {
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
  });

  const lead = await getLeadByConversation(pool, scope, input.conversationId);
  return lead!;
}

export async function listLeads(
  pool: Pool,
  scope: LabScope,
): Promise<LeadRecord[]> {
  assertPermission(scope, "leads:read");
  return withLabTransaction(pool, scope, async (tx) => {
    return tx
      .select({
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
        updatedAt: leads.updatedAt,
      })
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

  let conversationId = "";
  await withLabTransaction(pool, scope, async (tx) => {
    const patch: Partial<typeof leads.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (parsed.data.status !== undefined) patch.status = parsed.data.status;
    if (parsed.data.notes !== undefined) patch.notes = parsed.data.notes;
    if (parsed.data.assignedUserId !== undefined) {
      patch.assignedUserId = parsed.data.assignedUserId;
    }

    const updated = await tx
      .update(leads)
      .set(patch)
      .where(and(eq(leads.id, leadId), eq(leads.labId, scope.labId)))
      .returning({ id: leads.id, conversationId: leads.conversationId });

    const row = updated[0];
    if (!row) throw new NotFoundError("Lead", leadId);
    conversationId = row.conversationId;

    await tx.insert(auditLogs).values({
      labId: scope.labId,
      actorUserId: scope.actorId,
      actorRole: scope.role,
      action: "leads.lead.updated",
      entityType: "lead",
      entityId: leadId,
      metadata: parsed.data,
    });
  });

  const refreshed = await getLeadByConversation(pool, scope, conversationId);
  return refreshed!;
}
