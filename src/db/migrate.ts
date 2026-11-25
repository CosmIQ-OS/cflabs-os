/**
 * CONTRACT: MigrationRunner (see DESIGN.md §6, Plan §1)
 *
 * GUARANTEES:
 *   - Runs exclusively under `DATABASE_MIGRATOR_URL` (owner/migrator role).
 *   - Ensures `cflabs_app_role` exists with `NOSUPERUSER NOBYPASSRLS` and
 *     applies ordered SQL migrations idempotently via `core._migrations`.
 *
 * EXPECTS:
 *   - `DATABASE_MIGRATOR_URL` and `DATABASE_URL` (for extracting `cflabs_app_role`
 *     password on first bootstrap) set in environment.
 *
 * FAILURE BEHAVIOR:
 *   - Aborts on first SQL error with non-zero exit code; leaves previous
 *     migrations intact.
 *
 * DOES NOT:
 *   - Run during normal HTTP request handling.
 */

import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";

function extractAppRolePassword(appDatabaseUrl: string | undefined): string {
  if (!appDatabaseUrl) {
    throw new Error("DATABASE_URL is required to sync cflabs_app_role password");
  }
  const parsed = new URL(appDatabaseUrl);
  const password = decodeURIComponent(parsed.password);
  if (!password) {
    throw new Error("DATABASE_URL must include a password for cflabs_app_role");
  }
  return password;
}

export async function runMigrations(): Promise<void> {
  const migratorUrl = process.env.DATABASE_MIGRATOR_URL;
  if (!migratorUrl) {
    throw new Error("DATABASE_MIGRATOR_URL is required to run migrations");
  }

  const appRolePassword = extractAppRolePassword(process.env.DATABASE_URL);
  const pool = new Pool({ connectionString: migratorUrl });

  try {
    const client = await pool.connect();
    try {
      // 1. Ensure least-privilege runtime role exists (NOSUPERUSER, NOBYPASSRLS)
      const roleCheck = await client.query(
        "SELECT 1 FROM pg_roles WHERE rolname = 'cflabs_app_role'",
      );
      const escapedPassword = appRolePassword.replace(/'/g, "''");
      if (roleCheck.rowCount === 0) {
        await client.query(
          `CREATE ROLE cflabs_app_role LOGIN PASSWORD '${escapedPassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`,
        );
      } else {
        await client.query(
          `ALTER ROLE cflabs_app_role WITH LOGIN PASSWORD '${escapedPassword}' NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`,
        );
      }

      // 2. Ensure migrations table exists
      await client.query("CREATE SCHEMA IF NOT EXISTS core");
      await client.query(`
        CREATE TABLE IF NOT EXISTS core._migrations (
          name TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      const migrationsDir = path.resolve(process.cwd(), "src/db/migrations");
      const files = fs
        .readdirSync(migrationsDir)
        .filter((f) => f.endsWith(".sql"))
        .sort();

      for (const file of files) {
        const applied = await client.query(
          "SELECT 1 FROM core._migrations WHERE name = $1",
          [file],
        );
        if (applied.rowCount && applied.rowCount > 0) {
          continue;
        }
        const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
        await client.query("BEGIN");
        try {
          await client.query(sql);
          await client.query("INSERT INTO core._migrations (name) VALUES ($1)", [
            file,
          ]);
          await client.query("COMMIT");
          console.log(`[migrate] Applied ${file}`);
        } catch (err) {
          await client.query("ROLLBACK");
          throw err;
        }
      }
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("migrate.ts")) {
  runMigrations()
    .then(() => {
      console.log("[migrate] All migrations complete.");
      process.exit(0);
    })
    .catch((err) => {
      console.error("[migrate] Failed:", err);
      process.exit(1);
    });
}
