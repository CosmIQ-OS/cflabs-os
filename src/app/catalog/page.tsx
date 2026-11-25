import { redirect } from "next/navigation";
import { listServices } from "@/modules/catalog";
import { listAccessibleLabs, resolveSession } from "@/modules/identity";
import { getAppPool, readSessionCookie } from "@/shared/http";
import { hasPermission } from "@/shared/scope";
import { DashboardShell } from "@/components/dashboard-shell";
import { CatalogClient } from "./catalog-client";

export default async function CatalogPage() {
  const token = await readSessionCookie();
  if (!token) redirect("/login");

  const pool = getAppPool();
  let context;
  try {
    context = await resolveSession(pool, token);
  } catch {
    redirect("/login");
  }

  const [accessibleLabs, initialServices] = await Promise.all([
    listAccessibleLabs(pool, context.scope),
    listServices(pool, context.scope),
  ]);

  return (
    <DashboardShell
      user={context.user}
      activeLab={context.activeLab}
      accessibleLabs={accessibleLabs}
    >
      <CatalogClient
        initialServices={initialServices.map((s) => ({
          ...s,
          updatedAt: s.updatedAt.toISOString(),
        }))}
        canWrite={hasPermission(context.scope.role, "catalog:write")}
      />
    </DashboardShell>
  );
}
