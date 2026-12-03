import { listCustomersWithContacts } from "@/modules/crm";
import { getAppPool } from "@/shared/http";
import { hasPermission } from "@/shared/scope";
import { requireSessionContext } from "@/shared/session";
import {
  CONSENT_LABELS,
  CUSTOMER_STATUS_LABELS,
  humanize,
} from "@/shared/ui-copy";

export default async function CustomersPage() {
  const context = await requireSessionContext();
  const canRead = hasPermission(context.scope.role, "customers:read");
  const customers = canRead
    ? await listCustomersWithContacts(getAppPool(), context.scope)
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Customers
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Companies and people who have contacted the lab, with their permission
          to receive WhatsApp and email messages.
        </p>
      </div>

      {customers.length === 0 ? (
        <p className="text-sm text-slate-500 border-t border-slate-200 pt-6">
          No customers yet. New enquiries will create customer records automatically.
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
                <span className="text-xs font-medium text-slate-500">
                  {CUSTOMER_STATUS_LABELS[cust.status] ?? humanize(cust.status)}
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
                      WhatsApp:{" "}
                      <strong>
                        {CONSENT_LABELS[c.whatsappConsent] ?? humanize(c.whatsappConsent)}
                      </strong>{" "}
                      · Email:{" "}
                      <strong>
                        {CONSENT_LABELS[c.emailConsent] ?? humanize(c.emailConsent)}
                      </strong>
                    </span>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
