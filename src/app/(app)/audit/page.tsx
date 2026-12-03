import { listAuditLogs } from "@/modules/observability";
import { getAppPool } from "@/shared/http";
import { hasPermission } from "@/shared/scope";
import { requireSessionContext } from "@/shared/session";
import { TabNav } from "@/components/tab-nav";
import {
  formatAuditAction,
  formatAuditEntity,
  ROLE_LABELS,
} from "@/shared/ui-copy";

export default async function AuditPage() {
  const context = await requireSessionContext();
  const canRead = hasPermission(context.scope.role, "audit:read");
  const entries = canRead
    ? await listAuditLogs(getAppPool(), context.scope, 100)
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Activity</h1>
        <p className="text-sm text-slate-600 mt-1">
          A permanent record of changes made in this lab, including settings,
          takeovers, imports and campaigns.
        </p>
      </div>

      <TabNav
        activeHref="/audit"
        items={[
          { href: "/analytics", label: "Summary" },
          { href: "/audit", label: "Activity" },
        ]}
      />

      {!canRead ? (
        <p className="text-sm text-slate-600">
          Only lab admins and CosmIQ operators can view activity.
        </p>
      ) : entries.length === 0 ? (
        <p className="text-sm text-slate-500 border-t border-slate-200 pt-6">
          No activity recorded yet.
        </p>
      ) : (
        <div className="divide-y divide-slate-200 border-t border-slate-200 text-xs">
          {entries.map((entry) => (
            <div
              key={entry.id}
              className="py-3 flex flex-wrap items-center justify-between gap-2"
            >
              <div className="space-y-0.5">
                <span className="font-semibold text-slate-900">
                  {formatAuditAction(entry.action)}
                </span>{" "}
                <span className="text-slate-500">
                  · {formatAuditEntity(entry.entityType)} ({entry.entityId.slice(0, 12)})
                </span>
              </div>
              <div className="text-slate-500">
                <span className="font-medium text-slate-700 mr-3">
                  {ROLE_LABELS[entry.actorRole] ?? entry.actorRole}
                </span>
                {entry.createdAt.toISOString().replace("T", " ").slice(0, 19)} UTC
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
