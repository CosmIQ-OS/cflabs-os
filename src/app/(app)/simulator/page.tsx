import { requireSessionContext } from "@/shared/session";
import { SimulatorClient } from "./simulator-client";

export default async function SimulatorPage() {
  const context = await requireSessionContext();
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());

  return (
    <SimulatorClient
      labName={context.activeLab.name}
      geminiConfigured={geminiConfigured}
    />
  );
}
