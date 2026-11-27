import { listCampaigns, listTemplates } from "@/modules/marketing";
import { getAppPool } from "@/shared/http";
import { hasPermission } from "@/shared/scope";
import { requireSessionContext } from "@/shared/session";
import { MarketingClient } from "./marketing-client";

export default async function MarketingPage() {
  const context = await requireSessionContext();
  const canRead = hasPermission(context.scope.role, "marketing:read");

  if (!canRead) {
    return (
      <p className="text-sm text-slate-600">
        Your role ({context.scope.role}) does not have access to Marketing AI.
      </p>
    );
  }

  const pool = getAppPool();
  const [templates, campaigns] = await Promise.all([
    listTemplates(pool, context.scope),
    listCampaigns(pool, context.scope),
  ]);

  return (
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
  );
}
