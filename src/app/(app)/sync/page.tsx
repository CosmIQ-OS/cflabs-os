import { listSyncRuns } from "@/modules/sync";
import { getAppPool } from "@/shared/http";
import { hasPermission } from "@/shared/scope";
import { requireSessionContext } from "@/shared/session";
import { SyncClient } from "./sync-client";

export default async function SyncPage() {
  const context = await requireSessionContext();
  const canSync = hasPermission(context.scope.role, "sync:run");

  if (!canSync) {
    return (
      <p className="text-sm text-slate-600">
        Only Lab Admins or CosmIQ Operators can run data imports and syncs.
      </p>
    );
  }

  const runs = await listSyncRuns(getAppPool(), context.scope);

  return (
    <SyncClient
      initialRuns={runs.map((r) => ({
        ...r,
        startedAt: r.startedAt.toISOString(),
        finishedAt: r.finishedAt ? r.finishedAt.toISOString() : null,
      }))}
    />
  );
}
