/**
 * Seam 3 Integration Suite: `updateAndConfirmCustomer` RBAC, GSTIN validation & uniqueness,
 * Audit Log creation, and immediate Onboarding Gate bypass on next `handleInboundEnquiry`.
 * Runs against real Neon Postgres (`cflabs_app_role` with RLS active).
 */

import "dotenv/config";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDbPool } from "@/db/client";
import { updateAndConfirmCustomer } from "@/modules/crm";
import { handleInboundEnquiry } from "@/modules/enquiry";
import { createDeterministicFallbackLlmClient } from "@/modules/enquiry/llm-client";
import { ForbiddenError, ValidationError } from "@/shared/errors";
import type { LabScope } from "@/shared/scope";

const GSTIN_STAFF_1 = "32AAACF1234A1ZO";
const GSTIN_STAFF_2 = "27AAPFU0939F1ZV";

describe("Seam 3: Staff Customer Verification & Manual Confirmation (Real Neon Postgres)", () => {
  const migratorUrl = process.env.DATABASE_MIGRATOR_URL;
  const appUrl = process.env.DATABASE_URL;
  if (!migratorUrl || !appUrl) {
    throw new Error("DATABASE_MIGRATOR_URL and DATABASE_URL are required");
  }

  let migratorPool: Pool;
  let appPool: Pool;
  let salesScope: LabScope;
  let marketingScope: LabScope;
  const createdCustomerIds: string[] = [];
  const createdConversationIds: string[] = [];
  const llm = createDeterministicFallbackLlmClient();

  beforeAll(async () => {
    migratorPool = new Pool({ connectionString: migratorUrl });
    appPool = createDbPool(appUrl);

    const labRes = await migratorPool.query<{ id: string }>(
      "SELECT id FROM core.labs WHERE slug = 'malabar-spice-labs' LIMIT 1",
    );
    const salesRes = await migratorPool.query<{ id: string }>(
      "SELECT id FROM core.users WHERE email = 'sales@malabarlabs.in' LIMIT 1",
    );
    const marketingRes = await migratorPool.query<{ id: string }>(
      "SELECT id FROM core.users WHERE email = 'marketing@malabarlabs.in' LIMIT 1",
    );

    const labId = labRes.rows[0]!.id;
    salesScope = { labId, actorId: salesRes.rows[0]!.id, role: "sales" };
    marketingScope = {
      labId,
      actorId: marketingRes.rows[0]!.id,
      role: "marketing",
    };

    await migratorPool.query(
      "DELETE FROM core.customers WHERE lab_id = $1 AND gstin_text = ANY($2::text[])",
      [labId, [GSTIN_STAFF_1, GSTIN_STAFF_2]],
    );
  });

  afterAll(async () => {
    if (createdConversationIds.length > 0) {
      await migratorPool.query(
        "DELETE FROM core.conversations WHERE id = ANY($1::uuid[])",
        [createdConversationIds],
      );
    }
    if (createdCustomerIds.length > 0) {
      await migratorPool.query(
        "DELETE FROM core.customers WHERE id = ANY($1::uuid[])",
        [createdCustomerIds],
      );
    }
    await appPool.end();
    await migratorPool.end();
  });

  it("test_updateAndConfirmCustomer_rbacValidationAuditAndImmediateGateBypass", async () => {
    const email = `staff-confirm-${Date.now()}@malabarhome.in`;

    // Seed an unconfirmed Customer awaiting staff review (e.g., No-GSTIN fallback)
    const custRes = await migratorPool.query<{ id: string }>(
      `INSERT INTO core.customers (lab_id, company_name, status, awaiting_staff_review)
       VALUES ($1, 'Unverified Home Spices', 'unconfirmed', true)
       RETURNING id`,
      [salesScope.labId],
    );
    const customerId = custRes.rows[0]!.id;
    createdCustomerIds.push(customerId);

    const contactRes = await migratorPool.query<{ id: string }>(
      `INSERT INTO core.contacts (lab_id, customer_id, name, email, phone_e164)
       VALUES ($1, $2, 'Deepa Nair', $3, '+919847001122')
       RETURNING id`,
      [salesScope.labId, customerId, email],
    );
    const contactId = contactRes.rows[0]!.id;

    // 1. Marketing role lacks `customers:write` -> ForbiddenError
    await expect(
      updateAndConfirmCustomer(appPool, marketingScope, customerId, {
        confirm: true,
      }),
    ).rejects.toThrow(ForbiddenError);

    // 2. Invalid GSTIN -> ValidationError
    await expect(
      updateAndConfirmCustomer(appPool, salesScope, customerId, {
        gstinText: "32AAACF1234A1ZP",
        confirm: true,
      }),
    ).rejects.toThrow(ValidationError);

    // 3. Seed another Customer with GSTIN_STAFF_2 to verify duplicate GSTIN -> ValidationError
    const otherCust = await migratorPool.query<{ id: string }>(
      `INSERT INTO core.customers (lab_id, company_name, gstin_text, status)
       VALUES ($1, 'Other Spice Corp', $2, 'confirmed')
       RETURNING id`,
      [salesScope.labId, GSTIN_STAFF_2],
    );
    createdCustomerIds.push(otherCust.rows[0]!.id);

    await expect(
      updateAndConfirmCustomer(appPool, salesScope, customerId, {
        gstinText: GSTIN_STAFF_2.toLowerCase(),
        confirm: true,
      }),
    ).rejects.toThrow(ValidationError);

    // 4. Sales staff updates details + valid GSTIN and confirms -> succeeds + writes audit_log
    const confirmed = await updateAndConfirmCustomer(
      appPool,
      salesScope,
      customerId,
      {
        companyName: "Malabar Home Spices LLP",
        gstinText: GSTIN_STAFF_1.toLowerCase(),
        contactId,
        contactName: "Deepa Nair",
        phoneE164: "9847001122",
        confirm: true,
      },
    );

    expect(confirmed.status).toBe("confirmed");
    expect(confirmed.awaitingStaffReview).toBe(false);
    expect(confirmed.companyName).toBe("Malabar Home Spices LLP");
    expect(confirmed.gstinText).toBe(GSTIN_STAFF_1);

    const auditCheck = await migratorPool.query<{ action: string }>(
      `SELECT action FROM core.audit_logs
       WHERE lab_id = $1 AND entity_type = 'customer' AND entity_id = $2
       ORDER BY created_at DESC LIMIT 1`,
      [salesScope.labId, customerId],
    );
    expect(auditCheck.rows[0]?.action).toBe("crm.customer.confirmed");

    // 5. Next inbound message from this Contact immediately bypasses Onboarding Gate to Enquiry AI
    const nextTurn = await handleInboundEnquiry(
      appPool,
      salesScope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "email",
        body: "Are you NABL accredited?",
        email,
      },
      llm,
    );
    createdConversationIds.push(nextTurn.conversation.id);
    expect(nextTurn.action).toBe("faq_answer");
    expect(nextTurn.onboarding.verificationStatus).toBe("confirmed");
    expect(nextTurn.outboundMessage?.body).toContain("NABL");
  });
});
