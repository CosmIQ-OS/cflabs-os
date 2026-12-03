"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthAlert, AuthField, AuthShell } from "@/components/auth-shell";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setToken(params.get("token"));
    setReady(true);
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!token) {
      setError("This password reset link is invalid or has expired");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error?.message ?? "Could not reset your password");
        return;
      }
      router.push("/login?reset=1");
      router.refresh();
    } catch {
      setError("Network error while resetting your password");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Set a new password"
      description="Choose a new password for your CFLabs OS account. This will sign you out of any other active sessions."
      footer={
        <p>
          Back to{" "}
          <Link
            href="/login"
            className="font-medium text-orange-700 hover:text-orange-800"
          >
            sign in
          </Link>
        </p>
      }
    >
      {!ready ? null : !token ? (
        <div className="space-y-4">
          <AuthAlert>
            This password reset link is invalid or has expired.
          </AuthAlert>
          <Link
            href="/forgot-password"
            className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
          >
            Request a new link
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <AuthField
            id="password"
            type="password"
            label="New password"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={200}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            hint={<span className="text-xs text-slate-500">At least 8 characters</span>}
          />

          <AuthField
            id="confirmPassword"
            type="password"
            label="Confirm new password"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={200}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />

          {error && <AuthAlert>{error}</AuthAlert>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-11 rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            {submitting ? "Updating password..." : "Update password"}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
