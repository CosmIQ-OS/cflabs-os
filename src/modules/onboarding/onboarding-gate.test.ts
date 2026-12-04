/**
 * Seam 2 Integration Suite: Legal AI Customer Onboarding Gate via `handleInboundEnquiry`
 * Runs against real Neon Postgres (`cflabs_app_role` with RLS active).
 * Only `LlmClient` is substituted via `createDeterministicFallbackLlmClient()`.
 */

import "dotenv/config";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDbPool } from "@/db/client";
import { handleInboundEnquiry } from "@/modules/enquiry";
import { STANDARD_NO_PRICE_REPLY, STANDARD_OPT_OUT_REPLY } from "@/modules/enquiry/domain";
import { createDeterministicFallbackLlmClient } from "@/modules/enquiry/llm-client";

const GSTIN_VALID_1 = "32AAACF1234A1ZO";
const GSTIN_VALID_2 = "27AAPFU0939F1ZV";
const GSTIN_VALID_3 = "29AAACF1234A1ZB";

// Helper to verify our test GSTINs are distinct and valid; note we clean up created customers in afterAll.
describe("Seam 2: Legal AI Customer Onboarding Gate (Real Neon Postgres)", () => {
  const migratorUrl = process.env.DATABASE_MIGRATOR_URL;
  const appUrl = process.env.DATABASE_URL;
  if (!migratorUrl || !appUrl) {
    throw new Error("DATABASE_MIGRATOR_URL and DATABASE_URL are required");
  }

  let migratorPool: Pool;
  let appPool: Pool;
  let malabarLabId: string;
  const createdConversationIds: string[] = [];
  const createdCustomerIds: string[] = [];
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

    // Clean any leftover test GSTINs from interrupted prior runs
    await migratorPool.query(
      "DELETE FROM core.customers WHERE lab_id = $1 AND gstin_text = ANY($2::text[])",
      [malabarLabId, [GSTIN_VALID_1, GSTIN_VALID_2, GSTIN_VALID_3]],
    );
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
    if (createdCustomerIds.length > 0) {
      await migratorPool.query(
        "DELETE FROM core.customers WHERE id = ANY($1::uuid[])",
        [createdCustomerIds],
      );
    }
    await migratorPool.query(
      "DELETE FROM core.customers WHERE lab_id = $1 AND gstin_text = ANY($2::text[])",
      [malabarLabId, [GSTIN_VALID_1, GSTIN_VALID_2, GSTIN_VALID_3]],
    );
    await appPool.end();
    await migratorPool.end();
  });

  it("test_r2_1_guards_unconfirmedContact_triggersBeforeOnboardingGate", async () => {
    const scope = { labId: malabarLabId };
    const phone = `+919900${String(Date.now()).slice(-6)}`;

    // 1. Pricing Firewall fires before Onboarding Gate
    const priceTurn = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "whatsapp",
        body: "How much does spice testing cost?",
        phoneE164: phone,
      },
      llm,
    );
    createdConversationIds.push(priceTurn.conversation.id);
    createdContactIds.push(priceTurn.conversation.contactId);

    expect(priceTurn.action).toBe("price_firewall_refusal");
    expect(priceTurn.conversation.priceFlagged).toBe(true);
    expect(priceTurn.outboundMessage?.body).toBe(STANDARD_NO_PRICE_REPLY);

    // 2. Opt-out command fires before Onboarding Gate
    const optOutTurn = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "whatsapp",
        conversationId: priceTurn.conversation.id,
        body: "STOP",
        phoneE164: phone,
      },
      llm,
    );
    expect(optOutTurn.action).toBe("opt_out_recorded");
    expect(optOutTurn.outboundMessage?.body).toBe(STANDARD_OPT_OUT_REPLY);

    // 3. Explicit human handoff fires before Onboarding Gate
    const humanTurn = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "whatsapp",
        conversationId: priceTurn.conversation.id,
        body: "Please connect me to a human agent",
        phoneE164: phone,
      },
      llm,
    );
    expect(humanTurn.action).toBe("human_requested");
    expect(humanTurn.conversation.owner).toBe("escalated");
  });

  it("test_multiTurnOnboarding_newValidGstinWithOpeningEnquiry_confirmsAndResumesFaq", async () => {
    const scope = { labId: malabarLabId };
    const phone = `+919811${String(Date.now()).slice(-6)}`;

    // Turn 1: Opening enquiry from brand-new WhatsApp Contact -> held in gate, phone pre-filled
    const turn1 = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "whatsapp",
        body: "Are you NABL accredited and FSSAI recognized?",
        phoneE164: phone,
      },
      llm,
    );
    createdConversationIds.push(turn1.conversation.id);
    createdContactIds.push(turn1.conversation.contactId);

    expect(turn1.action).toBe("onboarding_prompt");
    expect(turn1.onboarding.verificationStatus).toBe("unconfirmed");
    expect(turn1.onboarding.state?.pendingOpeningEnquiry).toContain("NABL");
    expect(turn1.outboundMessage?.body).toContain("Company Name");
    expect(turn1.outboundMessage?.body).not.toContain("Phone Number");

    // Turn 2: Partial reply (Company Name + Email) -> persisted, asks only for GSTIN + Contact Person
    const turn2 = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "whatsapp",
        conversationId: turn1.conversation.id,
        body: "Company: Wayanad Spice House, Email: anita@wayanadspice.in",
        phoneE164: phone,
      },
      llm,
    );
    expect(turn2.action).toBe("onboarding_prompt");
    expect(turn2.onboarding.captured.companyName).toBe("Wayanad Spice House");
    expect(turn2.onboarding.captured.email).toBe("anita@wayanadspice.in");
    expect(turn2.outboundMessage?.body).toContain("GST");
    expect(turn2.outboundMessage?.body).toContain("Contact Person");
    expect(turn2.outboundMessage?.body).not.toContain("Company Name");
    expect(turn2.outboundMessage?.body).not.toContain("Email Address");

    // Turn 3: Final fields (Contact Person + valid GSTIN) -> instant confirmation + auto-answers opening FAQ
    const turn3 = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "whatsapp",
        conversationId: turn1.conversation.id,
        body: `Contact: Anita George, GSTIN: ${GSTIN_VALID_1}`,
        phoneE164: phone,
      },
      llm,
    );
    expect(turn3.action).toBe("faq_answer");
    expect(turn3.onboarding.verificationStatus).toBe("confirmed");
    expect(turn3.conversation.customerStatus).toBe("confirmed");
    expect(turn3.conversation.onboardingState).toBeNull();
    expect(turn3.outboundMessage?.body).toContain("NABL");
  });

  it("test_existingConfirmedGstin_newContactSubmitsMatchingGstin_linksContactDeletesPlaceholderAndProceeds", async () => {
    const scope = { labId: malabarLabId };
    // Seed an existing confirmed Customer with GSTIN_VALID_2
    const custRes = await migratorPool.query<{ id: string }>(
      `INSERT INTO core.customers (lab_id, company_name, gstin_text, status)
       VALUES ($1, $2, $3, 'confirmed')
       RETURNING id`,
      [malabarLabId, "Existing Confirmed Spice Corp", GSTIN_VALID_2],
    );
    const existingCustomerId = custRes.rows[0]!.id;
    createdCustomerIds.push(existingCustomerId);

    const newEmail = `new-buyer-${Date.now()}@existingspice.in`;
    const turn1 = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "email",
        body: "Are you NABL accredited?",
        email: newEmail,
      },
      llm,
    );
    createdConversationIds.push(turn1.conversation.id);
    createdContactIds.push(turn1.conversation.contactId);
    const placeholderCustomerId = turn1.conversation.customerId;
    expect(placeholderCustomerId).not.toBe(existingCustomerId);
    expect(turn1.action).toBe("onboarding_prompt");

    // Turn 2: Submit the existing confirmed Customer's GSTIN -> links immediately & answers opening FAQ
    const turn2 = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "email",
        conversationId: turn1.conversation.id,
        body: `Our GSTIN is ${GSTIN_VALID_2}`,
        email: newEmail,
      },
      llm,
    );
    expect(turn2.action).toBe("faq_answer");
    expect(turn2.conversation.customerId).toBe(existingCustomerId);
    expect(turn2.onboarding.verificationStatus).toBe("confirmed");
    expect(turn2.outboundMessage?.body).toContain("NABL");

    // Verify orphaned placeholder Customer was deleted
    const placeholderCheck = await migratorPool.query(
      "SELECT id FROM core.customers WHERE id = $1",
      [placeholderCustomerId],
    );
    expect(placeholderCheck.rows).toHaveLength(0);
  });

  it("test_existingUnconfirmedGstin_enrichesExistingCustomerAndPromotesOnCompletion", async () => {
    const scope = { labId: malabarLabId };
    const custRes = await migratorPool.query<{ id: string }>(
      `INSERT INTO core.customers (lab_id, company_name, gstin_text, status)
       VALUES ($1, $2, $3, 'unconfirmed')
       RETURNING id`,
      [malabarLabId, "Kodagu Coffee Roasters", GSTIN_VALID_3],
    );
    const unconfirmedCustId = custRes.rows[0]!.id;
    createdCustomerIds.push(unconfirmedCustId);

    const email = `kodagu-${Date.now()}@kodagucoffee.in`;
    const turn1 = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "web_simulator",
        body: `Hello, our GSTIN is ${GSTIN_VALID_3}`,
        email,
      },
      llm,
    );
    createdConversationIds.push(turn1.conversation.id);
    createdContactIds.push(turn1.conversation.contactId);

    // Linked to existing unconfirmed Customer and pre-filled Company Name + Email
    expect(turn1.action).toBe("onboarding_prompt");
    expect(turn1.conversation.customerId).toBe(unconfirmedCustId);
    expect(turn1.onboarding.captured.companyName).toBe("Kodagu Coffee Roasters");
    expect(turn1.outboundMessage?.body).not.toContain("Company Name");
    expect(turn1.outboundMessage?.body).toContain("Contact Person");
    expect(turn1.outboundMessage?.body).toContain("Phone Number");

    // Provide remaining Contact Person + Phone -> promotes Customer to confirmed
    const turn2 = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "web_simulator",
        conversationId: turn1.conversation.id,
        body: "Contact: Vikram Shetty, Phone: 9845012345",
        email,
      },
      llm,
    );
    expect(turn2.conversation.customerId).toBe(unconfirmedCustId);
    expect(turn2.onboarding.verificationStatus).toBe("confirmed");
    expect(turn2.conversation.customerStatus).toBe("confirmed");
  });

  it("test_invalidGstinThenNoGstinFallback_savesUnconfirmedAwaitingReviewAndEscalates", async () => {
    const scope = { labId: malabarLabId };
    const phone = `+919722${String(Date.now()).slice(-6)}`;

    // Turn 1: Opening greeting -> asks for 5 fields
    const turn1 = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "whatsapp",
        body: "Hi there",
        phoneE164: phone,
      },
      llm,
    );
    createdConversationIds.push(turn1.conversation.id);
    createdContactIds.push(turn1.conversation.contactId);
    expect(turn1.action).toBe("onboarding_prompt");

    // Turn 2: Invalid GSTIN checksum -> clear guidance inviting correction or no-GSTIN declaration
    const turn2 = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "whatsapp",
        conversationId: turn1.conversation.id,
        body: "GSTIN: 32AAACF1234A1ZP",
        phoneE164: phone,
      },
      llm,
    );
    expect(turn2.action).toBe("onboarding_prompt");
    expect(turn2.outboundMessage?.body).toMatch(/checksum|valid 15-character/i);
    expect(turn2.outboundMessage?.body).toMatch(/unregistered|do not have a GSTIN/i);

    // Turn 3: Declares no GSTIN and supplies remaining 3 fields (phone already known) -> saves unconfirmed + awaitingStaffReview + escalates
    const turn3 = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "whatsapp",
        conversationId: turn1.conversation.id,
        body: "We are unregistered and don't have a GSTIN. Company: Malabar Home Spices, Contact: Deepa Nair, Email: deepa@malabarhome.in",
        phoneE164: phone,
      },
      llm,
    );
    expect(turn3.action).toBe("onboarding_unregistered_escalated");
    expect(turn3.conversation.owner).toBe("escalated");
    expect(turn3.conversation.customerStatus).toBe("unconfirmed");
    expect(turn3.conversation.awaitingStaffReview).toBe(true);
    expect(turn3.onboarding.awaitingStaffReview).toBe(true);

    // Next message while escalated -> AI remains silent
    const turn4 = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "whatsapp",
        conversationId: turn1.conversation.id,
        body: "Any update?",
        phoneE164: phone,
      },
      llm,
    );
    expect(turn4.action).toBe("silenced_by_owner");
    expect(turn4.aiReplied).toBe(false);
  });

  it("test_maxRetryGuardrail_threeIncompleteAttempts_escalatesWithPartialDetails", async () => {
    const scope = { labId: malabarLabId };
    const email = `retry-test-${Date.now()}@example.com`;

    // Turn 1: Opening message (attempts = 0)
    const turn1 = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "web_simulator",
        body: "I want to test honey samples",
        email,
      },
      llm,
    );
    createdConversationIds.push(turn1.conversation.id);
    createdContactIds.push(turn1.conversation.contactId);
    expect(turn1.action).toBe("onboarding_prompt");
    expect(turn1.onboarding.state?.attempts).toBe(0);

    // Attempt 1 (partial: Company Name only)
    const attempt1 = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "web_simulator",
        conversationId: turn1.conversation.id,
        body: "Company: Nilgiri Honey Co",
        email,
      },
      llm,
    );
    expect(attempt1.action).toBe("onboarding_prompt");
    expect(attempt1.onboarding.state?.attempts).toBe(1);

    // Attempt 2 (still incomplete)
    const attempt2 = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "web_simulator",
        conversationId: turn1.conversation.id,
        body: "Not sure right now",
        email,
      },
      llm,
    );
    expect(attempt2.action).toBe("onboarding_prompt");
    expect(attempt2.onboarding.state?.attempts).toBe(2);

    // Attempt 3 -> escalates with partial details attached
    const attempt3 = await handleInboundEnquiry(
      appPool,
      scope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "web_simulator",
        conversationId: turn1.conversation.id,
        body: "Still checking with accounts",
        email,
      },
      llm,
    );
    expect(attempt3.action).toBe("onboarding_max_retries_escalated");
    expect(attempt3.conversation.owner).toBe("escalated");
    expect(attempt3.conversation.escalationReason).toContain("Nilgiri Honey Co");
    expect(attempt3.conversation.escalationReason).toContain(email);
  });
});
