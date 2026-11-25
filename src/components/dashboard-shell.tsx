"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  BarChart3,
  BookOpen,
  Building2,
  ClipboardList,
  Database,
  FlaskConical,
  Inbox,
  LayoutDashboard,
  LogOut,
  Megaphone,
  MessageSquareCode,
  Settings,
  Target,
  Users,
} from "lucide-react";
import type { UserRole } from "@/shared/scope";

export interface LabSummary {
  id: string;
  name: string;
  slug: string;
  timezone: string;
}

export interface ShellUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

interface DashboardShellProps {
  user: ShellUser;
  activeLab: LabSummary;
  accessibleLabs: LabSummary[];
  children: ReactNode;
}

const NAV_ITEMS = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/simulator", label: "Simulator", icon: MessageSquareCode },
  { href: "/inbox", label: "Inbox", icon: Inbox },
  { href: "/leads", label: "Leads", icon: Target },
  { href: "/customers", label: "Customers", icon: Users },
  { href: "/marketing", label: "Marketing", icon: Megaphone },
  { href: "/catalog", label: "Services", icon: FlaskConical },
  { href: "/knowledge-base", label: "Knowledge Base", icon: BookOpen },
  { href: "/sync", label: "Data Sync", icon: Database },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/audit", label: "Audit", icon: ClipboardList },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

export function DashboardShell({
  user,
  activeLab,
  accessibleLabs,
  children,
}: DashboardShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [selectedLabId, setSelectedLabId] = useState(activeLab.id);
  const [switching, setSwitching] = useState(false);

  async function handleLabSwitch(labId: string) {
    setSelectedLabId(labId);
    setSwitching(true);
    try {
      const res = await fetch("/api/auth/switch-lab", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ labId }),
      });
      if (res.ok) {
        router.refresh();
      }
    } finally {
      setSwitching(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <header className="border-b border-slate-200 px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-5">
          <div className="flex items-center gap-2.5">
            <Link href="/dashboard" className="text-base font-semibold tracking-tight text-slate-900">
              CFLabs OS
            </Link>
            <span className="text-slate-300">/</span>
            {user.role === "cosmiq_operator" && accessibleLabs.length > 1 ? (
              <label className="inline-flex items-center gap-1.5 text-sm text-slate-700">
                <Building2 className="h-4 w-4 text-orange-600" />
                <select
                  value={selectedLabId}
                  disabled={switching}
                  onChange={(e) => handleLabSwitch(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-sm font-medium text-slate-900"
                >
                  {accessibleLabs.map((lab) => (
                    <option key={lab.id} value={lab.id}>
                      {lab.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700">
                <Building2 className="h-4 w-4 text-orange-600" />
                {activeLab.name}
              </span>
            )}
          </div>

          <nav className="flex items-center gap-1" aria-label="Primary">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-sm transition-colors ${
                    active
                      ? "bg-slate-900 text-white font-medium"
                      : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className="text-sm font-medium text-slate-900">{user.name}</div>
            <div className="text-xs uppercase tracking-wider text-slate-500">
              {user.role.replace("_", " ")}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-slate-400 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-8">{children}</main>
    </div>
  );
}
