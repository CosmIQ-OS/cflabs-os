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

import { and, desc, eq, inArray, or } from "drizzle-orm";
import type { Pool } from "pg";
import { withLabTransaction } from "@/db/client";
import { contacts, customers, type ConsentState } from "@/db/schema";
import { NotFoundError } from "@/shared/errors";
import { assertPermission, type LabScope } from "@/shared/scope";

export interface ContactRecord {
  id: string;
  labId: string;
  customerId: string;
  name: string;
  companyName: string;
  gstinText: string | null;
  phoneE164: string | null;
  email: string | null;
  whatsappConsent: ConsentState;
  emailConsent: ConsentState;
}

export async function findOrCreateContact(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  input: {
    name?: string;
    companyName?: string;
    phoneE164?: string | null;
    email?: string | null;
  },
): Promise<ContactRecord> {
  const normEmail = input.email?.trim().toLowerCase() || null;
  const normPhone = input.phoneE164?.trim() || null;

  return withLabTransaction(pool, scope, async (tx) => {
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
      .returning({ id: customers.id, companyName: customers.companyName, gstinText: customers.gstinText });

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
    };
  });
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
): Promise<void> {
  await withLabTransaction(pool, scope, async (tx) => {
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
    if (patch.gstinText?.trim()) customerUpdates.gstinText = patch.gstinText.trim().toUpperCase();

    if (Object.keys(customerUpdates).length > 0) {
      await tx
        .update(customers)
        .set({ ...customerUpdates, updatedAt: new Date() })
        .where(and(eq(customers.id, row.customerId), eq(customers.labId, scope.labId)));
    }
  });
}

export async function recordChannelOptOut(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  contactId: string,
  channel: "whatsapp" | "email",
): Promise<void> {
  const now = new Date();
  await withLabTransaction(pool, scope, async (tx) => {
    const patch =
      channel === "whatsapp"
        ? { whatsappConsent: "opted_out" as const, whatsappConsentAt: now, updatedAt: now }
        : { emailConsent: "opted_out" as const, emailConsentAt: now, updatedAt: now };

    await tx
      .update(contacts)
      .set(patch)
      .where(and(eq(contacts.id, contactId), eq(contacts.labId, scope.labId)));
  });
}

export interface CustomerWithContacts {
  id: string;
  companyName: string;
  gstinText: string | null;
  status: "confirmed" | "unconfirmed";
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
      tags: cust.tags,
      updatedAt: cust.updatedAt,
      contacts: byCustomer.get(cust.id) ?? [],
    }));
  });
}
