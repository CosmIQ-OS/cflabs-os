"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { AuthAlert, AuthField, AuthShell } from "@/components/auth-shell";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error?.message ?? "Could not start password reset");
        return;
      }
      setSent(true);
      setResetToken(typeof data?.resetToken === "string" ? data.resetToken : null);
    } catch {
      setError("Network error while requesting a password reset");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Forgot your password?"
      description="Enter the work email linked to your account and we'll help you set a new password."
      footer={
        <div className="space-y-2">
          <p>
            Remembered your password?{" "}
            <Link
              href="/login"
              className="font-medium text-orange-700 hover:text-orange-800"
            >
              Sign in
            </Link>
          </p>
          <p>
            Need an account?{" "}
            <Link
              href="/signup"
              className="font-medium text-orange-700 hover:text-orange-800"
            >
              Create a lab account
            </Link>
          </p>
        </div>
      }
    >
      {sent ? (
        <div className="space-y-4">
          <AuthAlert kind="success">
            If an account exists for <span className="font-medium">{email}</span>,
            a password reset link has been created.
          </AuthAlert>

          {resetToken ? (
            <div className="space-y-2">
              <AuthAlert kind="info">
                This environment has no email delivery configured, so use the
                reset link below.
              </AuthAlert>
              <Link
                href={`/reset-password?token=${encodeURIComponent(resetToken)}`}
                className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
              >
                Open password reset link
              </Link>
            </div>
          ) : (
            <p className="text-sm text-slate-600 leading-6">
              Check your inbox for the reset link. It expires in 30 minutes.
            </p>
          )}

          <button
            type="button"
            onClick={() => {
              setSent(false);
              setResetToken(null);
            }}
            className="min-h-10 text-sm font-medium text-orange-700 hover:text-orange-800 cursor-pointer"
          >
            Use a different email
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <AuthField
            id="email"
            type="email"
            label="Work email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@yourlab.in"
          />

          {error && <AuthAlert>{error}</AuthAlert>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-11 rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            {submitting ? "Creating reset link..." : "Send reset link"}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
