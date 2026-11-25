import { redirect } from "next/navigation";
import { listAccessibleLabs, resolveSession } from "@/modules/identity";
import { listConversations } from "@/modules/inbox";
import { getAppPool, readSessionCookie } from "@/shared/http";
import { hasPermission } from "@/shared/scope";
import { DashboardShell } from "@/components/dashboard-shell";
import { InboxClient } from "./inbox-client";

export default async function InboxPage() {
  const token = await readSessionCookie();
  if (!token) redirect("/login");

  const pool = getAppPool();
  let context;
  try {
    context = await resolveSession(pool, token);
  } catch {
    redirect("/login");
  }

  const canRead = hasPermission(context.scope.role, "inbox:read");
  const [accessibleLabs, conversations] = await Promise.all([
    listAccessibleLabs(pool, context.scope),
    canRead ? listConversations(pool, context.scope) : Promise.resolve([]),
  ]);

  return (
    <DashboardShell
      user={context.user}
      activeLab={context.activeLab}
      accessibleLabs={accessibleLabs}
    >
      {!canRead ? (
        <p className="text-sm text-slate-600">
          Your role ({context.scope.role}) does not have access to the Inbox.
        </p>
      ) : (
        <InboxClient
          initialConversations={conversations.map((c) => ({
            ...c,
            lastCustomerMessageAt: c.lastCustomerMessageAt.toISOString(),
            updatedAt: c.updatedAt.toISOString(),
          }))}
          canAct={hasPermission(context.scope.role, "inbox:act")}
        />
      )}
    </DashboardShell>
  );
}
