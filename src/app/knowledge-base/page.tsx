import { redirect } from "next/navigation";
import { listKnowledgeEntries } from "@/modules/catalog";
import { listAccessibleLabs, resolveSession } from "@/modules/identity";
import { getAppPool, readSessionCookie } from "@/shared/http";
import { hasPermission } from "@/shared/scope";
import { DashboardShell } from "@/components/dashboard-shell";
import { KbClient } from "./kb-client";

export default async function KnowledgeBasePage() {
  const token = await readSessionCookie();
  if (!token) redirect("/login");

  const pool = getAppPool();
  let context;
  try {
    context = await resolveSession(pool, token);
  } catch {
    redirect("/login");
  }

  const [accessibleLabs, entries] = await Promise.all([
    listAccessibleLabs(pool, context.scope),
    listKnowledgeEntries(pool, context.scope),
  ]);

  return (
    <DashboardShell
      user={context.user}
      activeLab={context.activeLab}
      accessibleLabs={accessibleLabs}
    >
      <KbClient
        initialEntries={entries.map((e) => ({
          ...e,
          updatedAt: e.updatedAt.toISOString(),
        }))}
        canWrite={hasPermission(context.scope.role, "kb:write")}
      />
    </DashboardShell>
  );
}
