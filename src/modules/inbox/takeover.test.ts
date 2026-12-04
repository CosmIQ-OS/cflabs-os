/**
 * Task 4 Verification Suite: Human Takeover, AI Silence, Idle Auto-Resume,
 * WhatsApp 24h Window Policy, Failed-Message Retry, and Lead Pipeline Updates.
 */

import "dotenv/config";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDbPool } from "@/db/client";
import { handleInboundEnquiry } from "@/modules/enquiry";
import { createDeterministicFallbackLlmClient } from "@/modules/enquiry/llm-client";
import {
  appendOutboundMessage,
  handBackToAi,
  retryFailedMessage,
  runIdleAutoResumeForLab,
  sendStaffReply,
  takeOverConversation,
} from "@/modules/inbox";
import {
  assertCanSendFreeformReply,
  isIdleHandbackDue,
  isWhatsappWindowOpen,
} from "@/modules/inbox/domain";
import { updateLead } from "@/modules/leads";
import { WindowExpiredError } from "@/shared/errors";
import type { LabScope } from "@/shared/scope";

describe("Task 4: Inbox Pure ConversationPolicy", () => {
  it("enforces WhatsApp 24-hour customer service window and allows templates when expired", () => {
    const now = new Date("2026-11-25T12:00:00Z");
    const recent = new Date("2026-11-25T06:00:00Z"); // 6h ago
    const expired = new Date("2026-11-24T10:00:00Z"); // 26h ago

    expect(isWhatsappWindowOpen(recent, now)).toBe(true);
    expect(isWhatsappWindowOpen(expired, now)).toBe(false);

    expect(() =>
      assertCanSendFreeformReply({
        channel: "whatsapp",
        lastCustomerMessageAt: recent,
        now,
      }),
    ).not.toThrow();

    expect(() =>
      assertCanSendFreeformReply({
        channel: "whatsapp",
        lastCustomerMessageAt: expired,
        now,
      }),
    ).toThrow(WindowExpiredError);

    // Approved template succeeds even when 24h window has expired
    expect(() =>
      assertCanSendFreeformReply({
        channel: "whatsapp",
        lastCustomerMessageAt: expired,
        templateName: "lab_followup_v1",
        now,
      }),
    ).not.toThrow();
  });

  it("determines idle hand-back eligibility accurately", () => {
    const now = new Date("2026-11-25T12:00:00Z");
    expect(
      isIdleHandbackDue({
        owner: "human",
        updatedAt: new Date("2026-11-24T10:00:00Z"),
        idleHandbackHours: 24,
        now,
      }),
    ).toBe(true);
    expect(
      isIdleHandbackDue({
        owner: "human",
        updatedAt: new Date("2026-11-25T08:00:00Z"),
        idleHandbackHours: 24,
        now,
      }),
    ).toBe(false);
    expect(
      isIdleHandbackDue({
        owner: "ai",
        updatedAt: new Date("2026-11-20T00:00:00Z"),
        idleHandbackHours: 24,
        now,
      }),
    ).toBe(false);
  });
});

describe("Task 4: Human Takeover, Auto-Resume, Retry & Leads Integration (Neon Postgres)", () => {
  const migratorUrl = process.env.DATABASE_MIGRATOR_URL;
  const appUrl = process.env.DATABASE_URL;
  if (!migratorUrl || !appUrl) {
    throw new Error("DATABASE_MIGRATOR_URL and DATABASE_URL are required");
  }

  let migratorPool: Pool;
  let appPool: Pool;
  let salesScope: LabScope;
  const createdConversationIds: string[] = [];
  const createdContactIds: string[] = [];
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
    salesScope = {
      labId: labRes.rows[0]!.id,
      actorId: salesRes.rows[0]!.id,
      role: "sales",
    };
  });

  afterAll(async () => {
    if (createdConversationIds.length > 0) {
      await migratorPool.query(
        "DELETE FROM core.conversations WHERE id = ANY($1::uuid[])",
        [createdConversationIds],
      );
    }
    if (createdContactIds.length > 0) {
      await migratorPool.query(
        "DELETE FROM core.customers WHERE id IN (SELECT customer_id FROM core.contacts WHERE id = ANY($1::uuid[]))",
        [createdContactIds],
      );
    }
    await appPool.end();
    await migratorPool.end();
  });

  it("pauses AI on Take Over, delivers staff reply, resumes on Hand Back & idle timeout, retries failed message, and updates Lead", async () => {
    const email = `takeover-test-${Date.now()}@example.com`;
    const custRes = await migratorPool.query<{ id: string }>(
      `INSERT INTO core.customers (lab_id, company_name, status)
       VALUES ($1, $2, 'confirmed')
       RETURNING id`,
      [salesScope.labId, "Confirmed Takeover Exports"],
    );
    const contactRes = await migratorPool.query<{ id: string }>(
      `INSERT INTO core.contacts (lab_id, customer_id, name, email)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [salesScope.labId, custRes.rows[0]!.id, "Takeover Contact", email],
    );
    createdContactIds.push(contactRes.rows[0]!.id);

    const turn1 = await handleInboundEnquiry(
      appPool,
      salesScope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "web_simulator",
        body: "I need spice testing for 3 samples of cardamom.",
        email,
      },
      llm,
    );
    const convId = turn1.conversation.id;
    createdConversationIds.push(convId);
    expect(turn1.lead?.status).toBe("Partial");

    // 1. Take Over -> AI must stay silent on next customer message
    const taken = await takeOverConversation(appPool, salesScope, convId);
    expect(taken.owner).toBe("human");

    const silenced = await handleInboundEnquiry(
      appPool,
      salesScope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "web_simulator",
        conversationId: convId,
        body: "Are you there?",
        email,
      },
      llm,
    );
    expect(silenced.aiReplied).toBe(false);
    expect(silenced.action).toBe("silenced_by_owner");

    // 2. Staff sends manual reply
    const staffRes = await sendStaffReply(appPool, salesScope, convId, {
      body: "Hi, Arjun here from Malabar Labs! I will review your cardamom samples shortly.",
    });
    expect(staffRes.message.authorType).toBe("staff");

    // 3. Simulate a failed outbound message -> manual Retry succeeds
    const failedMsg = await appendOutboundMessage(appPool, salesScope, {
      conversationId: convId,
      authorType: "staff",
      authorUserId: salesScope.actorId,
      body: "Follow-up message",
      deliveryStatus: "failed",
    });
    const retried = await retryFailedMessage(appPool, salesScope, failedMsg.id);
    expect(retried.deliveryStatus).toBe("delivered");

    // 4. Idle Auto-Resume hands conversation back to AI when future time > 24h
    const futureNow = new Date(Date.now() + 26 * 60 * 60 * 1000);
    const resumedCount = await runIdleAutoResumeForLab(
      appPool,
      salesScope,
      24,
      futureNow,
    );
    expect(resumedCount).toBeGreaterThanOrEqual(1);

    // 5. Hand back explicitly & verify AI replies again
    await takeOverConversation(appPool, salesScope, convId);
    const handedBack = await handBackToAi(appPool, salesScope, convId);
    expect(handedBack.owner).toBe("ai");

    // 6. Update Lead status & notes
    const updatedLead = await updateLead(appPool, salesScope, turn1.lead!.id, {
      status: "Follow-up",
      notes: "Waiting for sample courier tracking number",
    });
    expect(updatedLead.status).toBe("Follow-up");
    expect(updatedLead.notes).toContain("courier");
  });
});
