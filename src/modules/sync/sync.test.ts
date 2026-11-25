/**
 * Task 7 Verification Suite: CSV/Excel Data Sync, Partial-Success Reconciliation,
 * source_id Updates, Row-Level Error Reports & Opted-Out Consent Preservation.
 */

import "dotenv/config";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDbPool } from "@/db/client";
import { recordChannelOptOut } from "@/modules/crm";
import { runDataSync } from "@/modules/sync";
import {
  parseCsvText,
  reconcileCustomerRows,
} from "@/modules/sync/domain";
import { createCsvDataSourceReader } from "@/modules/sync/readers";
import type { LabScope } from "@/shared/scope";

describe("Task 7: Sync Pure CSV Parser & Reconciler", () => {
  it("parses quoted CSV fields and partitions valid vs row-level error diagnostics", () => {
    const csv = [
      "source_id,company_name,contact_name,phone,email,tags,marketing_consent",
      's1,"Kochi Spices, Pvt Ltd",Arun,+919847111111,arun@kochi.in,"spice;eu",yes',
      "s2,,Missing Company,+919847222222,bad@kochi.in,,yes",
      "s3,Bad Email Co,Ravi,,not-an-email,,yes",
    ].join("\n");

    const parsed = parseCsvText(csv);
    expect(parsed).toHaveLength(3);

    const { valid, errors } = reconcileCustomerRows(parsed);
    expect(valid).toHaveLength(1);
    expect(valid[0]?.companyName).toBe("Kochi Spices, Pvt Ltd");
    expect(valid[0]?.tags).toEqual(["spice", "eu"]);
    expect(errors).toHaveLength(2);
    expect(errors[0]?.rowNumber).toBe(3);
    expect(errors[1]?.rowNumber).toBe(4);
  });
});

describe("Task 7: Data Sync Integration (Real Neon Postgres)", () => {
  const migratorUrl = process.env.DATABASE_MIGRATOR_URL;
  const appUrl = process.env.DATABASE_URL;
  if (!migratorUrl || !appUrl) {
    throw new Error("DATABASE_MIGRATOR_URL and DATABASE_URL are required");
  }

  let migratorPool: Pool;
  let appPool: Pool;
  let adminScope: LabScope;
  const srcPrefix = `sync-test-${Date.now()}`;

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
    await migratorPool.query(
      "DELETE FROM core.customers WHERE source_id LIKE $1",
      [`${srcPrefix}%`],
    );
    await migratorPool.query(
      "DELETE FROM core.sync_runs WHERE lab_id = $1 AND started_at > NOW() - INTERVAL '10 minutes'",
      [adminScope.labId],
    );
    await appPool.end();
    await migratorPool.end();
  });

  it("commits valid rows on partial-success CSV, reconciles by source_id, and preserves opted_out consent", async () => {
    const csv1 = [
      "source_id,company_name,contact_name,phone,email,marketing_consent",
      `${srcPrefix}-1,Thrissur Agro Foods,Kiran,+919847700001,kiran@${srcPrefix}.in,yes`,
      `${srcPrefix}-bad,,No Name,+919847700002,bad@${srcPrefix}.in,yes`,
    ].join("\n");

    const run1 = await runDataSync(appPool, adminScope, {
      sourceKind: "csv",
      targetEntity: "customers",
      reader: createCsvDataSourceReader(csv1),
    });

    expect(run1.status).toBe("completed_with_errors");
    expect(run1.importedCount).toBe(1);
    expect(run1.failedCount).toBe(1);
    expect(run1.rowErrors[0]?.rowNumber).toBe(3);

    // Contact opts out of WhatsApp
    const contactRes = await migratorPool.query<{ id: string }>(
      "SELECT id FROM core.contacts WHERE source_id = $1 LIMIT 1",
      [`${srcPrefix}-1-primary`],
    );
    const contactId = contactRes.rows[0]!.id;
    await recordChannelOptOut(appPool, adminScope, contactId, "whatsapp");

    // Re-sync the same source_id with marketing_consent=yes -> must update name but preserve opted_out!
    const csv2 = [
      "source_id,company_name,contact_name,phone,email,marketing_consent",
      `${srcPrefix}-1,Thrissur Agro Foods Updated,Kiran V,+919847700001,kiran@${srcPrefix}.in,yes`,
    ].join("\n");

    const run2 = await runDataSync(appPool, adminScope, {
      sourceKind: "csv",
      targetEntity: "customers",
      reader: createCsvDataSourceReader(csv2),
    });
    expect(run2.status).toBe("completed");
    expect(run2.updatedCount).toBe(1);

    const consentCheck = await migratorPool.query<{
      whatsapp_consent: string;
      name: string;
    }>("SELECT whatsapp_consent, name FROM core.contacts WHERE id = $1", [
      contactId,
    ]);
    expect(consentCheck.rows[0]?.name).toBe("Kiran V");
    expect(consentCheck.rows[0]?.whatsapp_consent).toBe("opted_out");
  });
});
