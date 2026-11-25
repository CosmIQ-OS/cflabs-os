"use client";

import { useState, type FormEvent } from "react";
import { CheckCircle2, Megaphone, RefreshCw, Send, ShieldCheck } from "lucide-react";

interface TemplateItem {
  id: string;
  channel: "whatsapp" | "email";
  name: string;
  subject: string | null;
  body: string;
  approvalStatus: "approved" | "pending" | "draft";
}

interface CampaignItem {
  id: string;
  templateName: string;
  name: string;
  channel: "whatsapp" | "email";
  status: string;
  optedInCount: number;
  excludedOptOutCount: number;
  createdAt: string;
}

interface RecipientItem {
  id: string;
  contactName: string;
  companyName: string;
  address: string | null;
  deliveryStatus: string;
  errorMessage: string | null;
}

interface AudiencePreview {
  optedInCount: number;
  excludedOptOutCount: number;
  excludedMissingAddressCount: number;
  sampleRecipients: Array<{ contactName: string; companyName: string }>;
}

export function MarketingClient({
  initialTemplates,
  initialCampaigns,
  canWrite,
}: {
  initialTemplates: TemplateItem[];
  initialCampaigns: CampaignItem[];
  canWrite: boolean;
}) {
  const [templates] = useState<TemplateItem[]>(initialTemplates);
  const [campaigns, setCampaigns] = useState<CampaignItem[]>(initialCampaigns);
  const [campaignName, setCampaignName] = useState("");
  const [templateId, setTemplateId] = useState(initialTemplates[0]?.id ?? "");
  const [tagFilter, setTagFilter] = useState("");
  const [customNote, setCustomNote] = useState("");
  const [preview, setPreview] = useState<AudiencePreview | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>("");
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  const [recipients, setRecipients] = useState<RecipientItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const selectedTemplate = templates.find((t) => t.id === templateId) ?? null;

  async function handlePreview(e: FormEvent) {
    e.preventDefault();
    if (!selectedTemplate) return;
    setError(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const res = await fetch("/api/marketing/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: selectedTemplate.channel,
          tag: tagFilter.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Could not preview audience");
        return;
      }
      setPreview(data.preview);
      setIdempotencyKey(`cmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmLaunch() {
    if (!selectedTemplate || !preview || !idempotencyKey) return;
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/marketing/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: campaignName.trim() || `${selectedTemplate.name} Broadcast`,
          templateId: selectedTemplate.id,
          customContent: customNote.trim() ? { custom_note: customNote.trim() } : {},
          audienceFilter: tagFilter.trim() ? { tag: tagFilter.trim() } : {},
          idempotencyKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Campaign launch failed");
        return;
      }
      setCampaigns((prev) =>
        data.deduplicated ? prev : [data.campaign, ...prev],
      );
      setSuccessMsg(
        `Campaign launched: ${data.sentCount} sent, ${data.failedCount} failed (${data.campaign.excludedOptOutCount} opted-out contacts excluded).`,
      );
      setPreview(null);
      setCampaignName("");
      setCustomNote("");
    } finally {
      setBusy(false);
    }
  }

  async function openDeliveryReport(campaignId: string) {
    setSelectedCampaignId(campaignId);
    const res = await fetch(`/api/marketing/campaigns/${campaignId}/recipients`);
    if (res.ok) {
      const data = await res.json();
      setRecipients(data.recipients ?? []);
    }
  }

  async function handleRetryRecipient(recipientId: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/marketing/recipients/${recipientId}/retry`, {
        method: "POST",
      });
      if (res.ok) {
        const data = await res.json();
        setRecipients((prev) =>
          prev.map((r) => (r.id === recipientId ? data.recipient : r)),
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight leading-tight text-slate-900">
          Marketing AI
        </h1>
        <p className="text-sm text-slate-600 leading-6 max-w-2xl">
          Broadcast Meta-approved WhatsApp templates and Brevo email campaigns strictly to opted-in Contacts.
        </p>
      </div>

      {error && (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      )}
      {successMsg && (
        <p className="text-sm text-emerald-700 font-medium inline-flex items-center gap-1.5">
          <CheckCircle2 className="h-4 w-4" />
          {successMsg}
        </p>
      )}

      {canWrite && (
        <section className="border-y border-slate-200 py-6 space-y-5">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <Megaphone className="h-4 w-4 text-orange-600" />
            Launch Campaign
          </h2>

          <form onSubmit={handlePreview} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="space-y-1.5 text-sm">
              <span className="font-medium text-slate-700">Campaign Name</span>
              <input
                required
                value={campaignName}
                onChange={(e) => setCampaignName(e.target.value)}
                placeholder="e.g., November EU Spice Harvest Alert"
                className="w-full min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>

            <label className="space-y-1.5 text-sm">
              <span className="font-medium text-slate-700">Template</span>
              <select
                value={templateId}
                onChange={(e) => {
                  setTemplateId(e.target.value);
                  setPreview(null);
                }}
                className="w-full min-h-10 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    [{t.channel.toUpperCase()}] {t.name} ({t.approvalStatus})
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1.5 text-sm">
              <span className="font-medium text-slate-700">
                Audience Tag Filter (optional)
              </span>
              <input
                value={tagFilter}
                onChange={(e) => {
                  setTagFilter(e.target.value);
                  setPreview(null);
                }}
                placeholder="e.g., spice_export (leave blank for all opted-in)"
                className="w-full min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>

            <label className="space-y-1.5 text-sm">
              <span className="font-medium text-slate-700">
                Custom Campaign Note ({"{{custom_note}}"})
              </span>
              <input
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
                placeholder="Priority 72-hour EU MRL slots available this week."
                className="w-full min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>

            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={busy || !selectedTemplate}
                className="min-h-10 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                Preview Opted-In Audience
              </button>
            </div>
          </form>

          {preview && (
            <div className="border-l-4 border-orange-600 pl-4 py-2 space-y-3 bg-orange-50/40">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <ShieldCheck className="h-4 w-4 text-orange-600" />
                Pre-Send Consent Confirmation
              </div>
              <p className="text-sm text-slate-700">
                Ready to send to <strong>{preview.optedInCount} opted-in Contact(s)</strong>.{" "}
                <strong>{preview.excludedOptOutCount}</strong> opted-out / unconfirmed Contact(s) automatically excluded.
              </p>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={busy || preview.optedInCount === 0}
                  onClick={() => void handleConfirmLaunch()}
                  className="inline-flex items-center gap-1.5 rounded bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50 cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  Confirm &amp; Launch Broadcast
                </button>
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      <section className="space-y-4">
        <h2 className="text-base font-semibold text-slate-900">
          Campaign History &amp; Delivery Reports
        </h2>
        {campaigns.length === 0 ? (
          <p className="text-sm text-slate-500">No campaigns launched yet.</p>
        ) : (
          <div className="divide-y divide-slate-200 border-t border-slate-200">
            {campaigns.map((cmp) => (
              <div key={cmp.id} className="py-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-sm text-slate-900">
                      {cmp.name}
                    </div>
                    <div className="text-xs text-slate-500">
                      {cmp.channel.toUpperCase()} · {cmp.templateName} ·{" "}
                      <strong>{cmp.optedInCount}</strong> targeted ·{" "}
                      <strong>{cmp.excludedOptOutCount}</strong> excluded
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs uppercase font-semibold text-slate-700">
                      {cmp.status}
                    </span>
                    <button
                      type="button"
                      onClick={() => void openDeliveryReport(cmp.id)}
                      className="text-xs font-medium text-orange-600 hover:underline cursor-pointer"
                    >
                      View Recipients
                    </button>
                  </div>
                </div>

                {selectedCampaignId === cmp.id && recipients.length > 0 && (
                  <div className="border-t border-slate-100 pt-2 space-y-1.5 text-xs">
                    {recipients.map((r) => (
                      <div key={r.id} className="flex items-center justify-between gap-2">
                        <span>
                          <strong>{r.contactName}</strong> ({r.companyName}) — {r.address}
                        </span>
                        <span className="flex items-center gap-2">
                          <span className="uppercase font-medium text-slate-600">
                            {r.deliveryStatus}
                          </span>
                          {r.deliveryStatus === "failed" && canWrite && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRetryRecipient(r.id)}
                              className="inline-flex items-center gap-1 text-red-600 hover:underline cursor-pointer"
                            >
                              <RefreshCw className="h-3 w-3" />
                              Retry
                            </button>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
