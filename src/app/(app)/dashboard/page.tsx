import { requireSessionContext } from "@/shared/session";
import { DashboardClient } from "./dashboard-client";

export default async function DashboardPage() {
  const context = await requireSessionContext();

  return (
    <DashboardClient
      user={context.user}
      activeLab={context.activeLab}
    />
  );
}
