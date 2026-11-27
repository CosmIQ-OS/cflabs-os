/**
 * CONTRACT: DatabaseClient & Lab RLS Transaction Boundary (see DESIGN.md §6, R5)
 *
 * GUARANTEES:
 *   - `withLabTransaction(pool, scope, fn)` opens a dedicated transaction, sets
 *     transaction-local `app.current_lab_id` to `scope.labId`, runs `fn(tx)`,
 *     and commits or rolls back atomically.
 *   - Because `SET LOCAL` is scoped to the transaction, pooled connections can
 *     never leak one Lab's RLS context to a subsequent request.
 *
 * EXPECTS:
 *   - Runtime `pool` connects as `cflabs_app_role` (NOSUPERUSER, NOBYPASSRLS,
 *     zero grants on `pricing` schema).
 *   - `scope.labId` is a valid UUID string.
 *
 * FAILURE BEHAVIOR:
 *   - Any thrown error rolls back the transaction and rethrows without leaking
 *     the pooled client.
 *
 * DOES NOT:
 *   - Enforce RBAC role checks (callers use `assertPermission` before/inside).
 */

import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
import type { LabScope } from "@/shared/scope";

export type AppDb = NodePgDatabase<typeof schema>;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createDbPool(connectionString: string): Pool {
  return new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 300_000,
    connectionTimeoutMillis: 15_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
  });
}

/**
 * Direct Drizzle handle on the pool for single read-only system queries
 * (e.g. session lookup, lab lookup) that do not require an explicit
 * BEGIN/COMMIT transaction or Lab RLS session variable.
 */
export function getSystemReadDb(pool: Pool): AppDb {
  return drizzle(pool, { schema });
}

export async function withLabTransaction<T>(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  fn: (tx: AppDb) => Promise<T>,
): Promise<T> {
  if (!UUID_REGEX.test(scope.labId)) {
    throw new Error(`Invalid labId for RLS transaction: ${scope.labId}`);
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.current_lab_id', $1, true)", [
      scope.labId,
    ]);
    const tx = drizzle(client, { schema });
    const result = await fn(tx);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function withSystemTransaction<T>(
  pool: Pool,
  fn: (tx: AppDb) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const tx = drizzle(client, { schema });
    const result = await fn(tx);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
