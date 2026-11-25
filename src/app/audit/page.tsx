import { redirect } from "next/navigation";
import { listAccessibleLabs, resolveSession } from "@/modules/identity";
import { listAuditLogs } from "@/modules/observability";
import { getAppPool, readSessionCookie } from "@/shared/http";
import { hasPermission } from "@/shared/scope";
import { DashboardShell } from "@/components/dashboard-shell";

export default async function AuditPage() {
  const token = await readSessionCookie();
  if (!token) redirect("/login");

  const pool = getAppPool();
  let context;
  try {
    context = await resolveSession(pool, token);
  } catch {
    redirect("/login");
  }

  const canRead = hasPermission(context.scope.role, "audit:read");
  const [accessibleLabs, entries] = await Promise.all([
    listAccessibleLabs(pool, context.scope),
    canRead ? listAuditLogs(pool, context.scope, 100) : Promise.resolve([]),
  ]);

  return (
    <DashboardShell
      user={context.user}
      activeLab={context.activeLab}
      accessibleLabs={accessibleLabs}
    >
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Audit Log</h1>
          <p className="text-sm text-slate-600 mt-1">
            Immutable trail of admin configuration changes, human takeovers, sync runs, campaigns, and Lab provisioning.
          </p>
        </div>

        {!canRead ? (
          <p className="text-sm text-slate-600">
            Only Lab Admins and CosmIQ Operators can view the Audit Log.
          </p>
        ) : entries.length === 0 ? (
          <p className="text-sm text-slate-500 border-t border-slate-200 pt-6">
            No audit events recorded yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 border-t border-slate-200 text-xs">
            {entries.map((entry) => (
              <div
                key={entry.id}
                className="py-3 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="space-y-0.5">
                  <span className="font-mono font-semibold text-slate-900">
                    {entry.action}
                  </span>{" "}
                  <span className="text-slate-500">
                    on {entry.entityType} ({entry.entityId.slice(0, 12)})
                  </span>
                </div>
                <div className="text-slate-500">
                  <span className="uppercase font-medium text-slate-700 mr-3">
                    {entry.actorRole}
                  </span>
                  {entry.createdAt.toISOString().replace("T", " ").slice(0, 19)} UTC
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
