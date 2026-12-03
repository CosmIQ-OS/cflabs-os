"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  BarChart3,
  BookOpen,
  Building2,
  FlaskConical,
  Inbox,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  MessageSquareCode,
  Settings,
  Target,
  Users,
  X,
} from "lucide-react";
import type { UserRole } from "@/shared/scope";
import { ROLE_LABELS } from "@/shared/ui-copy";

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

const NAV_GROUPS = [
  {
    label: "Daily work",
    items: [
      { href: "/dashboard", label: "Home", icon: LayoutDashboard, match: ["/dashboard"] },
      { href: "/leads", label: "Orders", icon: Target, match: ["/leads"] },
      { href: "/inbox", label: "Messages", icon: Inbox, match: ["/inbox"] },
      { href: "/customers", label: "Customers", icon: Users, match: ["/customers"] },
      { href: "/marketing", label: "Campaigns", icon: Megaphone, match: ["/marketing"] },
      {
        href: "/analytics",
        label: "Reports",
        icon: BarChart3,
        match: ["/analytics", "/audit"],
      },
    ],
  },
  {
    label: "Lab information",
    items: [
      { href: "/catalog", label: "Services", icon: FlaskConical, match: ["/catalog"] },
      {
        href: "/knowledge-base",
        label: "Internal documents",
        icon: BookOpen,
        match: ["/knowledge-base"],
      },
    ],
  },
  {
    label: "Manage",
    items: [
      {
        href: "/settings",
        label: "Settings",
        icon: Settings,
        match: ["/settings", "/sync"],
      },
    ],
  },
  {
    label: "Tools",
    items: [
      {
        href: "/simulator",
        label: "Web Chat Simulator",
        icon: MessageSquareCode,
        match: ["/simulator"],
      },
    ],
  },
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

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

  function renderNavLinks(onNavigate?: () => void) {
    return (
      <nav className="flex flex-col gap-5" aria-label="Primary">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="space-y-1">
            <div className="px-3 text-xs font-medium text-slate-500">
              {group.label}
            </div>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = item.match.some((path) => pathname === path);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={`min-h-11 inline-flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-[1rem] transition-colors ${
                    active
                      ? "bg-slate-900 text-white font-medium"
                      : "text-slate-700 hover:text-slate-900 hover:bg-slate-100"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
    );
  }

  return (
    <div className="min-h-screen bg-white text-slate-900 lg:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-60 lg:shrink-0 lg:flex-col border-r border-slate-200 bg-slate-50/60">
        <div className="h-14 px-5 flex items-center border-b border-slate-200">
          <Link
            href="/dashboard"
            className="min-h-10 inline-flex items-center text-base font-semibold tracking-tight text-slate-900"
          >
            CFLabs OS
          </Link>
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-4">
          {renderNavLinks()}
        </div>
        <div className="border-t border-slate-200 p-4 space-y-3">
          <div className="min-w-0">
            <div className="text-sm font-medium text-slate-900 truncate">
              {user.name}
            </div>
            <div className="text-xs text-slate-600 capitalize">
              {ROLE_LABELS[user.role] ?? user.role}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-10 inline-flex items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:border-slate-400 hover:text-slate-900 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Right Column: Compact Top Bar + Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3 bg-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              className="lg:hidden min-h-10 min-w-10 inline-flex items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" />
              ) : (
                <Menu className="h-5 w-5" />
              )}
            </button>

            <Building2 className="h-4 w-4 text-orange-600 shrink-0" />
            {user.role === "cosmiq_operator" && accessibleLabs.length > 1 ? (
              <select
                aria-label="Active Lab"
                value={selectedLabId}
                disabled={switching}
                onChange={(e) => handleLabSwitch(e.target.value)}
                className="min-h-10 flex-1 min-w-0 w-full sm:w-auto sm:max-w-xs truncate rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-900"
              >
                {accessibleLabs.map((lab) => (
                  <option key={lab.id} value={lab.id}>
                    {lab.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-sm font-medium text-slate-800 truncate">
                {activeLab.name}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline text-xs text-slate-600">
              {activeLab.timezone}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="lg:hidden min-h-10 inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:border-slate-400 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </header>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-b border-slate-200 bg-slate-50 px-4 py-4 space-y-3">
            <div className="pb-2 border-b border-slate-200">
              <div className="text-sm font-semibold text-slate-900">{user.name}</div>
              <div className="text-xs text-slate-600 capitalize">
                {ROLE_LABELS[user.role] ?? user.role}
              </div>
            </div>
            {renderNavLinks(() => setMobileMenuOpen(false))}
          </div>
        )}

        <main className="w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
