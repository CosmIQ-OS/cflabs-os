import { redirect } from "next/navigation";
import { listAccessibleLabs, resolveSession } from "@/modules/identity";
import { listCampaigns, listTemplates } from "@/modules/marketing";
import { getAppPool, readSessionCookie } from "@/shared/http";
import { hasPermission } from "@/shared/scope";
import { DashboardShell } from "@/components/dashboard-shell";
import { MarketingClient } from "./marketing-client";

export default async function MarketingPage() {
  const token = await readSessionCookie();
  if (!token) redirect("/login");

  const pool = getAppPool();
  let context;
  try {
    context = await resolveSession(pool, token);
  } catch {
    redirect("/login");
  }

  const canRead = hasPermission(context.scope.role, "marketing:read");
  const [accessibleLabs, templates, campaigns] = await Promise.all([
    listAccessibleLabs(pool, context.scope),
    canRead ? listTemplates(pool, context.scope) : Promise.resolve([]),
    canRead ? listCampaigns(pool, context.scope) : Promise.resolve([]),
  ]);

  return (
    <DashboardShell
      user={context.user}
      activeLab={context.activeLab}
      accessibleLabs={accessibleLabs}
    >
      {!canRead ? (
        <p className="text-sm text-slate-600">
          Your role ({context.scope.role}) does not have access to Marketing AI.
        </p>
      ) : (
        <MarketingClient
          initialTemplates={templates.map((t) => ({
            ...t,
            updatedAt: t.updatedAt.toISOString(),
          }))}
          initialCampaigns={campaigns.map((c) => ({
            ...c,
            scheduledAt: c.scheduledAt ? c.scheduledAt.toISOString() : null,
            createdAt: c.createdAt.toISOString(),
          }))}
          canWrite={hasPermission(context.scope.role, "marketing:write")}
        />
      )}
    </DashboardShell>
  );
}
