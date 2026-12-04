"use client";

import { useState } from "react";
import {
  formatAuditAction,
  formatAuditEntity,
  ROLE_LABELS,
} from "@/shared/ui-copy";

export interface SerializedAuditEntry {
  id: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
}

interface AuditClientProps {
  initialEntries: SerializedAuditEntry[];
  pageSize: number;
  initialHasMore: boolean;
}

export function AuditClient({
  initialEntries,
  pageSize,
  initialHasMore,
}: AuditClientProps) {
  const [entries, setEntries] = useState<SerializedAuditEntry[]>(initialEntries);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loadingMore, setLoadingMore] = useState(false);

  async function handleLoadMore() {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(
        `/api/audit?limit=${pageSize + 1}&offset=${entries.length}`,
      );
      if (!res.ok) return;
      const data = await res.json();
      const fetched: SerializedAuditEntry[] = (data.entries ?? []).map(
        (e: SerializedAuditEntry) => ({
          id: e.id,
          actorRole: e.actorRole,
          action: e.action,
          entityType: e.entityType,
          entityId: e.entityId,
          createdAt: e.createdAt,
        }),
      );
      setHasMore(fetched.length > pageSize);
      setEntries((prev) => [...prev, ...fetched.slice(0, pageSize)]);
    } finally {
      setLoadingMore(false);
    }
  }

  if (entries.length === 0) {
    return (
      <p className="text-sm text-slate-500 border-t border-slate-200 pt-6">
        No activity recorded yet.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="divide-y divide-slate-200 border-t border-slate-200 text-xs">
        {entries.map((entry) => (
          <div
            key={entry.id}
            className="py-3 flex flex-wrap items-center justify-between gap-2"
          >
            <div className="space-y-0.5">
              <span className="font-semibold text-slate-900">
                {formatAuditAction(entry.action)}
              </span>{" "}
              <span className="text-slate-500">
                · {formatAuditEntity(entry.entityType)} ({entry.entityId.slice(0, 12)})
              </span>
            </div>
            <div className="text-slate-500">
              <span className="font-medium text-slate-700 mr-3">
                {ROLE_LABELS[entry.actorRole] ?? entry.actorRole}
              </span>
              {entry.createdAt.replace("T", " ").slice(0, 19)} UTC
            </div>
          </div>
        ))}
      </div>

      {hasMore && (
        <div className="pt-2">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void handleLoadMore()}
            className="min-h-10 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:border-slate-400 disabled:opacity-50 cursor-pointer"
          >
            {loadingMore ? "Loading..." : `Load next ${pageSize} entries`}
          </button>
        </div>
      )}
    </div>
  );
}
