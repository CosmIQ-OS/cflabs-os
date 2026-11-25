"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Plus, ShieldCheck } from "lucide-react";
import {
  DashboardShell,
  type LabSummary,
  type ShellUser,
} from "@/components/dashboard-shell";

interface DashboardClientProps {
  user: ShellUser;
  activeLab: LabSummary;
  accessibleLabs: LabSummary[];
}

export function DashboardClient({
  user,
  activeLab,
  accessibleLabs,
}: DashboardClientProps) {
  const router = useRouter();
  const [newLabName, setNewLabName] = useState("");
  const [newLabSlug, setNewLabSlug] = useState("");
  const [provisionMsg, setProvisionMsg] = useState<string | null>(null);
  const [provisionErr, setProvisionErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleProvisionLab(e: FormEvent) {
    e.preventDefault();
    setProvisionErr(null);
    setProvisionMsg(null);
    setBusy(true);
    try {
      const res = await fetch("/api/operator/labs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newLabName,
          slug: newLabSlug,
          timezone: "Asia/Kolkata",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setProvisionErr(data?.error?.message ?? "Could not provision Lab");
        return;
      }
      setProvisionMsg(`Provisioned Lab '${data.lab.name}' (${data.lab.slug}).`);
      setNewLabName("");
      setNewLabSlug("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <DashboardShell
      user={user}
      activeLab={activeLab}
      accessibleLabs={accessibleLabs}
    >
      <div className="space-y-8">
        <section className="space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            DB Pricing Firewall active · Lab RLS enforced
          </div>
          <h1 className="text-2xl font-semibold tracking-tight leading-tight text-slate-900">
            {activeLab.name}
          </h1>
          <p className="text-sm text-slate-600 leading-6 max-w-2xl">
            Signed in as <strong className="text-slate-900">{user.email}</strong> ({user.role.replace("_", " ")}) in timezone{" "}
            <code className="text-slate-800">{activeLab.timezone}</code>.
          </p>
        </section>

        <section className="border-t border-slate-200 pt-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">
            Base Plan v1 Modules
          </h2>
          <ol className="divide-y divide-slate-100 text-sm">
            <li className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <span className="font-medium text-slate-900">
                1. Identity, Multi-Lab RLS &amp; Pricing Firewall
              </span>
              <span className="text-emerald-700 font-medium text-xs">Active</span>
            </li>
            <li className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <span className="font-medium text-slate-900">
                2. Service Catalog &amp; Knowledge Base
              </span>
              <span className="flex flex-wrap items-center gap-3">
                <Link href="/catalog" className="min-h-10 inline-flex items-center text-orange-700 hover:underline font-medium">
                  Services
                </Link>
                <Link href="/knowledge-base" className="min-h-10 inline-flex items-center text-orange-700 hover:underline font-medium">
                  Knowledge Base
                </Link>
              </span>
            </li>
            <li className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <span className="font-medium text-slate-900">
                3. Web Chat Simulator → Grounded Enquiry AI → Progressive Leads
              </span>
              <Link href="/simulator" className="min-h-10 inline-flex items-center text-orange-700 hover:underline font-medium">
                Open Simulator
              </Link>
            </li>
            <li className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <span className="font-medium text-slate-900">
                4. Inbox, Human Takeover &amp; Leads Pipeline
              </span>
              <span className="flex flex-wrap items-center gap-3">
                <Link href="/inbox" className="min-h-10 inline-flex items-center text-orange-700 hover:underline font-medium">
                  Inbox
                </Link>
                <Link href="/leads" className="min-h-10 inline-flex items-center text-orange-700 hover:underline font-medium">
                  Leads
                </Link>
                <Link href="/customers" className="min-h-10 inline-flex items-center text-orange-700 hover:underline font-medium">
                  Customers
                </Link>
              </span>
            </li>
            <li className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <span className="font-medium text-slate-900">
                5. Live WhatsApp Cloud API &amp; Brevo Email
              </span>
              <Link href="/settings" className="min-h-10 inline-flex items-center text-orange-700 hover:underline font-medium">
                Configure Credentials
              </Link>
            </li>
            <li className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <span className="font-medium text-slate-900">
                6. Marketing AI &amp; Durable Campaigns
              </span>
              <Link href="/marketing" className="min-h-10 inline-flex items-center text-orange-700 hover:underline font-medium">
                Open Marketing
              </Link>
            </li>
            <li className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <span className="font-medium text-slate-900">
                7. Data Sync (CSV/Excel + Pluggable Read-Only AWS Port)
              </span>
              <Link href="/sync" className="min-h-10 inline-flex items-center text-orange-700 hover:underline font-medium">
                Open Data Sync
              </Link>
            </li>
            <li className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <span className="font-medium text-slate-900">
                8. Observability — Lab Analytics &amp; Audit Log
              </span>
              <span className="flex flex-wrap items-center gap-3">
                <Link href="/analytics" className="min-h-10 inline-flex items-center text-orange-700 hover:underline font-medium">
                  Analytics
                </Link>
                <Link href="/audit" className="min-h-10 inline-flex items-center text-orange-700 hover:underline font-medium">
                  Audit Log
                </Link>
              </span>
            </li>
          </ol>
        </section>

        {user.role === "cosmiq_operator" && (
          <section className="border-t border-slate-200 pt-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">
              Provision New Lab
            </h2>
            <form
              onSubmit={handleProvisionLab}
              className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
            >
              <label className="space-y-1.5 text-sm">
                <span className="font-medium text-slate-700">Lab Name</span>
                <input
                  required
                  value={newLabName}
                  onChange={(e) => setNewLabName(e.target.value)}
                  placeholder="e.g., Trivandrum Food Testing Lab"
                  className="w-full min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="font-medium text-slate-700">URL Slug</span>
                <input
                  required
                  value={newLabSlug}
                  onChange={(e) => setNewLabSlug(e.target.value)}
                  placeholder="trivandrum-food-lab"
                  className="w-full min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </label>
              <button
                type="submit"
                disabled={busy}
                className="min-h-10 inline-flex items-center justify-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Provision Lab
              </button>
            </form>
            {provisionMsg && (
              <p className="text-sm text-emerald-700 font-medium">{provisionMsg}</p>
            )}
            {provisionErr && (
              <p className="text-sm text-red-600">{provisionErr}</p>
            )}
          </section>
        )}
      </div>
    </DashboardShell>
  );
}
