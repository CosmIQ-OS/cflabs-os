/**
 * Task 5 Verification Suite: Meta WhatsApp & Brevo Email Adapters,
 * HMAC Signature Check, Encrypted BYO Credentials, Deduplication & STOP Opt-Out.
 */

import "dotenv/config";
import crypto from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDbPool } from "@/db/client";
import { handleInboundEnquiry } from "@/modules/enquiry";
import { STANDARD_OPT_OUT_REPLY } from "@/modules/enquiry/domain";
import { createDeterministicFallbackLlmClient } from "@/modules/enquiry/llm-client";
import {
  getDecryptedLabCredentials,
  getMaskedCredentialStatus,
  saveLabCredentials,
} from "@/modules/identity/credentials";
import {
  parseBrevoInboundWebhook,
  verifyBrevoWebhookSecret,
} from "@/modules/inbox/adapters/brevo-email";
import {
  parseMetaWhatsAppStatuses,
  parseMetaWhatsAppWebhook,
  verifyMetaWebhookSignature,
} from "@/modules/inbox/adapters/whatsapp-meta";
import { DuplicateEventError } from "@/shared/errors";
import type { LabScope } from "@/shared/scope";

describe("Task 5: Channel Adapter Pure Parsing & Signature Verification", () => {
  it("verifies Meta HMAC-SHA256 webhook signatures and rejects tampered bodies", () => {
    const secret = "meta-test-secret-123";
    const body = JSON.stringify({ object: "whatsapp_business_account" });
    const sig =
      "sha256=" +
      crypto.createHmac("sha256", secret).update(body, "utf8").digest("hex");

    expect(verifyMetaWebhookSignature(body, sig, secret)).toBe(true);
    expect(verifyMetaWebhookSignature(body + " ", sig, secret)).toBe(false);
    expect(verifyMetaWebhookSignature(body, null, secret)).toBe(false);
  });

  it("parses Meta WhatsApp Cloud API and Brevo Inbound Parse payloads cleanly", () => {
    const waPayload = {
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: "1234567890" },
                contacts: [{ wa_id: "919876543210", profile: { name: "Ravi Kumar" } }],
                messages: [
                  {
                    id: "wamid.HBgM919876",
                    from: "919876543210",
                    text: { body: "Need spice testing" },
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    const waParsed = parseMetaWhatsAppWebhook(waPayload);
    expect(waParsed).toHaveLength(1);
    expect(waParsed[0]).toMatchObject({
      externalMessageId: "wamid.HBgM919876",
      fromPhoneE164: "+919876543210",
      contactName: "Ravi Kumar",
      body: "Need spice testing",
    });

    const brevoPayload = {
      items: [
        {
          MessageId: "<msg-001@exporter.in>",
          From: { Address: "Export@Spices.IN", Name: "Lakshmi Exports" },
          Subject: "EU Aflatoxin Testing",
          RawTextBody: "Please share sample submission guidelines.",
        },
      ],
    };
    const brevoParsed = parseBrevoInboundWebhook(brevoPayload);
    expect(brevoParsed).toHaveLength(1);
    expect(brevoParsed[0]).toMatchObject({
      externalMessageId: "<msg-001@exporter.in>",
      fromEmail: "export@spices.in",
      fromName: "Lakshmi Exports",
    });

    expect(verifyBrevoWebhookSecret("my-secret", "my-secret")).toBe(true);
    expect(verifyBrevoWebhookSecret("wrong", "my-secret")).toBe(false);
  });

  it("parses Meta WhatsApp delivery status webhooks (sent, delivered, read, failed with errors)", () => {
    const statusPayload = {
      entry: [
        {
          changes: [
            {
              value: {
                statuses: [
                  { id: "wamid.status.1", status: "delivered" },
                  { id: "wamid.status.2", status: "read" },
                  {
                    id: "wamid.status.3",
                    status: "failed",
                    errors: [
                      {
                        code: 131047,
                        title: "Re-engagement message",
                        error_data: {
                          details: "More than 24 hours have passed",
                        },
                      },
                    ],
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    const statuses = parseMetaWhatsAppStatuses(statusPayload);
    expect(statuses).toHaveLength(3);
    expect(statuses[0]).toEqual({
      externalMessageId: "wamid.status.1",
      status: "delivered",
      errorMessage: null,
    });
    expect(statuses[1]).toEqual({
      externalMessageId: "wamid.status.2",
      status: "read",
      errorMessage: null,
    });
    expect(statuses[2]).toMatchObject({
      externalMessageId: "wamid.status.3",
      status: "failed",
    });
    expect(statuses[2]?.errorMessage).toContain("131047");
    expect(statuses[2]?.errorMessage).toContain("More than 24 hours");
  });
});

describe("Task 5: Encrypted BYO Credentials, Deduplication & STOP Opt-Out (Neon Postgres)", () => {
  const migratorUrl = process.env.DATABASE_MIGRATOR_URL;
  const appUrl = process.env.DATABASE_URL;
  if (!migratorUrl || !appUrl) {
    throw new Error("DATABASE_MIGRATOR_URL and DATABASE_URL are required");
  }

  let migratorPool: Pool;
  let appPool: Pool;
  let adminScope: LabScope;
  const createdConvIds: string[] = [];
  const createdContactIds: string[] = [];
  const llm = createDeterministicFallbackLlmClient();

  beforeAll(async () => {
    migratorPool = new Pool({ connectionString: migratorUrl });
    appPool = createDbPool(appUrl);

    const labRes = await migratorPool.query<{ id: string }>(
      "SELECT id FROM core.labs WHERE slug = 'malabar-spice-labs' LIMIT 1",
    );
    const adminRes = await migratorPool.query<{ id: string }>(
      "SELECT id FROM core.users WHERE email = 'admin@malabarlabs.in' LIMIT 1",
    );
    adminScope = {
      labId: labRes.rows[0]!.id,
      actorId: adminRes.rows[0]!.id,
      role: "lab_admin",
    };
  });

  afterAll(async () => {
    if (createdConvIds.length > 0) {
      await migratorPool.query(
        "DELETE FROM core.conversations WHERE id = ANY($1::uuid[])",
        [createdConvIds],
      );
    }
    if (createdContactIds.length > 0) {
      await migratorPool.query(
        "DELETE FROM core.customers WHERE id IN (SELECT customer_id FROM core.contacts WHERE id = ANY($1::uuid[]))",
        [createdContactIds],
      );
    }
    if (adminScope) {
      await migratorPool.query(
        "DELETE FROM core.lab_credentials WHERE lab_id = $1",
        [adminScope.labId],
      );
    }
    await appPool.end();
    await migratorPool.end();
  });

  it("encrypts BYO Meta/Brevo credentials at rest and masks secrets in status", async () => {
    await saveLabCredentials(appPool, adminScope, "meta_whatsapp", {
      phoneNumberId: "1029384756",
      wabaId: "99887766",
      accessToken: "EAAG-super-secret-token-12345",
      appSecret: "meta-app-secret-xyz",
      verifyToken: "verify-1234",
    });

    const decrypted = await getDecryptedLabCredentials(
      appPool,
      adminScope,
      "meta_whatsapp",
    );
    expect(decrypted?.accessToken).toBe("EAAG-super-secret-token-12345");

    const masked = await getMaskedCredentialStatus(appPool, adminScope);
    expect(masked.metaWhatsapp.configured).toBe(true);
    expect(masked.metaWhatsapp.phoneNumberId).toBe("1029384756");
    expect(JSON.stringify(masked)).not.toContain("EAAG-super-secret-token");
  });

  it("deduplicates repeated WhatsApp webhooks and honors STOP opt-out immediately", async () => {
    const phone = `+9198${Date.now().toString().slice(-8)}`;
    const extId = `wamid.dedupe.${Date.now()}`;

    const turn1 = await handleInboundEnquiry(
      appPool,
      adminScope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "whatsapp",
        body: "Are you NABL accredited?",
        phoneE164: phone,
        externalMessageId: extId,
      },
      llm,
    );
    createdConvIds.push(turn1.conversation.id);
    createdContactIds.push(turn1.conversation.contactId);

    // Duplicate webhook with same externalMessageId -> DuplicateEventError
    await expect(
      handleInboundEnquiry(
        appPool,
        adminScope,
        {
          labName: "Malabar Spice Analytical Labs",
          channel: "whatsapp",
          conversationId: turn1.conversation.id,
          body: "Are you NABL accredited?",
          phoneE164: phone,
          externalMessageId: extId,
        },
        llm,
      ),
    ).rejects.toThrow(DuplicateEventError);

    // Sending STOP immediately updates whatsapp_consent = 'opted_out'
    const stopTurn = await handleInboundEnquiry(
      appPool,
      adminScope,
      {
        labName: "Malabar Spice Analytical Labs",
        channel: "whatsapp",
        conversationId: turn1.conversation.id,
        body: "STOP",
        phoneE164: phone,
        externalMessageId: `wamid.stop.${Date.now()}`,
      },
      llm,
    );
    expect(stopTurn.action).toBe("opt_out_recorded");
    expect(stopTurn.outboundMessage?.body).toBe(STANDARD_OPT_OUT_REPLY);

    const consentCheck = await migratorPool.query<{ whatsapp_consent: string }>(
      "SELECT whatsapp_consent FROM core.contacts WHERE id = $1",
      [turn1.conversation.contactId],
    );
    expect(consentCheck.rows[0]?.whatsapp_consent).toBe("opted_out");
  });
});
