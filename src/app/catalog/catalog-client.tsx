"use client";

import { useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { IntakeQuestion } from "@/modules/catalog/domain";

interface ServiceItem {
  id: string;
  name: string;
  category: string;
  description: string;
  acceptedSampleTypes: string;
  sampleQuantity: string;
  standards: string;
  turnaroundTime: string;
  intakeQuestions: IntakeQuestion[];
  active: boolean;
  updatedAt: string;
}

interface CatalogClientProps {
  initialServices: ServiceItem[];
  canWrite: boolean;
}

export function CatalogClient({ initialServices, canWrite }: CatalogClientProps) {
  const [items, setItems] = useState<ServiceItem[]>(initialServices);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("Spices & Condiments");
  const [description, setDescription] = useState("");
  const [acceptedSampleTypes, setAcceptedSampleTypes] = useState("");
  const [sampleQuantity, setSampleQuantity] = useState("");
  const [standards, setStandards] = useState("");
  const [turnaroundTime, setTurnaroundTime] = useState("");
  const [questions, setQuestions] = useState<IntakeQuestion[]>([
    { key: "product_type", label: "Product type and batch details", required: true, fieldType: "text" },
    { key: "sample_count", label: "Number of samples", required: true, fieldType: "number" },
  ]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function addQuestionRow() {
    setQuestions((prev) => [
      ...prev,
      {
        key: `question_${prev.length + 1}`,
        label: "",
        required: true,
        fieldType: "text",
      },
    ]);
  }

  function updateQuestion(idx: number, patch: Partial<IntakeQuestion>) {
    setQuestions((prev) =>
      prev.map((q, i) => (i === idx ? { ...q, ...patch } : q)),
    );
  }

  function removeQuestion(idx: number) {
    setQuestions((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/catalog/services", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          category,
          description,
          acceptedSampleTypes,
          sampleQuantity,
          standards,
          turnaroundTime,
          intakeQuestions: questions.filter((q) => q.label.trim().length > 0),
          active: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to create service");
        return;
      }
      setItems((prev) => [...prev, data.service]);
      setName("");
      setDescription("");
      setShowForm(false);
    } catch {
      setError("Network error while saving service");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    const res = await fetch(`/api/catalog/services/${id}`, { method: "DELETE" });
    if (res.ok) {
      setItems((prev) => prev.filter((item) => item.id !== id));
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight leading-tight text-slate-900">
            Service Catalog
          </h1>
          <p className="text-sm text-slate-600 leading-6 max-w-2xl">
            Configure testing services, sample requirements, turnaround times, and Enquiry AI intake questions. Pricing stays isolated outside Base Plan.
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="min-h-10 inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            {showForm ? "Close form" : "Add Service"}
          </button>
        )}
      </div>

      {showForm && canWrite && (
        <form onSubmit={handleCreate} className="border-y border-slate-200 py-6 space-y-5">
          <h2 className="text-base font-semibold">New Testing Service</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="space-y-1 text-sm">
              <span className="font-medium text-slate-700">Service Name</span>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Dairy & Milk Adulteration Testing"
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium text-slate-700">Category</span>
              <input
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium text-slate-700">Accepted Sample Types</span>
              <input
                value={acceptedSampleTypes}
                onChange={(e) => setAcceptedSampleTypes(e.target.value)}
                placeholder="Whole spices, powders, oleoresins"
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium text-slate-700">Sample Quantity</span>
              <input
                value={sampleQuantity}
                onChange={(e) => setSampleQuantity(e.target.value)}
                placeholder="Minimum 250g per sample"
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium text-slate-700">Standards / Methods</span>
              <input
                value={standards}
                onChange={(e) => setStandards(e.target.value)}
                placeholder="FSSAI, EU MRL, US FDA"
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium text-slate-700">Turnaround Time</span>
              <input
                value={turnaroundTime}
                onChange={(e) => setTurnaroundTime(e.target.value)}
                placeholder="3 to 5 working days"
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
          </div>

          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">Description</span>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
            />
          </label>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-slate-700">
                Configurable Intake Questions (asked by Enquiry AI)
              </span>
              <button
                type="button"
                onClick={addQuestionRow}
                className="text-xs font-medium text-orange-600 hover:text-orange-700 cursor-pointer"
              >
                + Add Question
              </button>
            </div>
            {questions.map((q, idx) => (
              <div key={idx} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                <input
                  value={q.key}
                  onChange={(e) => updateQuestion(idx, { key: e.target.value })}
                  placeholder="field_key"
                  className="md:col-span-3 rounded border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                />
                <input
                  value={q.label}
                  onChange={(e) => updateQuestion(idx, { label: e.target.value })}
                  placeholder="Question prompt for customer"
                  className="md:col-span-6 rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                />
                <label className="md:col-span-2 inline-flex items-center gap-1.5 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={q.required}
                    onChange={(e) => updateQuestion(idx, { required: e.target.checked })}
                  />
                  Required
                </label>
                <button
                  type="button"
                  onClick={() => removeQuestion(idx)}
                  className="md:col-span-1 text-slate-400 hover:text-red-600 justify-self-end cursor-pointer"
                  aria-label="Remove question"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50 cursor-pointer"
          >
            {saving ? "Saving..." : "Save Service"}
          </button>
        </form>
      )}

      {items.length === 0 ? (
        <p className="text-sm text-slate-500 py-8 border-t border-slate-200">
          No services configured for this Lab yet.
        </p>
      ) : (
        <div className="divide-y divide-slate-200 border-t border-slate-200">
          {items.map((svc) => (
            <article key={svc.id} className="py-6 space-y-3">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <span className="text-xs font-medium text-orange-700">
                    {svc.category}
                  </span>
                  <h2 className="text-base font-semibold text-slate-900 mt-0.5">{svc.name}</h2>
                  {svc.description && (
                    <p className="text-sm text-slate-600 leading-6 mt-1 max-w-2xl">{svc.description}</p>
                  )}
                </div>
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => handleDelete(svc.id)}
                    className="min-h-10 min-w-10 inline-flex items-center justify-center rounded-md text-slate-600 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                    aria-label={`Delete ${svc.name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs text-slate-600">
                <div>
                  <dt className="font-semibold text-slate-800">Sample Types</dt>
                  <dd>{svc.acceptedSampleTypes || "—"}</dd>
                </div>
                <div>
                  <dt className="font-semibold text-slate-800">Quantity</dt>
                  <dd>{svc.sampleQuantity || "—"}</dd>
                </div>
                <div>
                  <dt className="font-semibold text-slate-800">Standards</dt>
                  <dd>{svc.standards || "—"}</dd>
                </div>
                <div>
                  <dt className="font-semibold text-slate-800">Turnaround</dt>
                  <dd>{svc.turnaroundTime || "—"}</dd>
                </div>
              </dl>

              {svc.intakeQuestions.length > 0 && (
                <div className="pt-2">
                  <div className="text-xs font-semibold text-slate-700 mb-1.5">
                    Intake Questions ({svc.intakeQuestions.length})
                  </div>
                  <ol className="list-decimal list-inside space-y-1 text-xs text-slate-700">
                    {svc.intakeQuestions.map((q) => (
                      <li key={q.key}>
                        <span>{q.label}</span>{" "}
                        <span className="text-slate-600">
                          ({q.required ? "required" : "optional"})
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
