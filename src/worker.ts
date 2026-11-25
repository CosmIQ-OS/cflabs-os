/**
 * CONTRACT: BackgroundWorker (`pg-boss` durable scheduler — see Plan §1, Task 4)
 *
 * GUARANTEES:
 *   - Runs scheduled background sweeps using PostgreSQL-backed `pg-boss`:
 *       1. `idle-auto-resume`: hands human-owned conversations back to AI once
 *          idle beyond each Lab's `idle_handback_hours` (R14.3).
 *   - Uses `cflabs_app_role` for all Lab domain transactions (`withLabTransaction`).
 *
 * EXPECTS:
 *   - `DATABASE_URL` (runtime app role) and `DATABASE_MIGRATOR_URL` (for pg-boss
 *     queue schema setup if running in standalone mode).
 *
 * DOES NOT:
 *   - Touch the isolated `pricing` schema.
 */

import "dotenv/config";
import { eq } from "drizzle-orm";
import { PgBoss } from "pg-boss";
import { createDbPool, withSystemTransaction } from "@/db/client";
import { labs } from "@/db/schema";
import { runIdleAutoResumeForLab } from "@/modules/inbox";

const IDLE_AUTO_RESUME_JOB = "cflabs.inbox.idle-auto-resume";

export async function runIdleAutoResumeSweep(): Promise<number> {
  const appUrl = process.env.DATABASE_URL;
  if (!appUrl) throw new Error("DATABASE_URL is required");
  const pool = createDbPool(appUrl);
  try {
    const activeLabs = await withSystemTransaction(pool, (tx) =>
      tx
        .select({
          id: labs.id,
          idleHandbackHours: labs.idleHandbackHours,
        })
        .from(labs)
        .where(eq(labs.status, "active")),
    );

    let totalResumed = 0;
    for (const lab of activeLabs) {
      totalResumed += await runIdleAutoResumeForLab(
        pool,
        { labId: lab.id },
        lab.idleHandbackHours,
      );
    }
    return totalResumed;
  } finally {
    await pool.end();
  }
}

async function startWorker(): Promise<void> {
  const bossUrl = process.env.DATABASE_MIGRATOR_URL || process.env.DATABASE_URL;
  if (!bossUrl) {
    throw new Error("DATABASE_URL is required to start pg-boss worker");
  }

  const boss = new PgBoss(bossUrl);
  boss.on("error", (err: unknown) => console.error("[worker] pg-boss error:", err));

  await boss.start();
  await boss.createQueue(IDLE_AUTO_RESUME_JOB);
  await boss.schedule(IDLE_AUTO_RESUME_JOB, "*/15 * * * *");
  await boss.work(IDLE_AUTO_RESUME_JOB, async () => {
    const resumed = await runIdleAutoResumeSweep();
    if (resumed > 0) {
      console.log(`[worker] Auto-resumed ${resumed} idle conversation(s) to AI.`);
    }
  });

  console.log("[worker] CFLabs OS pg-boss worker running (idle-auto-resume every 15m).");
}

if (
  import.meta.url === `file://${process.argv[1]}` ||
  process.argv[1]?.endsWith("worker.ts")
) {
  startWorker().catch((err) => {
    console.error("[worker] Fatal startup error:", err);
    process.exit(1);
  });
}
