"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Bot,
  Hand,
  RefreshCw,
  Send,
  ShieldAlert,
  User,
} from "lucide-react";
import {
  CHANNEL_LABELS,
  CONVERSATION_OWNER_LABELS,
  MESSAGE_AUTHOR_LABELS,
} from "@/shared/ui-copy";

interface ConversationItem {
  id: string;
  contactName: string;
  companyName: string;
  customerStatus: "confirmed" | "unconfirmed";
  awaitingStaffReview: boolean;
  channel: "whatsapp" | "email" | "web_simulator";
  owner: "ai" | "human" | "escalated";
  escalationReason: string | null;
  priceFlagged: boolean;
  lastCustomerMessageAt: string;
  updatedAt: string;
}

interface MessageItem {
  id: string;
  direction: "inbound" | "outbound";
  authorType: "contact" | "ai" | "staff" | "campaign";
  body: string;
  deliveryStatus: "queued" | "sent" | "delivered" | "read" | "failed";
  createdAt: string;
}

interface InboxClientProps {
  initialConversations: ConversationItem[];
  initialMessages?: MessageItem[];
  canAct: boolean;
}

const WHATSAPP_24H_MS = 24 * 60 * 60 * 1000;

export function InboxClient({
  initialConversations,
  initialMessages = [],
  canAct,
}: InboxClientProps) {
  const [conversations, setConversations] =
    useState<ConversationItem[]>(initialConversations);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialConversations[0]?.id ?? null,
  );
  const [messages, setMessages] = useState<MessageItem[]>(initialMessages);
  const messageCacheRef = useRef<Map<string, MessageItem[]>>(
    new Map(
      initialConversations[0]?.id
        ? [[initialConversations[0].id, initialMessages]]
        : [],
    ),
  );
  const skippedInitialFetchRef = useRef(Boolean(initialConversations[0]?.id));
  const [replyText, setReplyText] = useState("");
  const [templateName, setTemplateName] = useState("lab_followup_v1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = conversations.find((c) => c.id === selectedId) ?? null;
  const whatsappExpired =
    selected?.channel === "whatsapp" &&
    Date.now() - new Date(selected.lastCustomerMessageAt).getTime() >=
      WHATSAPP_24H_MS;

  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      return;
    }
    if (skippedInitialFetchRef.current && selectedId === initialConversations[0]?.id) {
      skippedInitialFetchRef.current = false;
      return;
    }
    const cached = messageCacheRef.current.get(selectedId);
    if (cached) {
      setMessages(cached);
    }
    let cancelled = false;
    fetch(`/api/inbox/conversations/${selectedId}`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) {
          const next = (data.messages ?? []) as MessageItem[];
          messageCacheRef.current.set(selectedId, next);
          setMessages(next);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedId, initialConversations]);

  async function handleTakeOver() {
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/inbox/conversations/${selectedId}/takeover`,
        { method: "POST" },
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to take over");
        return;
      }
      setConversations((prev) =>
        prev.map((c) => (c.id === selectedId ? { ...c, ...data.conversation } : c)),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleHandBack() {
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/inbox/conversations/${selectedId}/handback`,
        { method: "POST" },
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to hand back");
        return;
      }
      setConversations((prev) =>
        prev.map((c) => (c.id === selectedId ? { ...c, ...data.conversation } : c)),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSendReply(e: FormEvent) {
    e.preventDefault();
    if (!selectedId || !replyText.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/inbox/conversations/${selectedId}/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          body: replyText,
          templateName: whatsappExpired ? templateName : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Could not send reply");
        return;
      }
      setMessages((prev) => {
        const next = [...prev, data.message];
        messageCacheRef.current.set(selectedId, next);
        return next;
      });
      setConversations((prev) =>
        prev.map((c) =>
          c.id === selectedId ? { ...c, ...data.conversation } : c,
        ),
      );
      setReplyText("");
    } finally {
      setBusy(false);
    }
  }

  async function handleRetryMessage(messageId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/inbox/messages/${messageId}/retry`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Retry failed");
        return;
      }
      setMessages((prev) => {
        const next = prev.map((m) => (m.id === messageId ? data.message : m));
        if (selectedId) {
          messageCacheRef.current.set(selectedId, next);
        }
        return next;
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight leading-tight text-slate-900">
          Messages
        </h1>
        <p className="text-sm text-slate-600 leading-6 max-w-2xl">
          Every customer conversation from WhatsApp, email and web chat. You can
          take over from the AI at any time.
        </p>
      </div>

      {conversations.length === 0 ? (
        <div className="border-t border-slate-200 pt-8 space-y-3">
          <p className="text-sm text-slate-600">
            No messages yet. Start a demo chat to see conversations appear here.
          </p>
          <Link
            href="/simulator"
            className="min-h-11 inline-flex items-center rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            Open Web Chat Simulator
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 border-t border-slate-200 pt-6">
          {/* Conversation list */}
          <aside className="lg:col-span-4 divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
            {conversations.map((conv) => (
              <button
                key={conv.id}
                type="button"
                onClick={() => setSelectedId(conv.id)}
                className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                  conv.id === selectedId ? "bg-slate-50" : "bg-white hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-sm text-slate-900 truncate">
                    {conv.contactName}
                  </span>
                  <span className="text-xs text-slate-600">
                    {CHANNEL_LABELS[conv.channel] ?? conv.channel}
                  </span>
                </div>
                <div className="text-xs text-slate-600 truncate mt-0.5">
                  {conv.companyName}
                </div>
                <div className="flex flex-wrap items-center gap-2 mt-2 text-xs">
                  <span
                    className={`font-semibold ${
                      conv.owner === "ai"
                        ? "text-emerald-700"
                        : conv.owner === "escalated"
                          ? "text-amber-700"
                          : "text-blue-700"
                    }`}
                  >
                    {CONVERSATION_OWNER_LABELS[conv.owner] ?? conv.owner}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                      conv.customerStatus === "confirmed"
                        ? "bg-emerald-100 text-emerald-800"
                        : conv.awaitingStaffReview
                          ? "bg-amber-100 text-amber-800"
                          : "bg-orange-100 text-orange-800"
                    }`}
                  >
                    {conv.customerStatus === "confirmed"
                      ? "Confirmed"
                      : conv.awaitingStaffReview
                        ? "Awaiting Review"
                        : "Unconfirmed"}
                  </span>
                  {conv.priceFlagged && (
                    <span className="inline-flex items-center gap-1 text-orange-700 font-medium">
                      <ShieldAlert className="h-3.5 w-3.5" />
                      Asked about price
                    </span>
                  )}
                </div>
              </button>
            ))}
          </aside>

          {/* Active thread */}
          <section className="lg:col-span-8 flex flex-col border border-slate-200 rounded-lg overflow-hidden min-h-[460px]">
            {selected && (
              <>
                <div className="border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
                      <span>
                        {selected.contactName} ·{" "}
                        <span className="font-normal text-slate-600">
                          {selected.companyName}
                        </span>
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 text-xs font-semibold ${
                          selected.customerStatus === "confirmed"
                            ? "bg-emerald-100 text-emerald-800"
                            : selected.awaitingStaffReview
                              ? "bg-amber-100 text-amber-800"
                              : "bg-orange-100 text-orange-800"
                        }`}
                      >
                        {selected.customerStatus === "confirmed"
                          ? "Confirmed"
                          : selected.awaitingStaffReview
                            ? "Awaiting Review"
                            : "Unconfirmed"}
                      </span>
                    </div>
                    {selected.escalationReason && (
                      <div className="inline-flex items-center gap-1 text-xs text-amber-800 mt-0.5">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        {selected.escalationReason}
                      </div>
                    )}
                  </div>

                  {canAct && (
                    <div className="flex items-center gap-2">
                      {selected.owner === "ai" ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleTakeOver}
                          className="min-h-10 inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                        >
                          <Hand className="h-4 w-4" />
                          Take over chat
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleHandBack}
                          className="min-h-10 inline-flex items-center gap-1.5 rounded-md border border-emerald-600 bg-white px-3.5 py-2 text-xs font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 cursor-pointer"
                        >
                          <Bot className="h-4 w-4" />
                          Let AI reply again
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex-1 p-4 space-y-3 overflow-y-auto max-h-[420px]">
                  {messages.map((m) => (
                    <div
                      key={m.id}
                      className={`flex gap-2 ${
                        m.direction === "outbound" ? "justify-end" : "justify-start"
                      }`}
                    >
                      {m.direction === "inbound" && (
                        <User className="h-4 w-4 text-slate-500 mt-1 shrink-0" />
                      )}
                      <div className="max-w-[82%] space-y-1">
                        <div
                          className={`rounded-lg px-3.5 py-2.5 text-sm leading-6 whitespace-pre-line ${
                            m.direction === "outbound"
                              ? m.authorType === "staff"
                                ? "bg-slate-900 text-white"
                                : "border border-orange-200 bg-orange-50/40 text-slate-900"
                              : "border border-slate-200 bg-white text-slate-800"
                          }`}
                        >
                          {m.body}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-slate-600">
                          <span>
                            {MESSAGE_AUTHOR_LABELS[m.authorType] ?? m.authorType}
                          </span>
                          {m.deliveryStatus === "failed" && canAct && (
                            <button
                              type="button"
                              onClick={() => void handleRetryMessage(m.id)}
                              className="min-h-10 inline-flex items-center gap-1 text-red-600 font-medium hover:underline cursor-pointer"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              Failed – Retry
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {error && (
                  <p className="px-4 py-2 text-xs text-red-600 border-t border-red-100">
                    {error}
                  </p>
                )}

                {canAct && (
                  <form
                    onSubmit={handleSendReply}
                    className="border-t border-slate-200 p-3 space-y-2"
                  >
                    {whatsappExpired && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800">
                        <span>
                          The 24-hour WhatsApp reply window has closed. Choose an approved message:
                        </span>
                        <select
                          value={templateName}
                          onChange={(e) => setTemplateName(e.target.value)}
                          className="min-h-11 rounded-md border border-amber-300 bg-white px-2.5 py-1.5 text-xs"
                        >
                          <option value="lab_followup_v1">Follow-up message</option>
                          <option value="quotation_ready_v1">Quotation ready</option>
                        </select>
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <input
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        disabled={busy}
                        placeholder={
                          whatsappExpired
                            ? "Type the message text..."
                            : "Type your reply. The AI will pause automatically."
                        }
                        className="flex-1 min-w-0 min-h-11 rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-orange-600"
                      />
                      <button
                        type="submit"
                        disabled={busy || !replyText.trim()}
                        className="min-h-10 inline-flex items-center gap-1.5 rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50 cursor-pointer"
                      >
                        <Send className="h-4 w-4" />
                        Send
                      </button>
                    </div>
                  </form>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
