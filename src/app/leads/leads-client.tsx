"use client";

import { useState } from "react";
import type { LeadStatus } from "@/db/schema";

interface LeadItem {
  id: string;
  serviceName: string | null;
  requestedServiceText: string | null;
  status: LeadStatus;
  intakeAnswers: Record<string, string>;
  sourceChannel: string;
  contactName: string;
  companyName: string;
  notes: string;
  updatedAt: string;
}

const STATUSES: readonly LeadStatus[] = [
  "Partial",
  "New",
  "Follow-up",
  "Won",
  "Lost",
  "Unsupported",
];

export function LeadsClient({
  initialLeads,
  canWrite,
}: {
  initialLeads: LeadItem[];
  canWrite: boolean;
}) {
  const [leads, setLeads] = useState<LeadItem[]>(initialLeads);
  const [filter, setFilter] = useState<string>("ALL");

  const visible =
    filter === "ALL" ? leads : leads.filter((l) => l.status === filter);

  async function handleStatusChange(id: string, status: LeadStatus) {
    const res = await fetch(`/api/leads/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      const data = await res.json();
      setLeads((prev) => prev.map((l) => (l.id === id ? { ...l, ...data.lead } : l)));
    }
  }

  async function handleNotesSave(id: string, notes: string) {
    const res = await fetch(`/api/leads/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes }),
    });
    if (res.ok) {
      const data = await res.json();
      setLeads((prev) => prev.map((l) => (l.id === id ? { ...l, ...data.lead } : l)));
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight leading-tight text-slate-900">
          Leads Pipeline
        </h1>
        <p className="text-sm text-slate-600 leading-6 max-w-2xl">
          Structured service requests captured progressively by Enquiry AI across all channels.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {["ALL", ...STATUSES].map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setFilter(st)}
            className={`min-h-10 rounded-md px-3.5 py-2 text-xs font-medium cursor-pointer ${
              filter === st
                ? "bg-slate-900 text-white"
                : "border border-slate-200 text-slate-700 hover:border-slate-400"
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="text-sm text-slate-500 border-t border-slate-200 pt-6">
          No Leads in this stage yet.
        </p>
      ) : (
        <div className="divide-y divide-slate-200 border-t border-slate-200">
          {visible.map((lead) => (
            <article key={lead.id} className="py-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    {lead.serviceName ?? lead.requestedServiceText ?? "Service Request"}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {lead.contactName} · {lead.companyName} · via {lead.sourceChannel.replace("_", " ")}
                  </p>
                </div>

                {canWrite ? (
                  <select
                    value={lead.status}
                    onChange={(e) =>
                      void handleStatusChange(lead.id, e.target.value as LeadStatus)
                    }
                    className="min-h-10 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900"
                  >
                    {STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-xs font-semibold text-slate-700">
                    {lead.status}
                  </span>
                )}
              </div>

              {Object.keys(lead.intakeAnswers).length > 0 && (
                <dl className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 text-xs">
                  {Object.entries(lead.intakeAnswers).map(([k, v]) => (
                    <div key={k} className="border-l-2 border-orange-500 pl-2.5 py-0.5">
                      <dt className="font-mono text-slate-600">{k}</dt>
                      <dd className="text-slate-900 font-medium">{v}</dd>
                    </div>
                  ))}
                </dl>
              )}

              {canWrite && (
                <div className="pt-1">
                  <input
                    defaultValue={lead.notes}
                    onBlur={(e) => {
                      if (e.target.value !== lead.notes) {
                        void handleNotesSave(lead.id, e.target.value);
                      }
                    }}
                    placeholder="Add internal staff note (saves on blur)..."
                    className="w-full min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-orange-600"
                  />
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
