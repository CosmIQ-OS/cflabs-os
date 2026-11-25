import { redirect } from "next/navigation";
import { listAccessibleLabs, resolveSession } from "@/modules/identity";
import { getAppPool, readSessionCookie } from "@/shared/http";
import { DashboardShell } from "@/components/dashboard-shell";
import { SimulatorClient } from "./simulator-client";

export default async function SimulatorPage() {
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
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());

  return (
    <DashboardShell
      user={context.user}
      activeLab={context.activeLab}
      accessibleLabs={accessibleLabs}
    >
      <SimulatorClient
        labName={context.activeLab.name}
        geminiConfigured={geminiConfigured}
      />
    </DashboardShell>
  );
}
