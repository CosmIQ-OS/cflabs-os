import { listCustomersWithContacts } from "@/modules/crm";
import { getAppPool } from "@/shared/http";
import { hasPermission } from "@/shared/scope";
import { requireSessionContext } from "@/shared/session";
import { CustomersClient } from "./customers-client";

export default async function CustomersPage() {
  const context = await requireSessionContext();
  const canRead = hasPermission(context.scope.role, "customers:read");
  const canWrite = hasPermission(context.scope.role, "customers:write");
  const customers = canRead
    ? await listCustomersWithContacts(getAppPool(), context.scope)
    : [];

  return (
    <CustomersClient
      initialCustomers={customers.map((c) => ({
        ...c,
        updatedAt: c.updatedAt.toISOString(),
      }))}
      canWrite={canWrite}
    />
  );
}
