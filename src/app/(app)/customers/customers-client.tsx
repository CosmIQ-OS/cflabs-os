"use client";

import { useMemo, useState } from "react";
import { BadgeCheck, Clock, Pencil, X } from "lucide-react";

export interface SerializedCustomer {
  id: string;
  companyName: string;
  gstinText: string | null;
  status: "confirmed" | "unconfirmed";
  awaitingStaffReview: boolean;
  tags: string[];
  updatedAt: string;
  contacts: Array<{
    id: string;
    name: string;
    phoneE164: string | null;
    email: string | null;
    whatsappConsent: string;
    emailConsent: string;
  }>;
}

interface CustomersClientProps {
  initialCustomers: SerializedCustomer[];
  canWrite: boolean;
}

type StatusFilter = "all" | "unconfirmed" | "awaiting_review" | "confirmed";

export function CustomersClient({
  initialCustomers,
  canWrite,
}: CustomersClientProps) {
  const [customers, setCustomers] =
    useState<SerializedCustomer[]>(initialCustomers);
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [companyName, setCompanyName] = useState("");
  const [gstinText, setGstinText] = useState("");
  const [contactId, setContactId] = useState<string | undefined>(undefined);
  const [contactName, setContactName] = useState("");
  const [phoneE164, setPhoneE164] = useState("");
  const [email, setEmail] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { counts, filtered } = useMemo(() => {
    let unconfirmed = 0;
    let awaitingReview = 0;
    let confirmed = 0;
    const matched: SerializedCustomer[] = [];

    for (const c of customers) {
      if (c.status === "confirmed") {
        confirmed++;
        if (filter === "all" || filter === "confirmed") matched.push(c);
      } else {
        unconfirmed++;
        if (c.awaitingStaffReview) awaitingReview++;
        if (
          filter === "all" ||
          filter === "unconfirmed" ||
          (filter === "awaiting_review" && c.awaitingStaffReview)
        ) {
          matched.push(c);
        }
      }
    }

    return {
      counts: {
        all: customers.length,
        unconfirmed,
        awaiting_review: awaitingReview,
        confirmed,
      },
      filtered: matched,
    };
  }, [customers, filter]);

  function startEditing(cust: SerializedCustomer) {
    const primary = cust.contacts[0];
    setEditingId(cust.id);
    setCompanyName(cust.companyName);
    setGstinText(cust.gstinText ?? "");
    setContactId(primary?.id);
    setContactName(primary?.name ?? "");
    setPhoneE164(primary?.phoneE164 ?? "");
    setEmail(primary?.email ?? "");
    setError(null);
  }

  function cancelEditing() {
    setEditingId(null);
    setError(null);
  }

  async function submitUpdate(
    customerId: string,
    payload: Record<string, unknown>,
  ) {
    setSavingId(customerId);
    setError(null);
    try {
      const res = await fetch(`/api/customers/${customerId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to update customer");
        return;
      }
      setCustomers((prev) =>
        prev.map((c) => (c.id === customerId ? data.customer : c)),
      );
      if (editingId === customerId) {
        setEditingId(null);
      }
    } catch {
      setError("Network error while saving customer");
    } finally {
      setSavingId(null);
    }
  }

  function renderStatusPill(cust: SerializedCustomer) {
    if (cust.status === "confirmed") {
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
          <BadgeCheck className="h-3.5 w-3.5" />
          Confirmed
        </span>
      );
    }
    if (cust.awaitingStaffReview) {
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
          <Clock className="h-3.5 w-3.5" />
          Awaiting Review
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-orange-100 px-2 py-0.5 text-xs font-semibold text-orange-800">
        <Clock className="h-3.5 w-3.5" />
        Unconfirmed
      </span>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Customers &amp; Contacts
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Lab-scoped organizations, Customer Verification Status, GSTIN records, and per-channel marketing consent.
          </p>
        </div>

        <div className="inline-flex flex-wrap rounded-md border border-slate-200 bg-white p-0.5 text-xs font-medium">
          {(
            [
              ["all", `All (${counts.all})`],
              ["unconfirmed", `Unconfirmed (${counts.unconfirmed})`],
              ["awaiting_review", `Awaiting Review (${counts.awaiting_review})`],
              ["confirmed", `Confirmed (${counts.confirmed})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`rounded px-3 py-1.5 cursor-pointer ${
                filter === key
                  ? "bg-slate-900 text-white"
                  : "text-slate-700 hover:bg-slate-100"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
          {error}
        </p>
      )}

      {filtered.length === 0 ? (
        <p className="text-sm text-slate-500 border-t border-slate-200 pt-6">
          No Customers match the selected Verification Status filter.
        </p>
      ) : (
        <div className="divide-y divide-slate-200 border-t border-slate-200">
          {filtered.map((cust) => {
            const isEditing = editingId === cust.id;
            const isBusy = savingId === cust.id;

            return (
              <article key={cust.id} className="py-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-base font-semibold text-slate-900">
                        {cust.companyName}
                      </h2>
                      {renderStatusPill(cust)}
                    </div>
                    <p className="text-xs font-mono text-slate-500">
                      GSTIN: {cust.gstinText || "Not provided"}
                    </p>
                  </div>

                  {canWrite && !isEditing && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => startEditing(cust)}
                        className="min-h-9 inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-slate-400 cursor-pointer disabled:opacity-50"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit Details
                      </button>
                      {cust.status === "unconfirmed" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void submitUpdate(cust.id, { confirm: true })
                          }
                          className="min-h-9 inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
                        >
                          <BadgeCheck className="h-3.5 w-3.5" />
                          {isBusy ? "Confirming..." : "Confirm Customer"}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {isEditing ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                      <label className="space-y-1">
                        <span className="font-medium text-slate-700">Company Name</span>
                        <input
                          value={companyName}
                          onChange={(e) => setCompanyName(e.target.value)}
                          className="w-full min-h-9 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-medium text-slate-700">GSTIN (15-char)</span>
                        <input
                          value={gstinText}
                          onChange={(e) => setGstinText(e.target.value)}
                          placeholder="e.g. 32AAACF1234A1ZO"
                          className="w-full min-h-9 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-sm uppercase text-slate-900"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-medium text-slate-700">Contact Person</span>
                        <input
                          value={contactName}
                          onChange={(e) => setContactName(e.target.value)}
                          className="w-full min-h-9 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-medium text-slate-700">Phone Number</span>
                        <input
                          value={phoneE164}
                          onChange={(e) => setPhoneE164(e.target.value)}
                          placeholder="+919876543210"
                          className="w-full min-h-9 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-medium text-slate-700">Email Address</span>
                        <input
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="buyer@company.in"
                          className="w-full min-h-9 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                        />
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void submitUpdate(cust.id, {
                            companyName,
                            gstinText: gstinText.trim() || null,
                            contactId,
                            contactName: contactName.trim() || undefined,
                            phoneE164: phoneE164.trim() || null,
                            email: email.trim() || null,
                            confirm: cust.status === "unconfirmed",
                          })
                        }
                        className="min-h-9 inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
                      >
                        <BadgeCheck className="h-3.5 w-3.5" />
                        {isBusy
                          ? "Saving..."
                          : cust.status === "unconfirmed"
                            ? "Save & Confirm Customer"
                            : "Save Changes"}
                      </button>
                      {cust.status === "unconfirmed" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void submitUpdate(cust.id, {
                              companyName,
                              gstinText: gstinText.trim() || null,
                              contactId,
                              contactName: contactName.trim() || undefined,
                              phoneE164: phoneE164.trim() || null,
                              email: email.trim() || null,
                              confirm: false,
                            })
                          }
                          className="min-h-9 inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-slate-400 cursor-pointer disabled:opacity-50"
                        >
                          Save Without Confirming
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={cancelEditing}
                        className="min-h-9 inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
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
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
