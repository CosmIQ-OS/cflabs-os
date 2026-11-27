import { listConversationsWithInitialMessages } from "@/modules/inbox";
import { getAppPool } from "@/shared/http";
import { hasPermission } from "@/shared/scope";
import { requireSessionContext } from "@/shared/session";
import { InboxClient } from "./inbox-client";

export default async function InboxPage() {
  const context = await requireSessionContext();
  const canRead = hasPermission(context.scope.role, "inbox:read");

  if (!canRead) {
    return (
      <p className="text-sm text-slate-600">
        Your role ({context.scope.role}) does not have access to the Inbox.
      </p>
    );
  }

  const { conversations, initialMessages } =
    await listConversationsWithInitialMessages(getAppPool(), context.scope);

  return (
    <InboxClient
      initialConversations={conversations.map((c) => ({
        ...c,
        lastCustomerMessageAt: c.lastCustomerMessageAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      }))}
      initialMessages={initialMessages.map((m) => ({
        ...m,
        createdAt: m.createdAt.toISOString(),
      }))}
      canAct={hasPermission(context.scope.role, "inbox:act")}
    />
  );
}
