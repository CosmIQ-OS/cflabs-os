import { Suspense } from "react";
import { listAuditLogs } from "@/modules/observability";
import { getAppPool } from "@/shared/http";
import { hasPermission, type LabScope } from "@/shared/scope";
import { requireSessionContext } from "@/shared/session";
import { TabNav } from "@/components/tab-nav";
import { AuditClient } from "./audit-client";

const AUDIT_PAGE_SIZE = 30;

async function AuditListSection({ scope }: { scope: LabScope }) {
  const rows = await listAuditLogs(getAppPool(), scope, AUDIT_PAGE_SIZE + 1, 0);
  const hasMore = rows.length > AUDIT_PAGE_SIZE;
  const entries = rows.slice(0, AUDIT_PAGE_SIZE).map((entry) => ({
    id: entry.id,
    actorRole: entry.actorRole,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    createdAt: entry.createdAt.toISOString(),
  }));

  return (
    <AuditClient
      initialEntries={entries}
      pageSize={AUDIT_PAGE_SIZE}
      initialHasMore={hasMore}
    />
  );
}

export default async function AuditPage() {
  const context = await requireSessionContext();
  const canRead = hasPermission(context.scope.role, "audit:read");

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
      ) : (
        <Suspense
          fallback={
            <div className="space-y-3 border-t border-slate-200 pt-6 animate-pulse">
              <div className="h-8 rounded bg-slate-100" />
              <div className="h-8 rounded bg-slate-100" />
              <div className="h-8 rounded bg-slate-100" />
            </div>
          }
        >
          <AuditListSection scope={context.scope} />
        </Suspense>
      )}
    </div>
  );
}
