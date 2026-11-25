/**
 * Task 8 Verification Suite: Lab Analytics, Immutable Audit Log RBAC/RLS,
 * and CosmIQ Operator Lab Provisioning.
 */

import "dotenv/config";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDbPool } from "@/db/client";
import { provisionLab } from "@/modules/identity";
import { getLabAnalytics, listAuditLogs } from "@/modules/observability";
import { ForbiddenError } from "@/shared/errors";
import type { LabScope } from "@/shared/scope";

describe("Task 8: Observability (Analytics, Audit Log) & Operator Provisioning", () => {
  const migratorUrl = process.env.DATABASE_MIGRATOR_URL;
  const appUrl = process.env.DATABASE_URL;
  if (!migratorUrl || !appUrl) {
    throw new Error("DATABASE_MIGRATOR_URL and DATABASE_URL are required");
  }

  let migratorPool: Pool;
  let appPool: Pool;
  let operatorScope: LabScope;
  let adminScope: LabScope;
  let salesScope: LabScope;
  let provisionedLabId: string | null = null;

  beforeAll(async () => {
    migratorPool = new Pool({ connectionString: migratorUrl });
    appPool = createDbPool(appUrl);

    const labRes = await migratorPool.query<{ id: string }>(
      "SELECT id FROM core.labs WHERE slug = 'malabar-spice-labs' LIMIT 1",
    );
    const opRes = await migratorPool.query<{ id: string }>(
      "SELECT id FROM core.users WHERE email = 'operator@cosmiq.os' LIMIT 1",
    );
    const adminRes = await migratorPool.query<{ id: string }>(
      "SELECT id FROM core.users WHERE email = 'admin@malabarlabs.in' LIMIT 1",
    );
    const salesRes = await migratorPool.query<{ id: string }>(
      "SELECT id FROM core.users WHERE email = 'sales@malabarlabs.in' LIMIT 1",
    );

    const labId = labRes.rows[0]!.id;
    operatorScope = { labId, actorId: opRes.rows[0]!.id, role: "cosmiq_operator" };
    adminScope = { labId, actorId: adminRes.rows[0]!.id, role: "lab_admin" };
    salesScope = { labId, actorId: salesRes.rows[0]!.id, role: "sales" };
  });

  afterAll(async () => {
    if (provisionedLabId) {
      await migratorPool.query("DELETE FROM core.labs WHERE id = $1", [
        provisionedLabId,
      ]);
    }
    await appPool.end();
    await migratorPool.end();
  });

  it("computes Lab-scoped Analytics and enforces Audit Log RBAC", async () => {
    const analytics = await getLabAnalytics(appPool, adminScope);
    expect(analytics.monthlyUsage.monthLabel).toMatch(/^\d{4}-\d{2}$/);
    expect(analytics.conversations.aiHandledRatePct).toBeGreaterThanOrEqual(0);
    expect(analytics.conversations.aiHandledRatePct).toBeLessThanOrEqual(100);

    // Lab Admin can read audit logs
    const logs = await listAuditLogs(appPool, adminScope, 20);
    expect(Array.isArray(logs)).toBe(true);

    // Sales role cannot read audit logs
    await expect(listAuditLogs(appPool, salesScope)).rejects.toThrow(
      ForbiddenError,
    );
  });

  it("allows CosmIQ Operator to provision a new Lab and blocks Lab Admin", async () => {
    await expect(
      provisionLab(appPool, adminScope, {
        name: "Unauthorized Lab",
        slug: `unauth-lab-${Date.now()}`,
      }),
    ).rejects.toThrow(ForbiddenError);

    const created = await provisionLab(appPool, operatorScope, {
      name: "Calicut Spice Quality Lab",
      slug: `calicut-lab-${Date.now()}`,
      timezone: "Asia/Kolkata",
    });
    provisionedLabId = created.id;
    expect(created.name).toBe("Calicut Spice Quality Lab");

    // Newly provisioned Lab has its own isolated audit entry
    const newLabLogs = await listAuditLogs(
      appPool,
      { ...operatorScope, labId: created.id },
      10,
    );
    expect(newLabLogs.some((l) => l.action === "lab.provisioned")).toBe(true);
  });
});
