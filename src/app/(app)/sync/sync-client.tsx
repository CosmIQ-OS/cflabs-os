"use client";

import { useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, Upload } from "lucide-react";
import type { SyncRowError } from "@/db/schema";
import { TabNav } from "@/components/tab-nav";

interface SyncRunItem {
  id: string;
  sourceKind: string;
  targetEntity: string;
  status: string;
  importedCount: number;
  updatedCount: number;
  failedCount: number;
  rowErrors: SyncRowError[];
  startedAt: string;
}

export function SyncClient({ initialRuns }: { initialRuns: SyncRunItem[] }) {
  const [runs, setRuns] = useState<SyncRunItem[]>(initialRuns);
  const [targetEntity, setTargetEntity] = useState<"customers" | "services">("customers");
  const [defaultConsent, setDefaultConsent] = useState<"unknown" | "opted_in">("unknown");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleUpload(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("targetEntity", targetEntity);
      form.append("defaultConsent", defaultConsent);

      const res = await fetch("/api/sync/runs", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Import failed");
        return;
      }
      setRuns((prev) => [data.run, ...prev]);
      setFile(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight leading-tight text-slate-900">
          Import
        </h1>
        <p className="text-sm text-slate-600 leading-6 max-w-2xl">
          Add customers or services from a CSV or Excel file. Good rows are saved;
          rows with problems are listed so you can fix them. Existing
          &quot;do not message&quot; preferences are never changed.
        </p>
      </div>

      <TabNav
        activeHref="/sync"
        items={[
          { href: "/settings", label: "Connections" },
          { href: "/sync", label: "Import" },
        ]}
      />

      <form
        onSubmit={handleUpload}
        className="border-y border-slate-200 py-6 grid grid-cols-1 md:grid-cols-3 gap-4 items-end"
      >
        <label className="space-y-1.5 text-sm">
          <span className="font-medium text-slate-700">What to import</span>
          <select
            value={targetEntity}
            onChange={(e) => setTargetEntity(e.target.value as "customers" | "services")}
            className="w-full min-h-10 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="customers">Customers</option>
            <option value="services">Services</option>
          </select>
        </label>

        {targetEntity === "customers" && (
          <label className="space-y-1.5 text-sm">
            <span className="font-medium text-slate-700">Messaging permission if not listed</span>
            <select
              value={defaultConsent}
              onChange={(e) => setDefaultConsent(e.target.value as "unknown" | "opted_in")}
              className="w-full min-h-10 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="unknown">Not confirmed (do not message until confirmed)</option>
              <option value="opted_in">Allowed to message (lab confirms permission)</option>
            </select>
          </label>
        )}

        <label className="space-y-1.5 text-sm">
          <span className="font-medium text-slate-700">CSV or Excel file</span>
          <input
            type="file"
            required
            accept=".csv,.xlsx"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="block w-full min-h-10 text-xs text-slate-600 file:mr-3 file:min-h-10 file:rounded-md file:border file:border-slate-300 file:bg-white file:px-3 file:py-2 file:text-xs font-medium"
          />
        </label>

        <div className="md:col-span-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-600">
            Your file needs these columns ({targetEntity === "customers"
              ? "source_id, company_name, contact_name, phone, email, gstin, tags, marketing_consent"
              : "source_id, name, category, description, accepted_sample_types, sample_quantity, standards, turnaround_time"})
          </p>
          <button
            type="submit"
            disabled={busy || !file}
            className="min-h-10 inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            <Upload className="h-4 w-4" />
            {busy ? "Importing..." : "Import file"}
          </button>
        </div>

        {error && (
          <p className="md:col-span-3 text-sm text-red-600" role="alert">
            {error}
          </p>
        )}
      </form>

      <section className="space-y-4">
        <h2 className="text-base font-semibold text-slate-900">
          Past imports
        </h2>
        {runs.length === 0 ? (
          <p className="text-sm text-slate-500">
            No imports yet. Upload a file above to get started.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 border-t border-slate-200">
            {runs.map((run) => (
              <article key={run.id} className="py-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div className="flex items-center gap-2">
                    {run.failedCount === 0 ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <AlertCircle className="h-4 w-4 text-amber-600" />
                    )}
                    <span className="font-semibold text-slate-900">
                      {run.sourceKind === "csv"
                        ? "CSV"
                        : run.sourceKind === "xlsx"
                          ? "Excel"
                          : run.sourceKind}{" "}
                      →{" "}
                      {run.targetEntity === "customers"
                        ? "Customers"
                        : run.targetEntity === "services"
                          ? "Services"
                          : run.targetEntity}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600">
                    <strong>{run.importedCount}</strong> added ·{" "}
                    <strong>{run.updatedCount}</strong> updated ·{" "}
                    <strong className={run.failedCount > 0 ? "text-red-600" : ""}>
                      {run.failedCount}
                    </strong>{" "}
                    could not be saved
                  </div>
                </div>

                {run.rowErrors.length > 0 && (
                  <ul className="border-l-2 border-amber-500 pl-3 space-y-1 text-xs text-amber-900">
                    {run.rowErrors.map((err, idx) => (
                      <li key={idx}>
                        Row {err.rowNumber}
                        {err.field ? ` (${err.field})` : ""}: {err.message}
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
