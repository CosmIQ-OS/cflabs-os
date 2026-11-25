import { redirect } from "next/navigation";
import { listCustomersWithContacts } from "@/modules/crm";
import { listAccessibleLabs, resolveSession } from "@/modules/identity";
import { getAppPool, readSessionCookie } from "@/shared/http";
import { hasPermission } from "@/shared/scope";
import { DashboardShell } from "@/components/dashboard-shell";

export default async function CustomersPage() {
  const token = await readSessionCookie();
  if (!token) redirect("/login");

  const pool = getAppPool();
  let context;
  try {
    context = await resolveSession(pool, token);
  } catch {
    redirect("/login");
  }

  const canRead = hasPermission(context.scope.role, "customers:read");
  const [accessibleLabs, customers] = await Promise.all([
    listAccessibleLabs(pool, context.scope),
    canRead ? listCustomersWithContacts(pool, context.scope) : Promise.resolve([]),
  ]);

  return (
    <DashboardShell
      user={context.user}
      activeLab={context.activeLab}
      accessibleLabs={accessibleLabs}
    >
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Customers &amp; Contacts
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Lab-scoped organizations, contacts, and per-channel marketing consent status.
          </p>
        </div>

        {customers.length === 0 ? (
          <p className="text-sm text-slate-500 border-t border-slate-200 pt-6">
            No Customers recorded yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 border-t border-slate-200">
            {customers.map((cust) => (
              <article key={cust.id} className="py-5 space-y-2">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      {cust.companyName}
                    </h2>
                    {cust.gstinText && (
                      <p className="text-xs font-mono text-slate-500">
                        GSTIN: {cust.gstinText}
                      </p>
                    )}
                  </div>
                  <span className="text-xs uppercase tracking-wider text-slate-500">
                    {cust.status}
                  </span>
                </div>

                <div className="space-y-1.5 pt-1">
                  {cust.contacts.map((c) => (
                    <div
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700"
                    >
                      <span>
                        <strong>{c.name}</strong>
                        {c.email ? ` · ${c.email}` : ""}
                        {c.phoneE164 ? ` · ${c.phoneE164}` : ""}
                      </span>
                      <span className="text-slate-500">
                        WhatsApp: <strong>{c.whatsappConsent}</strong> · Email:{" "}
                        <strong>{c.emailConsent}</strong>
                      </span>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
