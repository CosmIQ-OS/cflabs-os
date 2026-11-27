import type { ReactNode } from "react";
import { listAccessibleLabs } from "@/modules/identity";
import { getAppPool } from "@/shared/http";
import { requireSessionContext } from "@/shared/session";
import { DashboardShell } from "@/components/dashboard-shell";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const context = await requireSessionContext();

  // Only cosmIQ operators can switch across multiple Labs; other roles only
  // ever access their activeLab (already loaded by resolveSession).
  const accessibleLabs =
    context.scope.role === "cosmiq_operator"
      ? await listAccessibleLabs(getAppPool(), context.scope)
      : [context.activeLab];

  return (
    <DashboardShell
      user={context.user}
      activeLab={context.activeLab}
      accessibleLabs={accessibleLabs}
    >
      {children}
    </DashboardShell>
  );
}
