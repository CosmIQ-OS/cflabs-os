# Quotation & Negotiation — Architecture

**Status:** Target (currently inside `enquiry`)

## Purpose

Owns the quotation lifecycle, immutable versions, follow-up, negotiation cases, and the customer-facing quote document. Pricing values are supplied by `commerce`; approval decisions are supplied by `hitl`.

## Owns

- `quotations` and lifecycle status (`DRAFT | PENDING_HITL | SENT | REVISED | ACCEPTED | EXPIRED`)
- `quotation_versions` (immutable snapshots)
- `quotation_items` with tier selection (`STANDARD | CUSTOM | BASIC`)
- `quotation_negotiations` and round history
- Follow-up stage and case memory for negotiation
- Quote PDF reference and dispatch state

## Public Facade (intended)

- Create a draft quote from an enquiry and priced lines.
- Freeze a new immutable version after H3/H5 approval.
- Dispatch the active version through `inbox`.
- Record acceptance, edit, or rejection.
- Classify rejection (`PRICING | SERVICES | OTHER`) and open a negotiation case.
- Resume negotiation from saved case memory.
- Mark accepted or expired.

## Depends On

- `identity`, `catalog`, `commerce`, `hitl`, `inbox`
- Platform `events`, `jobs`, `prompts` (for customer-facing drafts)

## Emits / Consumes

- Emits: `quotation.approved`, `quotation.sent`, `quotation.accepted`, `quotation.rejected`, `quotation.expired`, `negotiation.round.opened`.
- Consumes: `payment.captured` (to close the commercial loop), `hitl.task.decided`.

## Hard Rules

1. A version is immutable once sent; changes create a new version.
2. No quote is dispatched without the required HITL approval.
3. H5-approved counter-quotes dispatch directly; no rebuild through initial pricing.
4. Repeat counter-quote rejection returns to H5 with full context memory.
5. Negotiation stops after three rounds and escalates to H4.
6. The quotation module never calculates tax or discounts itself.

## State Summary

```text
DRAFT → PENDING_HITL → SENT → ACCEPTED
                     ↘ REVISED → SENT
                     ↘ REJECTED → NEGOTIATION → (H5) → SENT
                     ↘ EXPIRED
```

## Target Layout

```text
quotation/
  ARCHITECTURE.md
  domain/            # versioning, negotiation, follow-up policies
  application/       # create, approve, dispatch, accept, negotiate
  infrastructure/    # persistence, PDF renderer
  api/               # customer and operator transports
```

## Migration Notes

- Extract quote/version/negotiation logic from `enquiry`.
- Keep case memory independent of the LLM context window.
- Reference `commerce` totals; never duplicate pricing logic.
