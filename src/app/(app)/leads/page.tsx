import { listLeads } from "@/modules/leads";
import { getAppPool } from "@/shared/http";
import { hasPermission } from "@/shared/scope";
import { requireSessionContext } from "@/shared/session";
import { LeadsClient } from "./leads-client";

export default async function LeadsPage() {
  const context = await requireSessionContext();
  const canRead = hasPermission(context.scope.role, "leads:read");

  if (!canRead) {
    return (
      <p className="text-sm text-slate-600">
        Your role ({context.scope.role}) does not have access to Leads.
      </p>
    );
  }

  const leads = await listLeads(getAppPool(), context.scope);

  return (
    <LeadsClient
      initialLeads={leads.map((l) => ({
        ...l,
        updatedAt: l.updatedAt.toISOString(),
      }))}
      canWrite={hasPermission(context.scope.role, "leads:write")}
    />
  );
}
