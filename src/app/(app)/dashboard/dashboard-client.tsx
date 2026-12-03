"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  BarChart3,
  BookOpen,
  FlaskConical,
  Inbox,
  Megaphone,
  MessageSquareCode,
  Plus,
  Settings,
  Target,
} from "lucide-react";
import type { LabSummary, ShellUser } from "@/components/dashboard-shell";
import { ROLE_LABELS } from "@/shared/ui-copy";

interface DashboardClientProps {
  user: ShellUser;
  activeLab: LabSummary;
}

const QUICK_ACTIONS = [
  {
    href: "/leads",
    label: "Orders",
    description: "See the stage of every customer at a glance.",
    icon: Target,
  },
  {
    href: "/inbox",
    label: "Messages",
    description: "Read and reply to customer conversations.",
    icon: Inbox,
  },
  {
    href: "/catalog",
    label: "Services",
    description: "Manage the tests you offer and the questions we ask.",
    icon: FlaskConical,
  },
  {
    href: "/knowledge-base",
    label: "Internal documents",
    description: "Keep approved answers and lab documents in one place.",
    icon: BookOpen,
  },
  {
    href: "/marketing",
    label: "Campaigns",
    description: "Send updates to customers who agreed to hear from you.",
    icon: Megaphone,
  },
  {
    href: "/analytics",
    label: "Reports",
    description: "See conversation, enquiry and campaign totals.",
    icon: BarChart3,
  },
  {
    href: "/settings",
    label: "Settings",
    description: "Connect WhatsApp and email, or import data.",
    icon: Settings,
  },
  {
    href: "/simulator",
    label: "Web Chat Simulator",
    description: "Try the AI assistant as if you were a customer.",
    icon: MessageSquareCode,
  },
] as const;

export function DashboardClient({ user, activeLab }: DashboardClientProps) {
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
        setProvisionErr(data?.error?.message ?? "Could not add the lab");
        return;
      }
      setProvisionMsg(`Added ${data.lab.name}.`);
      setNewLabName("");
      setNewLabSlug("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-10">
      <section className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight leading-tight text-slate-900">
          Home
        </h1>
        <p className="text-sm text-slate-600 leading-6 max-w-2xl">
          You are working in <strong className="text-slate-900">{activeLab.name}</strong>{" "}
          as {ROLE_LABELS[user.role] ?? user.role}. Choose where you want to go.
        </p>
        <p className="text-xs text-slate-500">
          Signed in as {user.email} · Time zone {activeLab.timezone}
        </p>
      </section>

      <section className="border-t border-slate-200 pt-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">What do you want to do?</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {QUICK_ACTIONS.map((action) => {
            const Icon = action.icon;
            return (
              <Link
                key={action.href}
                href={action.href}
                className="min-h-11 rounded-lg border border-slate-200 p-4 hover:border-slate-400 hover:bg-slate-50 transition-colors"
              >
                <div className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Icon className="h-4 w-4 text-orange-600 shrink-0" />
                  {action.label}
                </div>
                <p className="text-xs text-slate-600 mt-1 leading-5">
                  {action.description}
                </p>
              </Link>
            );
          })}
        </div>
      </section>

      {user.role === "cosmiq_operator" && (
        <section className="border-t border-slate-200 pt-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Add a new lab</h2>
            <p className="text-sm text-slate-600 mt-1">
              Create a separate workspace for another lab.
            </p>
          </div>
          <form
            onSubmit={handleProvisionLab}
            className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
          >
            <label className="space-y-1.5 text-sm">
              <span className="font-medium text-slate-700">Lab name</span>
              <input
                required
                value={newLabName}
                onChange={(e) => setNewLabName(e.target.value)}
                placeholder="e.g., Trivandrum Food Testing Lab"
                className="w-full min-h-11 rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="font-medium text-slate-700">Short link name</span>
              <input
                required
                value={newLabSlug}
                onChange={(e) => setNewLabSlug(e.target.value)}
                placeholder="trivandrum-food-lab"
                className="w-full min-h-11 rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              <span className="block text-xs text-slate-500">
                Used in web addresses. Lowercase letters, numbers and dashes only.
              </span>
            </label>
            <button
              type="submit"
              disabled={busy}
              className="min-h-11 inline-flex items-center justify-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              {busy ? "Adding..." : "Add lab"}
            </button>
          </form>
          {provisionMsg && (
            <p className="text-sm text-emerald-700 font-medium">{provisionMsg}</p>
          )}
          {provisionErr && <p className="text-sm text-red-600">{provisionErr}</p>}
        </section>
      )}
    </div>
  );
}
