import { listKnowledgeEntries } from "@/modules/catalog";
import { getAppPool } from "@/shared/http";
import { hasPermission } from "@/shared/scope";
import { requireSessionContext } from "@/shared/session";
import { KbClient } from "./kb-client";

export default async function KnowledgeBasePage() {
  const context = await requireSessionContext();
  const entries = await listKnowledgeEntries(getAppPool(), context.scope);

  return (
    <KbClient
      initialEntries={entries.map((e) => ({
        ...e,
        updatedAt: e.updatedAt.toISOString(),
      }))}
      canWrite={hasPermission(context.scope.role, "kb:write")}
    />
  );
}
