import { redirect } from "next/navigation";
import { listAccessibleLabs, resolveSession } from "@/modules/identity";
import { listSyncRuns } from "@/modules/sync";
import { getAppPool, readSessionCookie } from "@/shared/http";
import { hasPermission } from "@/shared/scope";
import { DashboardShell } from "@/components/dashboard-shell";
import { SyncClient } from "./sync-client";

export default async function SyncPage() {
  const token = await readSessionCookie();
  if (!token) redirect("/login");

  const pool = getAppPool();
  let context;
  try {
    context = await resolveSession(pool, token);
  } catch {
    redirect("/login");
  }

  const canSync = hasPermission(context.scope.role, "sync:run");
  const [accessibleLabs, runs] = await Promise.all([
    listAccessibleLabs(pool, context.scope),
    canSync ? listSyncRuns(pool, context.scope) : Promise.resolve([]),
  ]);

  return (
    <DashboardShell
      user={context.user}
      activeLab={context.activeLab}
      accessibleLabs={accessibleLabs}
    >
      {!canSync ? (
        <p className="text-sm text-slate-600">
          Only Lab Admins or CosmIQ Operators can run data imports and syncs.
        </p>
      ) : (
        <SyncClient
          initialRuns={runs.map((r) => ({
            ...r,
            startedAt: r.startedAt.toISOString(),
            finishedAt: r.finishedAt ? r.finishedAt.toISOString() : null,
          }))}
        />
      )}
    </DashboardShell>
  );
}
