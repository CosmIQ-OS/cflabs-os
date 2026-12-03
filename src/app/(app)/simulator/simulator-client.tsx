"use client";

import { useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  User,
} from "lucide-react";
import {
  CONVERSATION_OWNER_LABELS,
  formatFieldLabel,
  LEAD_STATUS_LABELS,
} from "@/shared/ui-copy";

interface ChatMessage {
  id: string;
  direction: "inbound" | "outbound";
  authorType: string;
  body: string;
  createdAt: string;
}

interface LeadSnapshot {
  id: string;
  status: string;
  serviceName: string | null;
  requestedServiceText: string | null;
  intakeAnswers: Record<string, string>;
  contactName: string;
  companyName: string;
}

interface SimulatorClientProps {
  labName: string;
  geminiConfigured: boolean;
}

const DEMO_PROMPTS = [
  {
    label: "1. Common question",
    text: "Are you NABL accredited and FSSAI recognized?",
  },
  {
    label: "2. Price question",
    text: "What is the price per sample for spice pesticide testing? Any discount?",
  },
  {
    label: "3. Spice test request",
    text: "I need spice testing for 5 samples of black pepper (250g each) for pesticide residue and aflatoxin to meet EU MRL standards.",
  },
  {
    label: "4. Service we do not offer",
    text: "Do you do aerospace titanium alloy metallurgy testing?",
  },
] as const;

export function SimulatorClient({
  labName,
  geminiConfigured,
}: SimulatorClientProps) {
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [lead, setLead] = useState<LeadSnapshot | null>(null);
  const [owner, setOwner] = useState<string>("ai");
  const [priceFlagged, setPriceFlagged] = useState(false);
  const [escalationReason, setEscalationReason] = useState<string | null>(null);
  const [groundingTitles, setGroundingTitles] = useState<string[]>([]);
  const [provider, setProvider] = useState<string>(
    geminiConfigured ? "gemini" : "deterministic-fallback",
  );
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function resetSession() {
    setConversationId(undefined);
    setMessages([]);
    setLead(null);
    setOwner("ai");
    setPriceFlagged(false);
    setEscalationReason(null);
    setGroundingTitles([]);
    setError(null);
  }

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setError(null);
    setSending(true);
    setInput("");

    try {
      const res = await fetch("/api/simulator/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          body: trimmed,
          conversationId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to send message");
        return;
      }

      setConversationId(data.conversation.id);
      setOwner(data.conversation.owner);
      setPriceFlagged(Boolean(data.conversation.priceFlagged));
      setEscalationReason(data.conversation.escalationReason ?? null);
      setLead(data.lead ?? null);
      setGroundingTitles(data.groundingTitles ?? []);
      setProvider(data.provider ?? provider);

      setMessages((prev) => [
        ...prev,
        data.inboundMessage,
        ...(data.outboundMessage ? [data.outboundMessage] : []),
      ]);
    } catch {
      setError("Network error while reaching Enquiry AI");
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendMessage(input);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight leading-tight text-slate-900">
            Web Chat Simulator
          </h1>
          <p className="text-sm text-slate-600 leading-6 max-w-2xl">
            Chat with <strong className="text-slate-900">{labName}</strong> the same
            way a customer would on WhatsApp or email. Use it to check what
            Enquiry AI says before going live.
          </p>
        </div>
        <button
          type="button"
          onClick={resetSession}
          className="min-h-10 inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:border-slate-400 cursor-pointer"
        >
          <RotateCcw className="h-4 w-4" />
          Start over
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {DEMO_PROMPTS.map((prompt) => (
          <button
            key={prompt.label}
            type="button"
            disabled={sending}
            onClick={() => void sendMessage(prompt.text)}
            className="min-h-10 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:border-orange-500 hover:text-orange-700 disabled:opacity-50 cursor-pointer"
          >
            {prompt.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 border-t border-slate-200 pt-6">
        {/* Left: Chat Thread */}
        <section className="lg:col-span-7 flex flex-col min-h-[460px] border border-slate-200 rounded-lg overflow-hidden bg-white">
          <div className="border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-2 text-xs text-slate-600 bg-slate-50/60">
            <span className="font-semibold text-slate-900">
              Simulated Customer (Kerala Spice Exporters)
            </span>
            <span className="inline-flex items-center gap-1 text-xs text-slate-700">
              <Sparkles className="h-3.5 w-3.5 text-orange-600" />
              {provider === "gemini" ? "Live AI" : "Demo mode"}
            </span>
          </div>

          <div className="flex-1 p-4 space-y-4 overflow-y-auto max-h-[440px]">
            {messages.length === 0 ? (
              <div className="text-sm text-slate-600 py-12 text-center space-y-1.5">
                <p>Click any demo prompt above or type a customer message below.</p>
                <p className="text-xs text-slate-600">
                  {geminiConfigured
                    ? "Live AI is connected."
                    : "Demo mode: add GEMINI_API_KEY in .env to use live AI."}
                </p>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex gap-2.5 ${
                    m.direction === "inbound" ? "justify-end" : "justify-start"
                  }`}
                >
                  {m.direction === "outbound" && (
                    <Bot className="h-5 w-5 text-orange-600 shrink-0 mt-1" />
                  )}
                  <div
                    className={`max-w-[82%] rounded-lg px-3.5 py-2.5 text-sm leading-6 whitespace-pre-line ${
                      m.direction === "inbound"
                        ? "bg-slate-900 text-white"
                        : "border border-slate-200 bg-slate-50/50 text-slate-800"
                    }`}
                  >
                    {m.body}
                  </div>
                  {m.direction === "inbound" && (
                    <User className="h-5 w-5 text-slate-500 shrink-0 mt-1" />
                  )}
                </div>
              ))
            )}
          </div>

          {error && (
            <p className="px-4 py-2 text-xs text-red-600 border-t border-red-100">
              {error}
            </p>
          )}

          <form
            onSubmit={handleSubmit}
            className="border-t border-slate-200 p-3 flex items-center gap-2"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending}
              placeholder={
                owner === "ai"
                  ? "Type a customer message..."
                  : "This chat needs staff. Start over to test the AI again."
              }
              className="flex-1 min-w-0 min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-orange-600"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="min-h-10 inline-flex items-center gap-1.5 rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50 cursor-pointer"
            >
              <Send className="h-4 w-4" />
              {sending ? "..." : "Send"}
            </button>
          </form>
        </section>

        {/* Right: Live AI, Firewall & Progressive Lead Inspector */}
        <aside className="lg:col-span-5 space-y-6 text-sm">
          <div className="space-y-3">
            <h2 className="text-base font-semibold text-slate-900">
              Chat status
            </h2>
            <div className="space-y-2.5 border-y border-slate-200 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600">Who&apos;s replying</span>
                <span
                  className={`font-semibold text-xs ${
                    owner === "ai" ? "text-emerald-700" : "text-amber-700"
                  }`}
                >
                  {CONVERSATION_OWNER_LABELS[owner] ?? owner}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600">Price protection</span>
                {priceFlagged ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-orange-700">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Customer asked about price — staff needed
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Prices are never shown to customers
                  </span>
                )}
              </div>
              {escalationReason && (
                <div className="pt-1 flex items-start gap-1.5 text-xs text-amber-800">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>{escalationReason}</span>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900">
              Where the answer came from
            </h2>
            {groundingTitles.length === 0 ? (
              <p className="text-xs text-slate-600">No sources used in the last reply.</p>
            ) : (
              <ul className="space-y-1.5 text-xs text-slate-700">
                {groundingTitles.map((title) => (
                  <li key={title} className="inline-flex items-center gap-1.5 mr-3">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    {title}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900">
              Enquiry details captured
            </h2>
            {!lead ? (
              <p className="text-xs text-slate-600 leading-5">
                No enquiry yet. Ask about a test (for example spice testing) to
                see the details fill in here.
              </p>
            ) : (
              <div className="border-t border-slate-200 pt-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    {lead.serviceName ?? lead.requestedServiceText ?? "Test request"}
                  </span>
                  <span
                    className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
                      lead.status === "New"
                        ? "bg-emerald-100 text-emerald-800"
                        : lead.status === "Unsupported"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-orange-100 text-orange-800"
                    }`}
                  >
                    {LEAD_STATUS_LABELS[lead.status] ?? lead.status}
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  {lead.contactName} · {lead.companyName}
                </p>
                {Object.keys(lead.intakeAnswers).length > 0 && (
                  <dl className="pt-2 space-y-1.5 text-xs">
                    {Object.entries(lead.intakeAnswers).map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-4 border-b border-slate-100 pb-1">
                        <dt className="text-slate-600">{formatFieldLabel(k)}</dt>
                        <dd className="text-slate-900 text-right font-medium">{v}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
