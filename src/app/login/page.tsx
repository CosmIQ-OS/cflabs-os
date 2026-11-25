"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";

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
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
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
    <main className="min-h-screen flex items-center justify-center px-4 py-12 bg-white">
      <div className="w-full max-w-md space-y-8">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-orange-600">
            <ShieldCheck className="h-4 w-4" />
            CosmIQ OS · Base Plan
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-900">
            CFLabs OS
          </h1>
          <p className="text-sm text-slate-600">
            Sign in to your food testing laboratory workspace.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="email" className="block text-sm font-medium text-slate-700">
              Work email
            </label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-orange-600 focus:outline-none"
              placeholder="admin@malabarlabs.in"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="password" className="block text-sm font-medium text-slate-700">
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-orange-600 focus:outline-none"
            />
          </div>

          {error && (
            <p className="text-sm text-red-600" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            {submitting ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <div className="border-t border-slate-200 pt-5 space-y-2">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Demo roles (password: demo12345)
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
                className="rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:border-orange-500 hover:text-orange-700 cursor-pointer"
              >
                {acc.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
