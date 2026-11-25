import { redirect } from "next/navigation";
import { listAccessibleLabs, resolveSession } from "@/modules/identity";
import { getAppPool, readSessionCookie } from "@/shared/http";
import { DashboardClient } from "./dashboard-client";

export default async function DashboardPage() {
  const token = await readSessionCookie();
  if (!token) redirect("/login");

  const pool = getAppPool();
  let context;
  try {
    context = await resolveSession(pool, token);
  } catch {
    redirect("/login");
  }

  const accessibleLabs = await listAccessibleLabs(pool, context.scope);

  return (
    <DashboardClient
      user={context.user}
      activeLab={context.activeLab}
      accessibleLabs={accessibleLabs}
    />
  );
}
