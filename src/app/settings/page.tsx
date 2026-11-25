import { redirect } from "next/navigation";
import { listAccessibleLabs, resolveSession } from "@/modules/identity";
import { getMaskedCredentialStatus } from "@/modules/identity/credentials";
import { getAppPool, readSessionCookie } from "@/shared/http";
import { hasPermission } from "@/shared/scope";
import { DashboardShell } from "@/components/dashboard-shell";
import { SettingsClient } from "./settings-client";

export default async function SettingsPage() {
  const token = await readSessionCookie();
  if (!token) redirect("/login");

  const pool = getAppPool();
  let context;
  try {
    context = await resolveSession(pool, token);
  } catch {
    redirect("/login");
  }

  const canManage = hasPermission(context.scope.role, "settings:manage");
  const [accessibleLabs, status] = await Promise.all([
    listAccessibleLabs(pool, context.scope),
    canManage
      ? getMaskedCredentialStatus(pool, context.scope)
      : Promise.resolve(null),
  ]);

  return (
    <DashboardShell
      user={context.user}
      activeLab={context.activeLab}
      accessibleLabs={accessibleLabs}
    >
      {!canManage || !status ? (
        <p className="text-sm text-slate-600">
          Only Lab Admins or CosmIQ Operators can configure Lab channel credentials.
        </p>
      ) : (
        <SettingsClient
          labSlug={context.activeLab.slug}
          initialStatus={status}
        />
      )}
    </DashboardShell>
  );
}
