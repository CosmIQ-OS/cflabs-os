import { getMaskedCredentialStatus } from "@/modules/identity/credentials";
import { getAppPool } from "@/shared/http";
import { hasPermission } from "@/shared/scope";
import { requireSessionContext } from "@/shared/session";
import { SettingsClient } from "./settings-client";

export default async function SettingsPage() {
  const context = await requireSessionContext();
  const canManage = hasPermission(context.scope.role, "settings:manage");

  if (!canManage) {
    return (
      <p className="text-sm text-slate-600">
        Only Lab Admins or CosmIQ Operators can configure Lab channel credentials.
      </p>
    );
  }

  const status = await getMaskedCredentialStatus(getAppPool(), context.scope);

  return (
    <SettingsClient
      labSlug={context.activeLab.slug}
      initialStatus={status}
    />
  );
}
