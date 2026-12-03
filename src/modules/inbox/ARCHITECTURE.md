# Omnichannel Inbox — Architecture

**Status:** Existing

## Purpose

Owns customer communication: conversations, ordered messages, channel adapters, delivery state, inbound deduplication, WhatsApp 24-hour window enforcement, and human takeover/hand-back.

## Owns

- `conversations`, `messages`
- Channel identities and provider message IDs
- Delivery, failure, and retry state
- Human takeover / hand-back lifecycle
- Inbound webhook deduplication
- WhatsApp window and approved-template enforcement

## Public Facade (intended)

- Receive and deduplicate an inbound message.
- Append an outbound message and dispatch through a channel adapter.
- Read conversation history for an agent or human.
- Transfer ownership between AI and a human operator.
- Stream conversation/status events to the live dashboard.

## Depends On

- `identity` for tenant and actor context.
- Platform `events` and `jobs` for asynchronous delivery and projections.

## Emits / Consumes

- Emits: `message.received`, `message.sent`, `message.failed`, `conversation.takeover`, `conversation.handback`.
- Consumes: agent replies and approved templates from `enquiry`, `marketing`, and `commerce`.

## Hard Rules

1. Never run LLM inference or evaluate intake questions; `enquiry` owns that.
2. Never send free-form staff replies outside the WhatsApp 24-hour window without an approved template.
3. Deduplicate provider message IDs before persisting or acting.
4. Preserve an append-only audit trail for takeover and hand-back.

## Current Implementation

- `domain.ts`: conversation policy (`isWhatsappWindowOpen`, `assertCanSendFreeformReply`, `isIdleHandbackDue`).
- `index.ts`: RBAC-scoped facade with RLS, takeover audit, retry, and idle auto-resume.
- `adapters/`: channel provider adapters.

## Target Layout

```text
inbox/
  ARCHITECTURE.md
  domain/            # conversation and delivery policies
  application/       # receive, send, takeover, hand-back
  infrastructure/    # WhatsApp/email adapters, persistence
  api/               # webhook and query transports
```

## Migration Notes

- Add a channel-neutral outbound contract reused by marketing and commerce.
- Add SSE/WebSocket projections for live admin order and conversation status.
