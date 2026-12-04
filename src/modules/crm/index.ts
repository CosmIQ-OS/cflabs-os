/**
 * CONTRACT: CrmModule (see DESIGN.md §7.5, R16, R22.1)
 *
 * GUARANTEES:
 *   - Matches inbound Contacts by normalized email or E.164 phone within the
 *     active Lab (RLS-enforced), or auto-creates an `unconfirmed` Customer +
 *     Contact so FAQs remain zero-friction.
 *   - Progressively enriches Customer/Contact details (company name, plain-text
 *     GSTIN, name, email, phone) during service intake.
 *   - `recordChannelOptOut` immediately marks consent `opted_out` with timestamp.
 *
 * EXPECTS:
 *   - `pool` connected as `cflabs_app_role` and explicit `LabScope`.
 *
 * FAILURE BEHAVIOR:
 *   - Missing Contact on update → `NotFoundError`.
 *
 * DOES NOT:
 *   - Run GST/CIN API verification in v1 (Pro Plan Legal AI).
 *   - Overwrite an existing `opted_out` consent flag during enrichment.
 */

import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import type { Pool } from "pg";
import { runInLabTx, withLabTransaction, type AppDb } from "@/db/client";
import {
  auditLogs,
  contacts,
  customers,
  leads,
  type ConsentState,
} from "@/db/schema";
import {
  normalizeGstin,
  normalizePhoneE164,
  validateDisplayName,
  validateEmail,
  validateGstin,
  type OnboardingDraft,
} from "@/modules/onboarding/domain";
import { NotFoundError, ValidationError } from "@/shared/errors";
import { assertPermission, type LabScope } from "@/shared/scope";

export interface CustomerRecord {
  id: string;
  labId: string;
  companyName: string;
  gstinText: string | null;
  status: "confirmed" | "unconfirmed";
  awaitingStaffReview: boolean;
}

export interface ContactRecord {
  id: string;
  labId: string;
  customerId: string;
  name: string;
  companyName: string;
  gstinText: string | null;
  customerStatus: "confirmed" | "unconfirmed";
  awaitingStaffReview: boolean;
  phoneE164: string | null;
  email: string | null;
  whatsappConsent: ConsentState;
  emailConsent: ConsentState;
}

export async function findOrCreateContact(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  input: {
    contactId?: string;
    name?: string;
    companyName?: string;
    phoneE164?: string | null;
    email?: string | null;
  },
  existingTx?: AppDb,
): Promise<ContactRecord> {
  const normEmail = input.email?.trim().toLowerCase() || null;
  const normPhone = input.phoneE164?.trim() || null;

  return runInLabTx(pool, scope, async (tx) => {
    if (input.contactId) {
      const byId = await tx
        .select({
          id: contacts.id,
          labId: contacts.labId,
          customerId: contacts.customerId,
          name: contacts.name,
          companyName: customers.companyName,
          gstinText: customers.gstinText,
          customerStatus: customers.status,
          awaitingStaffReview: customers.awaitingStaffReview,
          phoneE164: contacts.phoneE164,
          email: contacts.email,
          whatsappConsent: contacts.whatsappConsent,
          emailConsent: contacts.emailConsent,
        })
        .from(contacts)
        .innerJoin(customers, eq(contacts.customerId, customers.id))
        .where(and(eq(contacts.labId, scope.labId), eq(contacts.id, input.contactId)))
        .limit(1);

      if (byId[0]) {
        return byId[0];
      }
      throw new NotFoundError("Contact", input.contactId);
    }

    if (normEmail || normPhone) {
      const matchClauses = [];
      if (normEmail) matchClauses.push(eq(contacts.email, normEmail));
      if (normPhone) matchClauses.push(eq(contacts.phoneE164, normPhone));

      const existing = await tx
        .select({
          id: contacts.id,
          labId: contacts.labId,
          customerId: contacts.customerId,
          name: contacts.name,
          companyName: customers.companyName,
          gstinText: customers.gstinText,
          customerStatus: customers.status,
          awaitingStaffReview: customers.awaitingStaffReview,
          phoneE164: contacts.phoneE164,
          email: contacts.email,
          whatsappConsent: contacts.whatsappConsent,
          emailConsent: contacts.emailConsent,
        })
        .from(contacts)
        .innerJoin(customers, eq(contacts.customerId, customers.id))
        .where(and(eq(contacts.labId, scope.labId), or(...matchClauses)))
        .limit(1);

      if (existing[0]) {
        return existing[0];
      }
    }

    const companyName = input.companyName?.trim() || "Unconfirmed Prospect";
    const contactName = input.name?.trim() || normEmail || normPhone || "Website Visitor";

    const insertedCustomer = await tx
      .insert(customers)
      .values({
        labId: scope.labId,
        companyName,
        status: "unconfirmed",
      })
      .returning({
        id: customers.id,
        companyName: customers.companyName,
        gstinText: customers.gstinText,
        status: customers.status,
        awaitingStaffReview: customers.awaitingStaffReview,
      });

    const customer = insertedCustomer[0]!;
    const insertedContact = await tx
      .insert(contacts)
      .values({
        labId: scope.labId,
        customerId: customer.id,
        name: contactName,
        phoneE164: normPhone,
        email: normEmail,
      })
      .returning({
        id: contacts.id,
        labId: contacts.labId,
        customerId: contacts.customerId,
        name: contacts.name,
        phoneE164: contacts.phoneE164,
        email: contacts.email,
        whatsappConsent: contacts.whatsappConsent,
        emailConsent: contacts.emailConsent,
      });

    const contact = insertedContact[0]!;
    return {
      ...contact,
      companyName: customer.companyName,
      gstinText: customer.gstinText,
      customerStatus: customer.status,
      awaitingStaffReview: customer.awaitingStaffReview,
    };
  }, existingTx);
}

export async function enrichContactFromIntake(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  contactId: string,
  patch: {
    name?: string;
    companyName?: string;
    email?: string;
    phoneE164?: string;
    gstinText?: string;
  },
  existingTx?: AppDb,
): Promise<void> {
  await runInLabTx(pool, scope, async (tx) => {
    const existing = await tx
      .select({ id: contacts.id, customerId: contacts.customerId })
      .from(contacts)
      .where(and(eq(contacts.id, contactId), eq(contacts.labId, scope.labId)))
      .limit(1);

    const row = existing[0];
    if (!row) throw new NotFoundError("Contact", contactId);

    const contactUpdates: Partial<typeof contacts.$inferInsert> = {};
    if (patch.name?.trim()) contactUpdates.name = patch.name.trim();
    if (patch.email?.trim()) contactUpdates.email = patch.email.trim().toLowerCase();
    if (patch.phoneE164?.trim()) contactUpdates.phoneE164 = patch.phoneE164.trim();

    if (Object.keys(contactUpdates).length > 0) {
      await tx
        .update(contacts)
        .set({ ...contactUpdates, updatedAt: new Date() })
        .where(and(eq(contacts.id, contactId), eq(contacts.labId, scope.labId)));
    }

    const customerUpdates: Partial<typeof customers.$inferInsert> = {};
    if (patch.companyName?.trim()) customerUpdates.companyName = patch.companyName.trim();
    if (patch.gstinText?.trim()) customerUpdates.gstinText = normalizeGstin(patch.gstinText);

    if (Object.keys(customerUpdates).length > 0) {
      await tx
        .update(customers)
        .set({ ...customerUpdates, updatedAt: new Date() })
        .where(and(eq(customers.id, row.customerId), eq(customers.labId, scope.labId)));
    }
  }, existingTx);
}

export async function findCustomerByGstin(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  normalizedGstin: string,
  existingTx?: AppDb,
): Promise<CustomerRecord | null> {
  const gstin = normalizeGstin(normalizedGstin);
  if (!gstin) return null;

  return runInLabTx(pool, scope, async (tx) => {
    const rows = await tx
      .select({
        id: customers.id,
        labId: customers.labId,
        companyName: customers.companyName,
        gstinText: customers.gstinText,
        status: customers.status,
        awaitingStaffReview: customers.awaitingStaffReview,
      })
      .from(customers)
      .where(
        and(
          eq(customers.labId, scope.labId),
          sql`UPPER(TRIM(${customers.gstinText})) = ${gstin}`,
        ),
      )
      .limit(1);

    return rows[0] ?? null;
  }, existingTx);
}

export async function linkContactToCustomer(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  input: {
    contactId: string;
    targetCustomerId: string;
    conversationId?: string;
    contactPatch?: {
      name?: string;
      phoneE164?: string;
      email?: string;
    };
  },
  existingTx?: AppDb,
): Promise<ContactRecord> {
  return runInLabTx(pool, scope, async (tx) => {
    const existingContact = await tx
      .select({
        id: contacts.id,
        customerId: contacts.customerId,
      })
      .from(contacts)
      .where(and(eq(contacts.id, input.contactId), eq(contacts.labId, scope.labId)))
      .limit(1);

    const row = existingContact[0];
    if (!row) throw new NotFoundError("Contact", input.contactId);

    const oldCustomerId = row.customerId;
    const now = new Date();

    const contactSet: Partial<typeof contacts.$inferInsert> = {
      customerId: input.targetCustomerId,
      updatedAt: now,
    };
    if (input.contactPatch?.name?.trim()) contactSet.name = input.contactPatch.name.trim();
    if (input.contactPatch?.phoneE164?.trim()) {
      contactSet.phoneE164 = input.contactPatch.phoneE164.trim();
    }
    if (input.contactPatch?.email?.trim()) {
      contactSet.email = input.contactPatch.email.trim().toLowerCase();
    }

    await tx
      .update(contacts)
      .set(contactSet)
      .where(and(eq(contacts.id, input.contactId), eq(contacts.labId, scope.labId)));

    // Re-link any Leads on this Contact/Conversation to the target Customer
    if (input.conversationId) {
      await tx
        .update(leads)
        .set({ customerId: input.targetCustomerId, updatedAt: now })
        .where(
          and(
            eq(leads.conversationId, input.conversationId),
            eq(leads.labId, scope.labId),
          ),
        );
    }

    // Delete orphaned unconfirmed placeholder Customer if no Contacts remain
    if (oldCustomerId !== input.targetCustomerId) {
      const remaining = await tx
        .select({ id: contacts.id })
        .from(contacts)
        .where(
          and(
            eq(contacts.customerId, oldCustomerId),
            eq(contacts.labId, scope.labId),
          ),
        )
        .limit(1);

      if (remaining.length === 0) {
        await tx
          .delete(customers)
          .where(
            and(
              eq(customers.id, oldCustomerId),
              eq(customers.labId, scope.labId),
              eq(customers.status, "unconfirmed"),
            ),
          );
      }
    }

    const updated = await tx
      .select({
        id: contacts.id,
        labId: contacts.labId,
        customerId: contacts.customerId,
        name: contacts.name,
        companyName: customers.companyName,
        gstinText: customers.gstinText,
        customerStatus: customers.status,
        awaitingStaffReview: customers.awaitingStaffReview,
        phoneE164: contacts.phoneE164,
        email: contacts.email,
        whatsappConsent: contacts.whatsappConsent,
        emailConsent: contacts.emailConsent,
      })
      .from(contacts)
      .innerJoin(customers, eq(contacts.customerId, customers.id))
      .where(and(eq(contacts.id, input.contactId), eq(contacts.labId, scope.labId)))
      .limit(1);

    return updated[0]!;
  }, existingTx);
}

export async function completeCustomerOnboarding(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  input: {
    contactId: string;
    customerId: string;
    draft: OnboardingDraft;
    status: "confirmed" | "unconfirmed";
    awaitingStaffReview: boolean;
  },
  existingTx?: AppDb,
): Promise<ContactRecord> {
  return runInLabTx(pool, scope, async (tx) => {
    const now = new Date();
    const customerSet: Partial<typeof customers.$inferInsert> = {
      status: input.status,
      awaitingStaffReview: input.awaitingStaffReview,
      updatedAt: now,
    };
    if (input.draft.companyName?.trim()) {
      customerSet.companyName = input.draft.companyName.trim();
    }
    if (input.draft.gstinText?.trim()) {
      customerSet.gstinText = normalizeGstin(input.draft.gstinText);
    }

    await tx
      .update(customers)
      .set(customerSet)
      .where(
        and(eq(customers.id, input.customerId), eq(customers.labId, scope.labId)),
      );

    const contactSet: Partial<typeof contacts.$inferInsert> = {
      updatedAt: now,
    };
    if (input.draft.contactName?.trim()) {
      contactSet.name = input.draft.contactName.trim();
    }
    if (input.draft.phoneE164?.trim()) {
      contactSet.phoneE164 = input.draft.phoneE164.trim();
    }
    if (input.draft.email?.trim()) {
      contactSet.email = input.draft.email.trim().toLowerCase();
    }

    await tx
      .update(contacts)
      .set(contactSet)
      .where(and(eq(contacts.id, input.contactId), eq(contacts.labId, scope.labId)));

    const updated = await tx
      .select({
        id: contacts.id,
        labId: contacts.labId,
        customerId: contacts.customerId,
        name: contacts.name,
        companyName: customers.companyName,
        gstinText: customers.gstinText,
        customerStatus: customers.status,
        awaitingStaffReview: customers.awaitingStaffReview,
        phoneE164: contacts.phoneE164,
        email: contacts.email,
        whatsappConsent: contacts.whatsappConsent,
        emailConsent: contacts.emailConsent,
      })
      .from(contacts)
      .innerJoin(customers, eq(contacts.customerId, customers.id))
      .where(and(eq(contacts.id, input.contactId), eq(contacts.labId, scope.labId)))
      .limit(1);

    if (!updated[0]) throw new NotFoundError("Contact", input.contactId);
    return updated[0];
  }, existingTx);
}

export async function recordChannelOptOut(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  contactId: string,
  channel: "whatsapp" | "email",
  existingTx?: AppDb,
): Promise<void> {
  const now = new Date();
  await runInLabTx(pool, scope, async (tx) => {
    const patch =
      channel === "whatsapp"
        ? { whatsappConsent: "opted_out" as const, whatsappConsentAt: now, updatedAt: now }
        : { emailConsent: "opted_out" as const, emailConsentAt: now, updatedAt: now };

    await tx
      .update(contacts)
      .set(patch)
      .where(and(eq(contacts.id, contactId), eq(contacts.labId, scope.labId)));
  }, existingTx);
}

export interface CustomerWithContacts {
  id: string;
  companyName: string;
  gstinText: string | null;
  status: "confirmed" | "unconfirmed";
  awaitingStaffReview: boolean;
  tags: string[];
  updatedAt: Date;
  contacts: Array<{
    id: string;
    name: string;
    phoneE164: string | null;
    email: string | null;
    whatsappConsent: ConsentState;
    emailConsent: ConsentState;
  }>;
}

export async function listCustomersWithContacts(
  pool: Pool,
  scope: LabScope,
  limit = 100,
): Promise<CustomerWithContacts[]> {
  assertPermission(scope, "customers:read");
  return withLabTransaction(pool, scope, async (tx) => {
    const customerRows = await tx
      .select()
      .from(customers)
      .where(eq(customers.labId, scope.labId))
      .orderBy(desc(customers.updatedAt))
      .limit(limit);

    if (customerRows.length === 0) {
      return [];
    }

    const customerIds = customerRows.map((c) => c.id);
    const contactRows = await tx
      .select()
      .from(contacts)
      .where(
        and(
          eq(contacts.labId, scope.labId),
          inArray(contacts.customerId, customerIds),
        ),
      );

    const byCustomer = new Map<string, CustomerWithContacts["contacts"]>();
    for (const c of contactRows) {
      const list = byCustomer.get(c.customerId) ?? [];
      list.push({
        id: c.id,
        name: c.name,
        phoneE164: c.phoneE164,
        email: c.email,
        whatsappConsent: c.whatsappConsent,
        emailConsent: c.emailConsent,
      });
      byCustomer.set(c.customerId, list);
    }

    return customerRows.map((cust) => ({
      id: cust.id,
      companyName: cust.companyName,
      gstinText: cust.gstinText,
      status: cust.status,
      awaitingStaffReview: cust.awaitingStaffReview,
      tags: cust.tags,
      updatedAt: cust.updatedAt,
      contacts: byCustomer.get(cust.id) ?? [],
    }));
  });
}

export interface UpdateCustomerInput {
  companyName?: string;
  gstinText?: string | null;
  contactId?: string;
  contactName?: string;
  phoneE164?: string | null;
  email?: string | null;
  confirm?: boolean;
}

export async function updateAndConfirmCustomer(
  pool: Pool,
  scope: LabScope,
  customerId: string,
  patch: UpdateCustomerInput,
): Promise<CustomerWithContacts> {
  assertPermission(scope, "customers:write");

  // Validate inputs upfront
  let normalizedGstin: string | null | undefined = undefined;
  if (patch.gstinText !== undefined) {
    if (patch.gstinText === null || patch.gstinText.trim() === "") {
      normalizedGstin = null;
    } else {
      const check = validateGstin(patch.gstinText);
      if (!check.valid || !check.normalized) {
        throw new ValidationError(check.error || "Invalid GSTIN format");
      }
      normalizedGstin = check.normalized;
    }
  }

  let normalizedCompany: string | undefined = undefined;
  if (patch.companyName !== undefined) {
    const check = validateDisplayName(patch.companyName, "Company Name");
    if (!check.valid || !check.normalized) {
      throw new ValidationError(check.error || "Invalid Company Name");
    }
    normalizedCompany = check.normalized;
  }

  let normalizedContactName: string | undefined = undefined;
  if (patch.contactName !== undefined) {
    const check = validateDisplayName(patch.contactName, "Contact Person");
    if (!check.valid || !check.normalized) {
      throw new ValidationError(check.error || "Invalid Contact Person");
    }
    normalizedContactName = check.normalized;
  }

  let normalizedPhone: string | null | undefined = undefined;
  if (patch.phoneE164 !== undefined) {
    if (patch.phoneE164 === null || patch.phoneE164.trim() === "") {
      normalizedPhone = null;
    } else {
      const check = normalizePhoneE164(patch.phoneE164);
      if (!check.valid || !check.normalized) {
        throw new ValidationError(check.error || "Invalid Phone Number");
      }
      normalizedPhone = check.normalized;
    }
  }

  let normalizedEmail: string | null | undefined = undefined;
  if (patch.email !== undefined) {
    if (patch.email === null || patch.email.trim() === "") {
      normalizedEmail = null;
    } else {
      const check = validateEmail(patch.email);
      if (!check.valid || !check.normalized) {
        throw new ValidationError(check.error || "Invalid Email Address");
      }
      normalizedEmail = check.normalized;
    }
  }

  try {
    return await withLabTransaction(pool, scope, async (tx) => {
      const existingRows = await tx
        .select()
        .from(customers)
        .where(and(eq(customers.id, customerId), eq(customers.labId, scope.labId)))
        .limit(1);

      const existing = existingRows[0];
      if (!existing) throw new NotFoundError("Customer", customerId);

      // Check per-Lab GSTIN uniqueness before updating
      if (normalizedGstin) {
        const dup = await tx
          .select({ id: customers.id, companyName: customers.companyName })
          .from(customers)
          .where(
            and(
              eq(customers.labId, scope.labId),
              sql`UPPER(TRIM(${customers.gstinText})) = ${normalizedGstin}`,
              sql`${customers.id} <> ${customerId}`,
            ),
          )
          .limit(1);

        if (dup[0]) {
          throw new ValidationError(
            `GSTIN ${normalizedGstin} is already assigned to ${dup[0].companyName}.`,
          );
        }
      }

      const now = new Date();
      const customerSet: Partial<typeof customers.$inferInsert> = {
        updatedAt: now,
      };
      if (normalizedCompany !== undefined) customerSet.companyName = normalizedCompany;
      if (normalizedGstin !== undefined) customerSet.gstinText = normalizedGstin;
      if (patch.confirm) {
        customerSet.status = "confirmed";
        customerSet.awaitingStaffReview = false;
      }

      const updatedRows = await tx
        .update(customers)
        .set(customerSet)
        .where(and(eq(customers.id, customerId), eq(customers.labId, scope.labId)))
        .returning();
      const updatedCustomer = updatedRows[0]!;

      // Update primary Contact if any contact fields were supplied
      const hasContactPatch =
        normalizedContactName !== undefined ||
        normalizedPhone !== undefined ||
        normalizedEmail !== undefined;
      if (hasContactPatch) {
        let targetContactId = patch.contactId;
        if (!targetContactId) {
          const firstContact = await tx
            .select({ id: contacts.id })
            .from(contacts)
            .where(
              and(
                eq(contacts.customerId, customerId),
                eq(contacts.labId, scope.labId),
              ),
            )
            .limit(1);
          targetContactId = firstContact[0]?.id;
        }

        if (targetContactId) {
          const contactSet: Partial<typeof contacts.$inferInsert> = {
            updatedAt: now,
          };
          if (normalizedContactName !== undefined) {
            contactSet.name = normalizedContactName;
          }
          if (normalizedPhone !== undefined) {
            contactSet.phoneE164 = normalizedPhone;
          }
          if (normalizedEmail !== undefined) {
            contactSet.email = normalizedEmail;
          }

          await tx
            .update(contacts)
            .set(contactSet)
            .where(
              and(
                eq(contacts.id, targetContactId),
                eq(contacts.customerId, customerId),
                eq(contacts.labId, scope.labId),
              ),
            );
        }
      }

      await tx.insert(auditLogs).values({
        labId: scope.labId,
        actorUserId: scope.actorId,
        actorRole: scope.role,
        action: patch.confirm ? "crm.customer.confirmed" : "crm.customer.updated",
        entityType: "customer",
        entityId: customerId,
        metadata: {
          confirmed: Boolean(patch.confirm),
          gstinText: updatedCustomer.gstinText,
          companyName: updatedCustomer.companyName,
        },
      });

      const contactRows = await tx
        .select()
        .from(contacts)
        .where(
          and(
            eq(contacts.labId, scope.labId),
            eq(contacts.customerId, customerId),
          ),
        );

      return {
        id: updatedCustomer.id,
        companyName: updatedCustomer.companyName,
        gstinText: updatedCustomer.gstinText,
        status: updatedCustomer.status,
        awaitingStaffReview: updatedCustomer.awaitingStaffReview,
        tags: updatedCustomer.tags,
        updatedAt: updatedCustomer.updatedAt,
        contacts: contactRows.map((c) => ({
          id: c.id,
          name: c.name,
          phoneE164: c.phoneE164,
          email: c.email,
          whatsappConsent: c.whatsappConsent,
          emailConsent: c.emailConsent,
        })),
      };
    });
  } catch (err) {
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      (err as { code?: string }).code === "23505"
    ) {
      throw new ValidationError("A Customer with this GSTIN already exists in this Lab.");
    }
    throw err;
  }
}
