import { redirect } from "next/navigation";
import { listAccessibleLabs, resolveSession } from "@/modules/identity";
import { listLeads } from "@/modules/leads";
import { getAppPool, readSessionCookie } from "@/shared/http";
import { hasPermission } from "@/shared/scope";
import { DashboardShell } from "@/components/dashboard-shell";
import { LeadsClient } from "./leads-client";

export default async function LeadsPage() {
  const token = await readSessionCookie();
  if (!token) redirect("/login");

  const pool = getAppPool();
  let context;
  try {
    context = await resolveSession(pool, token);
  } catch {
    redirect("/login");
  }

  const canRead = hasPermission(context.scope.role, "leads:read");
  const [accessibleLabs, leads] = await Promise.all([
    listAccessibleLabs(pool, context.scope),
    canRead ? listLeads(pool, context.scope) : Promise.resolve([]),
  ]);

  return (
    <DashboardShell
      user={context.user}
      activeLab={context.activeLab}
      accessibleLabs={accessibleLabs}
    >
      {!canRead ? (
        <p className="text-sm text-slate-600">
          Your role ({context.scope.role}) does not have access to Leads.
        </p>
      ) : (
        <LeadsClient
          initialLeads={leads.map((l) => ({
            ...l,
            updatedAt: l.updatedAt.toISOString(),
          }))}
          canWrite={hasPermission(context.scope.role, "leads:write")}
        />
      )}
    </DashboardShell>
  );
}
