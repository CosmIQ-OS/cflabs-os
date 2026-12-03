"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthAlert, AuthField, AuthShell } from "@/components/auth-shell";

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [labName, setLabName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, labName, email, password }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error?.message ?? "Could not create your account");
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("Network error while creating your account");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Create your lab account"
      description="Set up a new CFLabs OS workspace for your food testing laboratory."
      footer={
        <p>
          Already have an account?{" "}
          <Link
            href="/login"
            className="font-medium text-orange-700 hover:text-orange-800"
          >
            Sign in
          </Link>
        </p>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <AuthField
          id="name"
          type="text"
          label="Your name"
          autoComplete="name"
          required
          minLength={2}
          maxLength={120}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ananya Nair"
        />

        <AuthField
          id="labName"
          type="text"
          label="Laboratory name"
          autoComplete="organization"
          required
          minLength={2}
          maxLength={120}
          value={labName}
          onChange={(e) => setLabName(e.target.value)}
          placeholder="Malabar Spice Analytical Labs"
        />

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

        <AuthField
          id="password"
          type="password"
          label="Password"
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
          label="Confirm password"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={200}
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
        />

        <AuthAlert kind="info">
          You will be set up as the Lab Admin for this new workspace.
        </AuthAlert>

        {error && <AuthAlert>{error}</AuthAlert>}

        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-11 rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
        >
          {submitting ? "Creating account..." : "Create account"}
        </button>
      </form>
    </AuthShell>
  );
}
