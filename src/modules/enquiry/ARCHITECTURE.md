# Enquiry & Sales AI — Architecture

**Status:** Existing

## Purpose

Orchestrates the customer enquiry conversation: intake, entity extraction, grounding, tier recommendation, escalation, and handoff to quotation. It does not own final pricing or quote state.

## Owns

- Enquiry case and conversation orchestration
- Intake progress and required-question evaluation
- Intent classification and entity extraction
- Grounded response composition
- Pricing-leak refusal and human-request detection
- Case context snapshot passed to `quotation` and `hitl`

## Public Facade (intended)

- `handleInboundEnquiry()` — process one inbound customer message.
- Start or resume an enquiry case.
- Summarize an enquiry for handoff.
- Request a quote draft from `quotation`.

## Depends On

- `identity`, `inbox`, `catalog`, `knowledge`, `quotation`, `commerce`, `hitl`
- Platform `agent-runtime`, `tools`, `prompts`

## Emits / Consumes

- Emits: `inquiry.received`, `enquiry.qualified`, `enquiry.escalated`, `quotation.requested`.
- Consumes: `quotation.sent`, `quotation.accepted`, `quotation.rejected`.

## Hard Rules

1. Never call the LLM when `conversation.owner !== 'ai'`.
2. Never read pricing/margin tables or send currency/discount figures.
3. Never promise a discount or authorize a service change.
4. Never rebuild a quote after H5 approval; the approved counter-quote dispatches directly.
5. Persist case memory so repeat rejections return to H5 with context, not a workflow replay.

## Current Implementation

- `domain.ts`: pricing intent, leak detection, human request, intake progress.
- `llm-client.ts`: model port with Gemini adapter and deterministic fallback.
- `index.ts`: enquiry orchestrator composing `crm`, `inbox`, `catalog`, `leads`.

## Target Layout

```text
enquiry/
  ARCHITECTURE.md
  domain/            # intake, intent, grounding policies
  application/       # conversation orchestration and handoff
  infrastructure/    # LLM and channel adapters
  api/               # inbound and operator transports
```

## Migration Notes

- Move quote lifecycle and versioning to `quotation`.
- Move pricing, GST, discounts, and payment to `commerce`.
- Keep conversation orchestration and customer-facing wording here.
