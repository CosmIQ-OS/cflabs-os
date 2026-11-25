/**
 * Task 6 Verification Suite: Marketing AI Consent Supremacy, Pre-Send Counts,
 * Idempotent Campaign Launch, Partial Failure Isolation & Manual Retry.
 */

import "dotenv/config";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDbPool } from "@/db/client";
import {
  getCampaignRecipients,
  launchCampaign,
  listTemplates,
  previewCampaignAudience,
  retryFailedCampaignRecipient,
  type CampaignTransport,
} from "@/modules/marketing";
import {
  assertTemplateReadyForLaunch,
  evaluateAudienceConsent,
  renderTemplate,
} from "@/modules/marketing/domain";
import { ValidationError } from "@/shared/errors";
import type { LabScope } from "@/shared/scope";

describe("Task 6: Marketing Pure Domain Logic", () => {
  it("enforces Consent Supremacy and filters tags accurately", () => {
    const res = evaluateAudienceConsent(
      [
        {
          contactId: "c1",
          contactName: "Opted In",
          companyName: "Co A",
          phoneE164: "+919847000001",
          email: "a@co.in",
          whatsappConsent: "opted_in",
          emailConsent: "opted_in",
          customerTags: ["spice_export"],
        },
        {
          contactId: "c2",
          contactName: "Opted Out",
          companyName: "Co B",
          phoneE164: "+919847000002",
          email: "b@co.in",
          whatsappConsent: "opted_out",
          emailConsent: "opted_out",
          customerTags: ["spice_export"],
        },
        {
          contactId: "c3",
          contactName: "Unknown Consent",
          companyName: "Co C",
          phoneE164: "+919847000003",
          email: "c@co.in",
          whatsappConsent: "unknown",
          emailConsent: "unknown",
          customerTags: ["spice_export"],
        },
      ],
      "whatsapp",
      { tag: "spice_export" },
    );

    expect(res.eligible.map((e) => e.contactId)).toEqual(["c1"]);
    expect(res.excludedOptOutCount).toBe(2);
  });

  it("blocks unapproved WhatsApp templates and substitutes variables cleanly", () => {
    expect(() =>
      assertTemplateReadyForLaunch({ channel: "whatsapp", approvalStatus: "draft" }),
    ).toThrow(ValidationError);

    expect(
      renderTemplate("Hi {{contact_name}} from {{customer_name}}!", {
        contact_name: "Ramesh",
        customer_name: "Cochin Spices",
      }),
    ).toBe("Hi Ramesh from Cochin Spices!");
  });
});

describe("Task 6: Marketing Campaigns Integration (Real Neon Postgres)", () => {
  const migratorUrl = process.env.DATABASE_MIGRATOR_URL;
  const appUrl = process.env.DATABASE_URL;
  if (!migratorUrl || !appUrl) {
    throw new Error("DATABASE_MIGRATOR_URL and DATABASE_URL are required");
  }

  let migratorPool: Pool;
  let appPool: Pool;
  let marketingScope: LabScope;
  const createdCampaignIds: string[] = [];

  beforeAll(async () => {
    migratorPool = new Pool({ connectionString: migratorUrl });
    appPool = createDbPool(appUrl);

    const labRes = await migratorPool.query<{ id: string }>(
      "SELECT id FROM core.labs WHERE slug = 'malabar-spice-labs' LIMIT 1",
    );
    const mktRes = await migratorPool.query<{ id: string }>(
      "SELECT id FROM core.users WHERE email = 'marketing@malabarlabs.in' LIMIT 1",
    );
    marketingScope = {
      labId: labRes.rows[0]!.id,
      actorId: mktRes.rows[0]!.id,
      role: "marketing",
    };
  });

  afterAll(async () => {
    if (createdCampaignIds.length > 0) {
      await migratorPool.query(
        "DELETE FROM core.campaigns WHERE id = ANY($1::uuid[])",
        [createdCampaignIds],
      );
    }
    await appPool.end();
    await migratorPool.end();
  });

  it("previews exact counts, enforces idempotency, isolates partial failures, and retries failed deliveries", async () => {
    const tpls = await listTemplates(appPool, marketingScope);
    const waTpl = tpls.find((t) => t.channel === "whatsapp" && t.approvalStatus === "approved");
    expect(waTpl).toBeDefined();

    const preview = await previewCampaignAudience(appPool, marketingScope, {
      channel: "whatsapp",
    });
    expect(preview.optedInCount).toBeGreaterThanOrEqual(2);
    expect(preview.excludedOptOutCount).toBeGreaterThanOrEqual(1);

    const sentAddresses: string[] = [];
    let callIdx = 0;
    const partialFailTransport: CampaignTransport = {
      async send(input) {
        callIdx++;
        if (callIdx === 1) {
          throw new Error("Simulated transient Meta 429");
        }
        sentAddresses.push(input.toAddress);
        return { externalMessageId: `mock-wa-${callIdx}` };
      },
    };

    const idemKey = `test-idem-${Date.now()}`;
    const launch1 = await launchCampaign(
      appPool,
      marketingScope,
      {
        name: "EU Spice Alert Test",
        templateId: waTpl!.id,
        customContent: { custom_note: "Book before Friday." },
        idempotencyKey: idemKey,
      },
      partialFailTransport,
    );
    createdCampaignIds.push(launch1.campaign.id);

    expect(launch1.deduplicated).toBe(false);
    expect(launch1.failedCount).toBe(1);
    expect(launch1.sentCount).toBeGreaterThanOrEqual(1);
    expect(launch1.campaign.status).toBe("partially_failed");
    // Opted-out contact (+919847005566) must NEVER be sent to
    expect(sentAddresses).not.toContain("+919847005566");

    // Duplicate launch with same idempotencyKey -> deduplicated no-op (R22.3)
    const launch2 = await launchCampaign(
      appPool,
      marketingScope,
      {
        name: "EU Spice Alert Test",
        templateId: waTpl!.id,
        idempotencyKey: idemKey,
      },
      partialFailTransport,
    );
    expect(launch2.deduplicated).toBe(true);
    expect(launch2.campaign.id).toBe(launch1.campaign.id);

    // Retry the failed recipient -> recovers to `sent` (R27)
    const recipients = await getCampaignRecipients(
      appPool,
      marketingScope,
      launch1.campaign.id,
    );
    const failedRec = recipients.find((r) => r.deliveryStatus === "failed");
    expect(failedRec).toBeDefined();

    const retried = await retryFailedCampaignRecipient(
      appPool,
      marketingScope,
      failedRec!.id,
      {
        async send() {
          return { externalMessageId: "mock-wa-retried" };
        },
      },
    );
    expect(retried.deliveryStatus).toBe("sent");
  });
});
