"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthAlert, AuthField, AuthShell } from "@/components/auth-shell";

const DEMO_ACCOUNTS = [
  { label: "CosmIQ Operator", email: "operator@cosmiq.os" },
  { label: "Lab Admin (Malabar)", email: "admin@malabarlabs.in" },
  { label: "Sales Staff", email: "sales@malabarlabs.in" },
  { label: "Marketing Staff", email: "marketing@malabarlabs.in" },
] as const;

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("admin@malabarlabs.in");
  const [password, setPassword] = useState("demo12345");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("reset") === "1") {
      setNotice("Your password has been updated. Sign in with your new password.");
    } else if (params.get("registered") === "1") {
      setNotice("Your lab workspace is ready. Sign in to continue.");
    }
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error?.message ?? "Sign in failed");
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("Network error while signing in");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Sign in to CFLabs OS"
      description="Access your food testing laboratory enquiry, lead, and marketing workspace."
      footer={
        <p>
          New to CFLabs OS?{" "}
          <Link
            href="/signup"
            className="font-medium text-orange-700 hover:text-orange-800"
          >
            Create a lab account
          </Link>
        </p>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <AuthField
          id="email"
          type="email"
          label="Work email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="admin@malabarlabs.in"
        />

        <AuthField
          id="password"
          type="password"
          label="Password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint={
            <Link
              href="/forgot-password"
              className="text-xs font-medium text-orange-700 hover:text-orange-800"
            >
              Forgot password?
            </Link>
          }
        />

        {notice && <AuthAlert kind="success">{notice}</AuthAlert>}
        {error && <AuthAlert>{error}</AuthAlert>}

        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-11 rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
        >
          {submitting ? "Signing in..." : "Sign in"}
        </button>
      </form>

      <div className="border-t border-slate-200 pt-6 space-y-3">
        <p className="text-xs font-medium text-slate-600">
          Demo accounts (password: <code className="text-slate-900">demo12345</code>)
        </p>
        <div className="flex flex-wrap gap-2">
          {DEMO_ACCOUNTS.map((acc) => (
            <button
              key={acc.email}
              type="button"
              onClick={() => {
                setEmail(acc.email);
                setPassword("demo12345");
              }}
              className="min-h-10 rounded-md border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:border-orange-500 hover:text-orange-700 cursor-pointer"
            >
              {acc.label}
            </button>
          ))}
        </div>
      </div>
    </AuthShell>
  );
}
