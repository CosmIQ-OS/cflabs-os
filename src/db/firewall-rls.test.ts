/**
 * Task 1 Feature & Security Verification Suite (Real Neon PostgreSQL)
 *
 * Verifies:
 *   1. Pricing Firewall (R2.1): `cflabs_app_role` receives PostgreSQL permission
 *      denied (42501) when attempting to read from `pricing.*`.
 *   2. Multi-Lab RLS Isolation (R5): `withLabTransaction` isolates Lab A rows
 *      from Lab B reads and blocks cross-Lab inserts at the database level.
 *   3. Identity Auth & RBAC (R6): login, session resolution, and role enforcement
 *      for `cosmiq_operator` vs `sales` / `marketing`.
 */

import "dotenv/config";
import { eq } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDbPool, withLabTransaction } from "@/db/client";
import { auditLogs } from "@/db/schema";
import {
  loginUser,
  logoutSession,
  resolveSession,
  switchActiveLab,
} from "@/modules/identity";
import { ForbiddenError } from "@/shared/errors";
import { assertPermission, hasPermission } from "@/shared/scope";

describe("Task 1: Pricing Firewall, Multi-Lab RLS & Identity RBAC", () => {
  const migratorUrl = process.env.DATABASE_MIGRATOR_URL;
  const appUrl = process.env.DATABASE_URL;

  if (!migratorUrl || !appUrl) {
    throw new Error(
      "DATABASE_MIGRATOR_URL and DATABASE_URL must be set to run Task 1 tests",
    );
  }

  let migratorPool: Pool;
  let appPool: Pool;
  let labAId: string;
  let labBId: string;

  beforeAll(async () => {
    migratorPool = new Pool({ connectionString: migratorUrl });
    appPool = createDbPool(appUrl);

    // Create a temporary probe table inside the isolated `pricing` schema
    await migratorPool.query(`
      CREATE TABLE IF NOT EXISTS pricing._firewall_probe (
        id SERIAL PRIMARY KEY,
        secret_margin_pct NUMERIC NOT NULL
      );
      DELETE FROM pricing._firewall_probe;
      INSERT INTO pricing._firewall_probe (secret_margin_pct) VALUES (42.5);
    `);

    const labsRes = await migratorPool.query<{ id: string; slug: string }>(
      "SELECT id, slug FROM core.labs WHERE slug IN ('malabar-spice-labs', 'kochi-marine-lab') ORDER BY slug ASC",
    );
    const kochi = labsRes.rows.find((r) => r.slug === "kochi-marine-lab");
    const malabar = labsRes.rows.find((r) => r.slug === "malabar-spice-labs");
    if (!malabar || !kochi) {
      throw new Error("Run `npm run db:migrate` and `npm run db:seed` first");
    }
    labAId = malabar.id;
    labBId = kochi.id;
  });

  afterAll(async () => {
    await migratorPool.query("DROP TABLE IF EXISTS pricing._firewall_probe");
    await migratorPool.query(
      "DELETE FROM core.audit_logs WHERE action LIKE 'test.rls.%'",
    );
    await appPool.end();
    await migratorPool.end();
  });

  it("blocks cflabs_app_role from reading the isolated pricing schema (Pricing Firewall R2.1)", async () => {
    await expect(
      appPool.query("SELECT * FROM pricing._firewall_probe"),
    ).rejects.toMatchObject({
      code: "42501", // PostgreSQL insufficient_privilege
    });
  });

  it("enforces strict cross-Lab RLS isolation on reads and writes (R5)", async () => {
    const markerId = `rls-check-${Date.now()}`;

    // Insert an audit row under Lab A's RLS transaction
    await withLabTransaction(appPool, { labId: labAId }, async (tx) => {
      await tx.insert(auditLogs).values({
        labId: labAId,
        actorRole: "lab_admin",
        action: "test.rls.write",
        entityType: "probe",
        entityId: markerId,
        metadata: { secret: "lab-a-only" },
      });
    });

    // Lab A sees its own row
    const labARows = await withLabTransaction(
      appPool,
      { labId: labAId },
      async (tx) =>
        tx
          .select()
          .from(auditLogs)
          .where(eq(auditLogs.entityId, markerId)),
    );
    expect(labARows).toHaveLength(1);
    expect(labARows[0]?.labId).toBe(labAId);

    // Lab B sees ZERO rows from Lab A even when querying by exact entityId
    const labBRows = await withLabTransaction(
      appPool,
      { labId: labBId },
      async (tx) =>
        tx
          .select()
          .from(auditLogs)
          .where(eq(auditLogs.entityId, markerId)),
    );
    expect(labBRows).toHaveLength(0);

    // Attempting to write a Lab A row inside Lab B's RLS transaction is rejected by PostgreSQL
    await expect(
      withLabTransaction(appPool, { labId: labBId }, async (tx) => {
        await tx.insert(auditLogs).values({
          labId: labAId,
          actorRole: "lab_admin",
          action: "test.rls.spoof",
          entityType: "probe",
          entityId: markerId,
          metadata: {},
        });
      }),
    ).rejects.toMatchObject({
      code: "42501", // RLS WITH CHECK violation
    });
  });

  it("authenticates users, resolves LabScope, and enforces RBAC permissions (R6)", async () => {
    // Pure RBAC matrix checks
    expect(hasPermission("cosmiq_operator", "labs:switch")).toBe(true);
    expect(hasPermission("lab_admin", "settings:manage")).toBe(true);
    expect(hasPermission("sales", "inbox:act")).toBe(true);
    expect(hasPermission("sales", "marketing:write")).toBe(false);
    expect(hasPermission("marketing", "marketing:write")).toBe(true);
    expect(hasPermission("marketing", "inbox:act")).toBe(false);

    expect(() =>
      assertPermission(
        { labId: labAId, actorId: "u1", role: "marketing" },
        "inbox:act",
      ),
    ).toThrow(ForbiddenError);

    // Real DB login + session resolution + operator Lab switching
    const opLogin = await loginUser(appPool, {
      email: "operator@cosmiq.os",
      password: "demo12345",
    });
    expect(opLogin.context.user.role).toBe("cosmiq_operator");

    const resolved = await resolveSession(appPool, opLogin.rawToken);
    expect(resolved.user.email).toBe("operator@cosmiq.os");

    const switched = await switchActiveLab(
      appPool,
      resolved.scope,
      opLogin.rawToken,
      labBId,
    );
    expect(switched.id).toBe(labBId);

    const afterSwitch = await resolveSession(appPool, opLogin.rawToken);
    expect(afterSwitch.scope.labId).toBe(labBId);

    // Sales user cannot switch Labs
    const salesLogin = await loginUser(appPool, {
      email: "sales@malabarlabs.in",
      password: "demo12345",
    });
    await expect(
      switchActiveLab(
        appPool,
        salesLogin.context.scope,
        salesLogin.rawToken,
        labBId,
      ),
    ).rejects.toThrow(ForbiddenError);

    await logoutSession(appPool, opLogin.rawToken);
    await logoutSession(appPool, salesLogin.rawToken);
  });
});
