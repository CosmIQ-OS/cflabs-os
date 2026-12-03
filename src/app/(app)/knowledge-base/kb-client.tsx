"use client";

import { useState, type FormEvent } from "react";
import { FileText, HelpCircle, Trash2, Upload } from "lucide-react";

interface KbItem {
  id: string;
  kind: "faq" | "document";
  title: string;
  content: string;
  sourceFilename: string | null;
  updatedAt: string;
}

interface KbClientProps {
  initialEntries: KbItem[];
  canWrite: boolean;
}

export function KbClient({ initialEntries, canWrite }: KbClientProps) {
  const [entries, setEntries] = useState<KbItem[]>(initialEntries);
  const [faqTitle, setFaqTitle] = useState("");
  const [faqContent, setFaqContent] = useState("");
  const [docTitle, setDocTitle] = useState("");
  const [docFile, setDocFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleFaqSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/catalog/knowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: faqTitle, content: faqContent }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Could not save FAQ");
        return;
      }
      setEntries((prev) => [data.entry, ...prev]);
      setFaqTitle("");
      setFaqContent("");
    } catch {
      setError("Network error while saving FAQ");
    } finally {
      setBusy(false);
    }
  }

  async function handleDocUpload(e: FormEvent) {
    e.preventDefault();
    if (!docFile) return;
    setError(null);
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", docFile);
      if (docTitle.trim()) form.append("title", docTitle.trim());

      const res = await fetch("/api/catalog/knowledge", {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Could not upload document");
        return;
      }
      setEntries((prev) => [...data.entries, ...prev]);
      setDocTitle("");
      setDocFile(null);
    } catch {
      setError("Network error while uploading document");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    const res = await fetch(`/api/catalog/knowledge/${id}`, { method: "DELETE" });
    if (res.ok) {
      setEntries((prev) => prev.filter((item) => item.id !== id));
    }
  }

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight leading-tight text-slate-900">
          Internal documents
        </h1>
        <p className="text-sm text-slate-600 leading-6 max-w-2xl">
          Approved answers and lab documents that Enquiry AI is allowed to use.
          Add an FAQ for common questions, or upload a document.
        </p>
      </div>

      {error && (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      )}

      {canWrite && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 border-y border-slate-200 py-6">
          <form onSubmit={handleFaqSubmit} className="space-y-3">
            <h2 className="text-base font-semibold text-slate-900">
              Add an FAQ
            </h2>
            <input
              required
              value={faqTitle}
              onChange={(e) => setFaqTitle(e.target.value)}
              placeholder="e.g., How long does a spice test take?"
              className="w-full min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <textarea
              required
              rows={3}
              value={faqContent}
              onChange={(e) => setFaqContent(e.target.value)}
              placeholder="The approved answer..."
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={busy}
              className="min-h-10 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              Save FAQ
            </button>
          </form>

          <form onSubmit={handleDocUpload} className="space-y-3">
            <h2 className="text-base font-semibold text-slate-900">
              Upload a document
            </h2>
            <input
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
              placeholder="Title (optional)"
              className="w-full min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="file"
              required
              accept=".pdf,.md,.txt"
              onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
              className="block w-full min-h-10 text-xs text-slate-600 file:mr-3 file:min-h-10 file:rounded-md file:border file:border-slate-300 file:bg-white file:px-3 file:py-2 file:text-xs file:font-medium"
            />
            <button
              type="submit"
              disabled={busy || !docFile}
              className="min-h-10 inline-flex items-center gap-1.5 rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50 cursor-pointer"
            >
              <Upload className="h-4 w-4" />
              Upload and save
            </button>
          </form>
        </div>
      )}

      {entries.length === 0 ? (
        <p className="text-sm text-slate-600">
          No answers or documents yet. Add an FAQ or upload a document above.
        </p>
      ) : (
        <div className="divide-y divide-slate-200">
          {entries.map((entry) => (
            <article key={entry.id} className="py-5 space-y-1.5">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-2">
                  {entry.kind === "faq" ? (
                    <HelpCircle className="h-4 w-4 text-orange-600 shrink-0" />
                  ) : (
                    <FileText className="h-4 w-4 text-slate-600 shrink-0" />
                  )}
                  <h3 className="text-sm font-semibold text-slate-900">{entry.title}</h3>
                  {entry.sourceFilename && (
                    <span className="text-xs text-slate-600">({entry.sourceFilename})</span>
                  )}
                </div>
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => handleDelete(entry.id)}
                    className="min-h-10 min-w-10 inline-flex items-center justify-center rounded-md text-slate-600 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                    aria-label={`Delete ${entry.title}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
              <p className="text-sm text-slate-600 leading-6 max-w-2xl whitespace-pre-line">{entry.content}</p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
