"use client";

import { useState, type FormEvent } from "react";
import { CheckCircle2, Lock } from "lucide-react";
import type { MaskedCredentialStatus } from "@/modules/identity/credentials";
import { TabNav } from "@/components/tab-nav";

interface SettingsClientProps {
  labSlug: string;
  initialStatus: MaskedCredentialStatus;
}

export function SettingsClient({
  labSlug,
  initialStatus,
}: SettingsClientProps) {
  const [status, setStatus] = useState(initialStatus);
  const [waPhoneNumberId, setWaPhoneNumberId] = useState(
    initialStatus.metaWhatsapp.phoneNumberId ?? "",
  );
  const [waWabaId, setWaWabaId] = useState(
    initialStatus.metaWhatsapp.wabaId ?? "",
  );
  const [waAccessToken, setWaAccessToken] = useState("");
  const [waAppSecret, setWaAppSecret] = useState("");
  const [waVerifyToken, setWaVerifyToken] = useState("");

  const [brevoApiKey, setBrevoApiKey] = useState("");
  const [brevoSenderEmail, setBrevoSenderEmail] = useState(
    initialStatus.brevo.senderEmail ?? "",
  );
  const [brevoSenderName, setBrevoSenderName] = useState(
    initialStatus.brevo.senderName ?? "",
  );
  const [brevoWebhookSecret, setBrevoWebhookSecret] = useState("");

  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function saveProvider(
    e: FormEvent,
    provider: "meta_whatsapp" | "brevo",
    config: Record<string, string>,
  ) {
    e.preventDefault();
    setMessage(null);
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/settings/credentials", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, config }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to save credentials");
        return;
      }

      const refresh = await fetch("/api/settings/credentials");
      if (refresh.ok) {
        const refreshed = await refresh.json();
        setStatus(refreshed.status);
      }
      setMessage(
        provider === "meta_whatsapp"
          ? "Meta WhatsApp Cloud API credentials encrypted and saved."
          : "Brevo Email credentials encrypted and saved.",
      );
      setWaAccessToken("");
      setWaAppSecret("");
      setBrevoApiKey("");
      setBrevoWebhookSecret("");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight leading-tight text-slate-900">
          Settings
        </h1>
        <p className="text-sm text-slate-600 leading-6 max-w-2xl">
          Connect your own WhatsApp and email accounts so message costs are billed
          directly to your lab. Saved details are encrypted.
        </p>
      </div>

      <TabNav
        activeHref="/settings"
        items={[
          { href: "/settings", label: "Connections" },
          { href: "/sync", label: "Import" },
        ]}
      />

      {message && (
        <p className="text-sm text-emerald-700 font-medium">{message}</p>
      )}
      {error && (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 border-t border-slate-200 pt-6">
        {/* Meta WhatsApp Cloud API */}
        <form
          onSubmit={(e) =>
            void saveProvider(e, "meta_whatsapp", {
              phoneNumberId: waPhoneNumberId,
              wabaId: waWabaId,
              accessToken: waAccessToken,
              appSecret: waAppSecret,
              verifyToken: waVerifyToken,
            })
          }
          className="space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              WhatsApp
            </h2>
            {status.metaWhatsapp.configured && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Connected
              </span>
            )}
          </div>

          <div className="text-xs text-slate-500">
            Connection address (advanced):{" "}
            <code className="text-slate-800">
              /api/webhooks/whatsapp/{labSlug}
            </code>
          </div>

          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">Phone number ID</span>
            <input
              required
              value={waPhoneNumberId}
              onChange={(e) => setWaPhoneNumberId(e.target.value)}
              className="w-full min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">WhatsApp Business Account ID (optional)</span>
            <input
              value={waWabaId}
              onChange={(e) => setWaWabaId(e.target.value)}
              className="w-full min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">Access token</span>
            <input
              required
              type="password"
              value={waAccessToken}
              onChange={(e) => setWaAccessToken(e.target.value)}
              placeholder="EAAG..."
              className="w-full min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">App secret (advanced)</span>
            <input
              required
              type="password"
              value={waAppSecret}
              onChange={(e) => setWaAppSecret(e.target.value)}
              className="w-full min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">Verify token</span>
            <input
              required
              value={waVerifyToken}
              onChange={(e) => setWaVerifyToken(e.target.value)}
              placeholder="cflabs-verify-token"
              className="w-full min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>

          <button
            type="submit"
            disabled={saving}
            className="min-h-10 inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            <Lock className="h-3.5 w-3.5" />
            Save WhatsApp settings
          </button>
        </form>

        {/* Brevo Email */}
        <form
          onSubmit={(e) =>
            void saveProvider(e, "brevo", {
              apiKey: brevoApiKey,
              senderEmail: brevoSenderEmail,
              senderName: brevoSenderName,
              inboundWebhookSecret: brevoWebhookSecret,
            })
          }
          className="space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Email
            </h2>
            {status.brevo.configured && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Connected
              </span>
            )}
          </div>

          <div className="text-xs text-slate-500">
            Incoming email address (advanced):{" "}
            <code className="text-slate-800">
              /api/webhooks/brevo/inbound/{labSlug}
            </code>
          </div>

          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">API key</span>
            <input
              required
              type="password"
              value={brevoApiKey}
              onChange={(e) => setBrevoApiKey(e.target.value)}
              placeholder="xkeysib-..."
              className="w-full min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">Sender email</span>
            <input
              required
              type="email"
              value={brevoSenderEmail}
              onChange={(e) => setBrevoSenderEmail(e.target.value)}
              placeholder="enquiries@malabarlabs.in"
              className="w-full min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">Sender name</span>
            <input
              required
              value={brevoSenderName}
              onChange={(e) => setBrevoSenderName(e.target.value)}
              placeholder="Malabar Spice Analytical Labs"
              className="w-full min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">Incoming email secret (advanced)</span>
            <input
              required
              type="password"
              value={brevoWebhookSecret}
              onChange={(e) => setBrevoWebhookSecret(e.target.value)}
              className="w-full min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>

          <button
            type="submit"
            disabled={saving}
            className="min-h-10 inline-flex items-center gap-1.5 rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50 cursor-pointer"
          >
            <Lock className="h-3.5 w-3.5" />
            Save email settings
          </button>
        </form>
      </div>
    </div>
  );
}
