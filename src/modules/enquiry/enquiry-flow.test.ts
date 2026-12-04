/**
 * Task 3 Feature & Domain Verification Suite (`enquiry` -> `crm` -> `inbox` -> `leads`)
 *
 * Verifies:
 *   1. Pure domain policies (zero mocks): PriceIntentGuard, outbound leak filter,
 *      human-request detection, and IntakeEvaluator (`Partial` -> `New`).
 *   2. End-to-end Neon Postgres Enquiry flow:
 *      - Grounded FAQ reply cites Lab KB without creating a Lead.
 *      - Price question triggers deterministic Pricing Firewall + flags Conversation.
 *      - Ungrounded question auto-escalates and silences subsequent AI replies.
 *      - Multi-turn Spice Testing intake progressively saves `Partial` -> `New` Lead.
 *      - Unsupported testing service saves an `Unsupported` Lead.
 */

import "dotenv/config";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDbPool } from "@/db/client";
import { handleInboundEnquiry } from "@/modules/enquiry";
import {
  containsPricingLeak,
  detectHumanRequest,
  detectPriceIntent,
  evaluateIntakeProgress,
  STANDARD_ESCALATION_REPLY,
  STANDARD_NO_PRICE_REPLY,
} from "@/modules/enquiry/domain";
import { createDeterministicFallbackLlmClient } from "@/modules/enquiry/llm-client";

describe("Task 3: Enquiry Pure Domain Policies", () => {
  it("detects pricing intent and outbound pricing leaks deterministically", () => {
    expect(detectPriceIntent("What is the cost for spice testing?")).toBe(true);
    expect(detectPriceIntent("Can you give a 10% discount on 5 samples?")).toBe(true);
    expect(detectPriceIntent("How much for aflatoxin?")).toBe(true);
    expect(detectPriceIntent("Are you NABL accredited?")).toBe(false);

    expect(containsPricingLeak("The fee is Rs. 2500 per sample")).toBe(true);
    expect(containsPricingLeak("We can offer 15% discount")).toBe(true);
    expect(containsPricingLeak("Turnaround time is 3 to 5 working days")).toBe(false);
  });

  it("detects explicit human handoff requests", () => {
    expect(detectHumanRequest("Can I speak with a human agent?")).toBe(true);
    expect(detectHumanRequest("Please call me back")).toBe(true);
    expect(detectHumanRequest("What sample quantity do you need?")).toBe(false);
  });

  it("evaluates progressive intake completion cleanly", () => {
    const questions = [
      { key: "product_type", label: "Product", required: true, fieldType: "text" as const },
      { key: "sample_count", label: "Count", required: true, fieldType: "number" as const },
      { key: "urgency", label: "Urgency", required: false, fieldType: "text" as const },
    ];

    const step1 = evaluateIntakeProgress(questions, {}, { product_type: "Black Pepper" });
    expect(step1.isComplete).toBe(false);
    expect(step1.missingRequired.map((q) => q.key)).toEqual(["sample_count"]);

    const step2 = evaluateIntakeProgress(questions, step1.mergedAnswers, {
      sample_count: "5",
    });
    expect(step2.isComplete).toBe(true);
    expect(step2.missingRequired).toHaveLength(0);
  });
});

describe("Task 3: End-to-End Enquiry AI -> Progressive Lead (Real Neon Postgres)", () => {
  const migratorUrl = process.env.DATABASE_MIGRATOR_URL;
  const appUrl = process.env.DATABASE_URL;
  if (!migratorUrl || !appUrl) {
    throw new Error("DATABASE_MIGRATOR_URL and DATABASE_URL are required");
  }

  let migratorPool: Pool;
  let appPool: Pool;
  let malabarLabId: string;
  const createdConversationIds: string[] = [];
  const createdContactIds: string[] = [];
  const llm = createDeterministicFallbackLlmClient();

  beforeAll(async () => {
    migratorPool = new Pool({ connectionString: migratorUrl });
    appPool = createDbPool(appUrl);

    const res = await migratorPool.query<{ id: string }>(
      "SELECT id FROM core.labs WHERE slug = 'malabar-spice-labs' LIMIT 1",
    );
    if (!res.rows[0]) {
      throw new Error("Run `npm run db:migrate` and `npm run db:seed` first");
    }
    malabarLabId = res.rows[0].id;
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

  async function seedConfirmedContact(email: string): Promise<string> {
    const custRes = await migratorPool.query<{ id: string }>(
      `INSERT INTO core.customers (lab_id, company_name, status)
       VALUES ($1, $2, 'confirmed')
       RETURNING id`,
      [malabarLabId, "Confirmed Test Exports Pvt Ltd"],
    );
    const contactRes = await migratorPool.query<{ id: string }>(
      `INSERT INTO core.contacts (lab_id, customer_id, name, email)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [malabarLabId, custRes.rows[0]!.id, "Confirmed Test Buyer", email],
    );
    const contactId = contactRes.rows[0]!.id;
    createdContactIds.push(contactId);
    return contactId;
  }

  it("answers grounded FAQs from Lab KB and refuses pricing with staff flag", async () => {
    const scope = { labId: malabarLabId };
    const email = `faq-test-${Date.now()}@example.com`;
    await seedConfirmedContact(email);

    const faqTurn = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "web_simulator",
        body: "Are you NABL accredited and FSSAI recognized?",
        email,
      },
      llm,
    );
    createdConversationIds.push(faqTurn.conversation.id);

    expect(faqTurn.action).toBe("faq_answer");
    expect(faqTurn.outboundMessage?.body).toContain("NABL");
    expect(faqTurn.groundingTitles.length).toBeGreaterThan(0);
    expect(faqTurn.lead).toBeNull();

    // Now ask for pricing in the same conversation -> deterministic Pricing Firewall
    const priceTurn = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "web_simulator",
        conversationId: faqTurn.conversation.id,
        body: "What is the price per sample? Can I get a discount?",
        email,
      },
      llm,
    );

    expect(priceTurn.action).toBe("price_firewall_refusal");
    expect(priceTurn.conversation.priceFlagged).toBe(true);
    expect(priceTurn.outboundMessage?.body).toBe(STANDARD_NO_PRICE_REPLY);
  });

  it("auto-escalates ungrounded questions and silences AI on subsequent messages", async () => {
    const scope = { labId: malabarLabId };
    const email = `escalate-test-${Date.now()}@example.com`;
    await seedConfirmedContact(email);

    const turn1 = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "web_simulator",
        body: "Who won the 1998 FIFA World Cup?",
        email,
      },
      llm,
    );
    createdConversationIds.push(turn1.conversation.id);

    expect(turn1.action).toBe("escalate");
    expect(turn1.conversation.owner).toBe("escalated");
    expect(turn1.outboundMessage?.body).toBe(STANDARD_ESCALATION_REPLY);

    // Next customer message while escalated -> AI stays silent (R14)
    const turn2 = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "web_simulator",
        conversationId: turn1.conversation.id,
        body: "Hello? Anyone there?",
        email,
      },
      llm,
    );
    expect(turn2.aiReplied).toBe(false);
    expect(turn2.action).toBe("silenced_by_owner");
    expect(turn2.outboundMessage).toBeNull();
  });

  it("progressively captures Spice Testing Lead (Partial -> New) and logs Unsupported services", async () => {
    const scope = { labId: malabarLabId };
    const email = `spice-lead-${Date.now()}@example.com`;
    await seedConfirmedContact(email);

    // Turn 1: Partial details (product + count + tests) -> Partial Lead
    const turn1 = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "web_simulator",
        body: "I need spice testing for 5 samples of black pepper for pesticide residue and aflatoxin.",
        email,
      },
      llm,
    );
    createdConversationIds.push(turn1.conversation.id);

    expect(turn1.action).toBe("intake_progress");
    expect(turn1.lead?.status).toBe("Partial");
    expect(turn1.lead?.serviceName).toBe("Spice Testing");
    expect(turn1.lead?.intakeAnswers.sample_count).toBe("5");

    // Turn 2: Provide remaining required details (quantity + EU MRL standard) -> New Lead
    const turn2 = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "web_simulator",
        conversationId: turn1.conversation.id,
        body: "Each sample is 250g and needs EU MRL export compliance.",
        email,
      },
      llm,
    );

    expect(turn2.lead?.status).toBe("New");
    expect(turn2.lead?.intakeAnswers.sample_quantity).toBe("250g");
    expect(turn2.lead?.intakeAnswers.target_standard).toBe("EU MRL");

    // Separate conversation for Unsupported service
    const unsupportedEmail = `unsupported-${Date.now()}@example.com`;
    await seedConfirmedContact(unsupportedEmail);
    const unsupportedTurn = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "web_simulator",
        body: "Do you test aerospace titanium alloy metallurgy?",
        email: unsupportedEmail,
      },
      llm,
    );
    createdConversationIds.push(unsupportedTurn.conversation.id);

    expect(unsupportedTurn.action).toBe("unsupported_service");
    expect(unsupportedTurn.lead?.status).toBe("Unsupported");
  });
});
