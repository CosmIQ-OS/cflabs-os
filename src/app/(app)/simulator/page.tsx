import { listCustomersWithContacts } from "@/modules/crm";
import { getAppPool } from "@/shared/http";
import { requireSessionContext } from "@/shared/session";
import { SimulatorClient, type ConfirmedPersonaOption } from "./simulator-client";

export default async function SimulatorPage() {
  const context = await requireSessionContext();
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const pool = getAppPool();
  const customers = await listCustomersWithContacts(pool, context.scope, 100);

  const confirmedContacts: ConfirmedPersonaOption[] = customers
    .filter((c) => c.status === "confirmed")
    .flatMap((c) =>
      c.contacts.map((contact) => ({
        contactId: contact.id,
        contactName: contact.name,
        companyName: c.companyName,
        gstinText: c.gstinText,
        email: contact.email,
        phoneE164: contact.phoneE164,
      })),
    );

  return (
    <SimulatorClient
      labName={context.activeLab.name}
      geminiConfigured={geminiConfigured}
      confirmedContacts={confirmedContacts}
    />
  );
}
