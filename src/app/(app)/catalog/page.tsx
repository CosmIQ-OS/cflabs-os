import { listServices } from "@/modules/catalog";
import { getAppPool } from "@/shared/http";
import { hasPermission } from "@/shared/scope";
import { requireSessionContext } from "@/shared/session";
import { CatalogClient } from "./catalog-client";

export default async function CatalogPage() {
  const context = await requireSessionContext();
  const initialServices = await listServices(getAppPool(), context.scope);

  return (
    <CatalogClient
      initialServices={initialServices.map((s) => ({
        ...s,
        updatedAt: s.updatedAt.toISOString(),
      }))}
      canWrite={hasPermission(context.scope.role, "catalog:write")}
    />
  );
}
