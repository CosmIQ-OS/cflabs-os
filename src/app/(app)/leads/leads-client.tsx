"use client";

import { useState } from "react";
import {
  Check,
  Clock,
  CreditCard,
  MessageCircle,
  RotateCcw,
  Send,
  X,
} from "lucide-react";
import type {
  LeadApprovalGate,
  LeadApprovalStatus,
  LeadPaymentStatus,
  LeadStatus,
} from "@/db/schema";
import {
  APPROVAL_GATE_LABELS,
  APPROVAL_STATUS_LABELS,
  formatFieldLabel,
  LEAD_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
} from "@/shared/ui-copy";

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
  approvalGate: LeadApprovalGate | null;
  approvalStatus: LeadApprovalStatus;
  approvalRequestedAt: string | null;
  approvalDecidedAt: string | null;
  paymentStatus: LeadPaymentStatus;
  paymentAmount: number | null;
  paymentReference: string | null;
  followUpAt: string | null;
  followUpCount: number;
  lastFollowUpAt: string | null;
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

const PAYMENT_FILTERS: readonly (LeadPaymentStatus | "ALL")[] = [
  "ALL",
  "pending",
  "paid",
  "failed",
  "not_requested",
];

type View = "stages" | "followups" | "payments";

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatAmount(value: number | null): string {
  return value == null ? "—" : `₹${value.toLocaleString("en-IN")}`;
}

const APPROVAL_BADGE_STYLES: Record<LeadApprovalStatus, string> = {
  none: "border-slate-200 bg-slate-50 text-slate-600",
  pending: "border-amber-200 bg-amber-50 text-amber-800",
  approved: "border-green-200 bg-green-50 text-green-700",
  rejected: "border-red-200 bg-red-50 text-red-700",
};

const PAYMENT_BADGE_STYLES: Record<LeadPaymentStatus, string> = {
  not_requested: "border-slate-200 bg-slate-50 text-slate-600",
  pending: "border-amber-200 bg-amber-50 text-amber-800",
  paid: "border-green-200 bg-green-50 text-green-700",
  failed: "border-red-200 bg-red-50 text-red-700",
  refunded: "border-slate-200 bg-slate-50 text-slate-700",
};

export function LeadsClient({
  initialLeads,
  canWrite,
}: {
  initialLeads: LeadItem[];
  canWrite: boolean;
}) {
  const [leads, setLeads] = useState<LeadItem[]>(initialLeads);
  const [view, setView] = useState<View>("stages");
  const [filter, setFilter] = useState<string>("ALL");
  const [paymentFilter, setPaymentFilter] = useState<LeadPaymentStatus | "ALL">(
    "ALL",
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [askFor, setAskFor] = useState<string | null>(null);
  const [askMessage, setAskMessage] = useState("");

  const visible =
    filter === "ALL" ? leads : leads.filter((l) => l.status === filter);

  const followUps = leads
    .filter(
      (l) =>
        l.status !== "Won" &&
        l.status !== "Lost" &&
        (l.status === "Follow-up" || l.followUpAt !== null),
    )
    .sort((a, b) => {
      if (!a.followUpAt) return 1;
      if (!b.followUpAt) return -1;
      return a.followUpAt.localeCompare(b.followUpAt);
    });

  const payments = leads.filter(
    (l) => paymentFilter === "ALL" || l.paymentStatus === paymentFilter,
  );

  function mergeLead(updated: LeadItem) {
    setLeads((prev) =>
      prev.map((l) => (l.id === updated.id ? { ...l, ...updated } : l)),
    );
  }

  async function handleStatusChange(id: string, status: LeadStatus) {
    setError(null);
    const res = await fetch(`/api/leads/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      const data = await res.json();
      mergeLead(data.lead);
    }
  }

  async function handleNotesSave(id: string, notes: string) {
    setError(null);
    const res = await fetch(`/api/leads/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes }),
    });
    if (res.ok) {
      const data = await res.json();
      mergeLead(data.lead);
    }
  }

  async function updatePayment(
    id: string,
    patch: Partial<{
      paymentStatus: LeadPaymentStatus;
      paymentAmount: number | null;
      paymentReference: string | null;
    }>,
  ) {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/leads/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error?.message ?? "Could not update payment status");
        return;
      }
      mergeLead(data.lead);
      setNotice("Payment status updated.");
    } catch {
      setError("Network error while updating payment status");
    } finally {
      setBusyId(null);
    }
  }

  async function runApprovalAction(
    lead: LeadItem,
    action: "request" | "approve" | "reject" | "ask_customer" | "follow_up",
    message?: string,
  ) {
    setBusyId(lead.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/leads/${lead.id}/approval`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, message }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error?.message ?? "Approval action failed");
        return;
      }
      if (data?.lead) mergeLead(data.lead);
      if (data?.delivery?.status === "failed") {
        setNotice(
          "Saved, but the customer message could not be delivered. Retry from the Inbox.",
        );
      } else if (data?.delivery) {
        setNotice("Customer notified and action logged.");
      } else {
        setNotice("Approval action saved.");
      }
      setAskFor(null);
      setAskMessage("");
    } catch {
      setError("Network error while updating the approval");
    } finally {
      setBusyId(null);
    }
  }

  async function markFollowUpDone(lead: LeadItem) {
    setBusyId(lead.id);
    setError(null);
    try {
      const res = await fetch(`/api/leads/${lead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ followUpAt: null }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error?.message ?? "Could not clear the follow-up");
        return;
      }
      mergeLead(data.lead);
      setNotice("Follow-up marked done.");
    } catch {
      setError("Network error while clearing the follow-up");
    } finally {
      setBusyId(null);
    }
  }

  function renderTabs() {
    const tabs: Array<{ id: View; label: string }> = [
      { id: "stages", label: "Customer stages" },
      { id: "followups", label: `Follow-ups (${followUps.length})` },
      { id: "payments", label: "Payment status" },
    ];

    return (
      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setView(tab.id);
              setError(null);
              setNotice(null);
            }}
            className={`min-h-10 inline-flex items-center rounded-t-md border-b-2 px-3.5 py-2 text-[1rem] font-medium transition-colors cursor-pointer ${
              view === tab.id
                ? "border-orange-600 text-slate-900"
                : "border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
    );
  }

  function renderApprovalSection(lead: LeadItem) {
    const isPending = lead.approvalStatus === "pending";
    return (
      <div className="rounded-md border border-slate-200 bg-slate-50/60 px-3.5 py-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-600">
              Approval
            </span>
            <span
              className={`rounded-full border px-2 py-0.5 text-xs font-medium ${APPROVAL_BADGE_STYLES[lead.approvalStatus]}`}
            >
              {APPROVAL_STATUS_LABELS[lead.approvalStatus] ?? lead.approvalStatus}
            </span>
            {lead.approvalGate && (
              <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-700">
                {APPROVAL_GATE_LABELS[lead.approvalGate] ?? lead.approvalGate}
              </span>
            )}
          </div>
          <span className="text-xs text-slate-500">
            {lead.approvalDecidedAt
              ? `Decided ${formatDate(lead.approvalDecidedAt)}`
              : lead.approvalRequestedAt
                ? `Requested ${formatDate(lead.approvalRequestedAt)}`
                : "No approval requested yet"}
          </span>
        </div>

        {canWrite && (
          <div className="flex flex-wrap items-center gap-2">
            {isPending ? (
              <>
                <button
                  type="button"
                  disabled={busyId === lead.id}
                  onClick={() => void runApprovalAction(lead, "approve")}
                  className="min-h-10 inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  <Check className="h-3.5 w-3.5" />
                  Approve &amp; send
                </button>
                <button
                  type="button"
                  disabled={busyId === lead.id}
                  onClick={() => {
                    setAskFor(askFor === lead.id ? null : lead.id);
                    setAskMessage("");
                    setError(null);
                  }}
                  className="min-h-10 inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:border-slate-400 disabled:opacity-50 cursor-pointer"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  Ask customer
                </button>
                <button
                  type="button"
                  disabled={busyId === lead.id}
                  onClick={() => void runApprovalAction(lead, "reject")}
                  className="min-h-10 inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-white px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                  Reject
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={busyId === lead.id || lead.status === "Won" || lead.status === "Lost"}
                onClick={() => void runApprovalAction(lead, "request")}
                className="min-h-10 inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:border-slate-400 disabled:opacity-50 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Send for approval
              </button>
            )}
          </div>
        )}

        {askFor === lead.id && (
          <div className="space-y-2">
            <textarea
              value={askMessage}
              onChange={(e) => setAskMessage(e.target.value)}
              rows={3}
              placeholder="Ask the customer for the missing details..."
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-orange-600"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busyId === lead.id}
                onClick={() =>
                  void runApprovalAction(
                    lead,
                    "ask_customer",
                    askMessage.trim() || undefined,
                  )
                }
                className="min-h-10 inline-flex items-center gap-1.5 rounded-md bg-orange-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-orange-700 disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                Send question
              </button>
              <button
                type="button"
                onClick={() => {
                  setAskFor(null);
                  setAskMessage("");
                }}
                className="min-h-10 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  function renderStages() {
    return (
      <>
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
              {st === "ALL" ? "All" : (LEAD_STATUS_LABELS[st] ?? st)}
            </button>
          ))}
        </div>

        {visible.length === 0 ? (
          <p className="text-sm text-slate-500 border-t border-slate-200 pt-6">
            No enquiries at this stage yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 border-t border-slate-200">
            {visible.map((lead) => (
              <article key={lead.id} className="py-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      {lead.serviceName ??
                        lead.requestedServiceText ??
                        "Test request"}
                    </h2>
                    <p className="text-xs text-slate-500">
                      {lead.contactName} · {lead.companyName} · via{" "}
                      {lead.sourceChannel.replace(/_/g, " ")}
                    </p>
                  </div>

                  {canWrite ? (
                    <select
                      value={lead.status}
                      onChange={(e) =>
                        void handleStatusChange(
                          lead.id,
                          e.target.value as LeadStatus,
                        )
                      }
                      className="min-h-10 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900"
                    >
                      {STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {LEAD_STATUS_LABELS[st] ?? st}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="text-xs font-semibold text-slate-700">
                      {LEAD_STATUS_LABELS[lead.status] ?? lead.status}
                    </span>
                  )}
                </div>

                {Object.keys(lead.intakeAnswers).length > 0 && (
                  <dl className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 text-xs">
                    {Object.entries(lead.intakeAnswers).map(([k, v]) => (
                      <div
                        key={k}
                        className="border-l-2 border-orange-500 pl-2.5 py-0.5"
                      >
                        <dt className="text-slate-600">
                          {formatFieldLabel(k)}
                        </dt>
                        <dd className="text-slate-900 font-medium">{v}</dd>
                      </div>
                    ))}
                  </dl>
                )}

                {renderApprovalSection(lead)}

                {canWrite && (
                  <div className="pt-1">
                    <input
                      defaultValue={lead.notes}
                      onBlur={(e) => {
                        if (e.target.value !== lead.notes) {
                          void handleNotesSave(lead.id, e.target.value);
                        }
                      }}
                      placeholder="Add a staff note (saved automatically)"
                      className="w-full min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-orange-600"
                    />
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </>
    );
  }

  function renderFollowUps() {
    return (
      <>
        <div className="flex items-center gap-2 text-sm text-slate-600 border-t border-slate-200 pt-6">
          <Clock className="h-4 w-4 text-orange-600" />
          <span>
            Quotes and enquiries that need a customer follow-up. Sending one
            schedules the next check-in in 3 days.
          </span>
        </div>

        {followUps.length === 0 ? (
          <p className="text-sm text-slate-500">
            No follow-ups scheduled yet. Send a quote or ask a customer for
            details to start one.
          </p>
        ) : (
          <div className="divide-y divide-slate-200">
            {followUps.map((lead) => (
              <article key={lead.id} className="py-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      {lead.contactName} · {lead.companyName}
                    </h2>
                    <p className="text-xs text-slate-500">
                      {lead.serviceName ??
                        lead.requestedServiceText ??
                        "Test request"}{" "}
                      · {LEAD_STATUS_LABELS[lead.status] ?? lead.status}
                    </p>
                  </div>
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">
                    Next: {formatDate(lead.followUpAt)}
                  </span>
                </div>

                <div className="flex flex-wrap gap-4 text-xs text-slate-600">
                  <span>Follow-ups sent: {lead.followUpCount}</span>
                  <span>Last sent: {formatDate(lead.lastFollowUpAt)}</span>
                  {lead.approvalGate && (
                    <span>
                      Approval:{" "}
                      {APPROVAL_GATE_LABELS[lead.approvalGate] ??
                        lead.approvalGate}
                    </span>
                  )}
                </div>

                {canWrite && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busyId === lead.id}
                      onClick={() => void runApprovalAction(lead, "follow_up")}
                      className="min-h-10 inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Send follow-up
                    </button>
                    <button
                      type="button"
                      disabled={busyId === lead.id}
                      onClick={() => void markFollowUpDone(lead)}
                      className="min-h-10 inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:border-slate-400 disabled:opacity-50 cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Mark done
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </>
    );
  }

  function renderPayments() {
    return (
      <>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-6">
          <div className="flex flex-wrap gap-2">
            {PAYMENT_FILTERS.map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setPaymentFilter(status)}
                className={`min-h-10 rounded-md px-3.5 py-2 text-xs font-medium cursor-pointer ${
                  paymentFilter === status
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 text-slate-700 hover:border-slate-400"
                }`}
              >
                {status === "ALL"
                  ? "All"
                  : (PAYMENT_STATUS_LABELS[status] ?? status)}
              </button>
            ))}
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
            <CreditCard className="h-4 w-4 text-orange-600" />
            Track payment status for each order.
          </span>
        </div>

        {payments.length === 0 ? (
          <p className="text-sm text-slate-500">
            No orders match this payment status.
          </p>
        ) : (
          <div className="divide-y divide-slate-200">
            {payments.map((lead) => (
              <article key={lead.id} className="py-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      {lead.contactName} · {lead.companyName}
                    </h2>
                    <p className="text-xs text-slate-500">
                      {lead.serviceName ??
                        lead.requestedServiceText ??
                        "Test request"}{" "}
                      · {LEAD_STATUS_LABELS[lead.status] ?? lead.status}
                    </p>
                  </div>
                  <span
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium ${PAYMENT_BADGE_STYLES[lead.paymentStatus]}`}
                  >
                    {PAYMENT_STATUS_LABELS[lead.paymentStatus] ??
                      lead.paymentStatus}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <span className="block text-slate-500">Amount</span>
                    <span className="text-sm font-semibold text-slate-900">
                      {formatAmount(lead.paymentAmount)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-slate-500">
                      Payment reference
                    </span>
                    <span className="text-sm text-slate-900">
                      {lead.paymentReference || "—"}
                    </span>
                  </div>
                  <div>
                    <span className="block text-slate-500">Order stage</span>
                    <span className="text-sm text-slate-900">
                      {LEAD_STATUS_LABELS[lead.status] ?? lead.status}
                    </span>
                  </div>
                </div>

                {canWrite && (
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="space-y-1 text-xs text-slate-600">
                      <span className="block font-medium">Status</span>
                      <select
                        value={lead.paymentStatus}
                        disabled={busyId === lead.id}
                        onChange={(e) =>
                          void updatePayment(lead.id, {
                            paymentStatus: e.target.value as LeadPaymentStatus,
                          })
                        }
                        className="min-h-10 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900"
                      >
                        {PAYMENT_FILTERS.filter((s) => s !== "ALL").map((s) => (
                          <option key={s} value={s}>
                            {PAYMENT_STATUS_LABELS[s] ?? s}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="space-y-1 text-xs text-slate-600">
                      <span className="block font-medium">Amount (₹)</span>
                      <input
                        key={`${lead.id}-${lead.paymentAmount ?? "none"}`}
                        type="number"
                        min={0}
                        defaultValue={lead.paymentAmount ?? ""}
                        disabled={busyId === lead.id}
                        onBlur={(e) => {
                          const raw = e.target.value.trim();
                          const value = raw === "" ? null : Number(raw);
                          if (
                            value !== null &&
                            (!Number.isInteger(value) || value < 0)
                          ) {
                            setError("Payment amount must be a whole number");
                            return;
                          }
                          if (value !== lead.paymentAmount) {
                            void updatePayment(lead.id, {
                              paymentAmount: value,
                            });
                          }
                        }}
                        placeholder="0"
                        className="w-28 min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-orange-600"
                      />
                    </label>

                    {lead.paymentStatus !== "paid" &&
                      lead.paymentStatus !== "refunded" && (
                        <button
                          type="button"
                          disabled={busyId === lead.id}
                          onClick={() =>
                            void updatePayment(lead.id, {
                              paymentStatus: "paid",
                            })
                          }
                          className="min-h-10 inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Mark paid
                        </button>
                      )}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight leading-tight text-slate-900">
          Orders
        </h1>
        <p className="text-sm text-slate-600 leading-6 max-w-2xl">
          Every enquiry captured by Enquiry AI, with the stage each customer is
          at — incomplete details, new enquiry, pending approval, order
          completed, lost, or not offered.
        </p>
      </div>

      {renderTabs()}

      {notice && (
        <p className="rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
          {notice}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {error}
        </p>
      )}

      {view === "stages" && renderStages()}
      {view === "followups" && renderFollowUps()}
      {view === "payments" && renderPayments()}
    </div>
  );
}
