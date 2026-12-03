# Tool Registry & Policy — Architecture

**Status:** Target

## Purpose

Defines the only capabilities an agent may invoke, enforces per-domain permissions, validates inputs/outputs, and records invocation receipts.

## Owns

- Typed tool definitions and JSON schemas
- Agent-to-tool grants (deny by default)
- Policy middleware: RLS, consent, pricing firewall, legal restrictions
- Invocation receipts and idempotency keys
- Rate limits and budget guards per agent

## Public Facade (intended)

- List tools available to an agent definition.
- Validate and invoke a tool with tenant and run context.
- Enforce policy before side effects.
- Record and return the invocation receipt.

## Core Tool Families

| Family | Examples | Allowed agents |
| --- | --- | --- |
| Knowledge | `searchKnowledge`, `getCitation` | All, scoped |
| Catalog | `resolveProduct`, `getCommonTests` | Enquiry, Marketing (limited) |
| Quotation | `createQuoteDraft`, `getQuoteContext` | Enquiry |
| Commerce | `getPricedSnapshot` (deterministic result only) | Enquiry, Quotation |
| Commerce | `createPaymentLink` | Not an agent tool; issued by the order workflow after acceptance |
| HITL | `requestApproval`, `getDecision` | All |
| Marketing | `previewAudience`, `draftCampaign` | Marketing |
| Compliance | `retrieveLegalSource`, `recordFinding` | Compliance |

## Depends On

- Domain facades and platform `events`.

## Emits / Consumes

- Emits: `tool.invoked`, `tool.failed`, `tool.denied`.
- Consumes: agent run context.

## Hard Rules

1. Deny by default; grants are explicit per agent and version.
2. Pricing and payment tools are unavailable to unapproved agents.
3. Consent and legal restrictions are enforced before the call, not after.
4. Every side-effecting call carries an idempotency key.
5. Tool output is schema-validated before it reaches the model.
6. A denied call is recorded as an audit event.

## Target Layout

```text
tools/
  ARCHITECTURE.md
  domain/            # tool descriptor, grant, policy contracts
  application/       # invoke, authorize, record
  infrastructure/    # registry storage, rate limiter
  api/               # internal invocation transport
```
