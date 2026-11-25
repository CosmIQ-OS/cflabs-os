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
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Knowledge Base</h1>
        <p className="text-sm text-slate-600 mt-1">
          Enquiry AI answers strictly from these approved FAQs, uploaded SOP documents (PDF, Markdown, TXT), and your Service Catalog.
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
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700">
              Add Structured FAQ
            </h2>
            <input
              required
              value={faqTitle}
              onChange={(e) => setFaqTitle(e.target.value)}
              placeholder="Question or topic title"
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
            />
            <textarea
              required
              rows={3}
              value={faqContent}
              onChange={(e) => setFaqContent(e.target.value)}
              placeholder="Approved lab answer..."
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              Save FAQ
            </button>
          </form>

          <form onSubmit={handleDocUpload} className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700">
              Upload Lab Document (PDF, MD, TXT)
            </h2>
            <input
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
              placeholder="Optional display title"
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="file"
              required
              accept=".pdf,.md,.txt"
              onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
              className="block w-full text-xs text-slate-600 file:mr-3 file:rounded file:border file:border-slate-300 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-medium"
            />
            <button
              type="submit"
              disabled={busy || !docFile}
              className="inline-flex items-center gap-1.5 rounded-md bg-orange-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-orange-700 disabled:opacity-50 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload & Index
            </button>
          </form>
        </div>
      )}

      {entries.length === 0 ? (
        <p className="text-sm text-slate-500">No Knowledge Base entries for this Lab yet.</p>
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
                    <span className="text-xs text-slate-400">({entry.sourceFilename})</span>
                  )}
                </div>
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => handleDelete(entry.id)}
                    className="text-slate-400 hover:text-red-600 cursor-pointer"
                    aria-label={`Delete ${entry.title}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
              <p className="text-sm text-slate-600 whitespace-pre-line">{entry.content}</p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
