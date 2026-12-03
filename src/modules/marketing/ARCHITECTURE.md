# Marketing AI — Architecture

**Status:** Existing (campaign core) + Target (AI generation and approval)

## Purpose

Owns consent-safe audiences, templates, campaigns, grounded content generation, scheduling, delivery, engagement tracking, and approved performance learning.

## Owns

- `templates` and template approval state
- Consent evaluation and audience resolution
- `campaigns` and per-recipient delivery state
- Content drafts and claim checks
- Campaign scheduling and idempotent launches
- Delivery, engagement, and unsubscribe events
- Performance summaries and learning recommendations

## Public Facade (intended)

- Preview audience counts under consent rules.
- Generate a grounded campaign draft from goal and brand material.
- Request human campaign approval through `hitl`.
- Launch an approved campaign idempotently.
- Retry failed recipients.
- Return performance summaries and recommendations.

## Depends On

- `identity`, `inbox`, `knowledge` (brand/approved claims), `hitl`
- Platform `agent-runtime`, `tools`, `prompts`, `evals`, `jobs`

## Emits / Consumes

- Emits: `campaign.draft.created`, `campaign.approval.requested`, `campaign.approved`, `campaign.sent`, `campaign.engagement.recorded`.
- Consumes: `hitl.task.decided`, delivery/unsubscribe webhooks.

## Hard Rules

1. Never dispatch to contacts with `opted_out` or `unknown` consent.
2. Never launch WhatsApp broadcasts with an unapproved template.
3. Generated content never becomes a live campaign without human approval.
4. Never duplicate a broadcast for the same `idempotencyKey`.
5. Never retrieve pricing, margin, or restricted legal material.
6. Learning may adjust recommendations only; it cannot rewrite consent or policy.

## Current Implementation

- `domain.ts`: `evaluateAudienceConsent`, `assertTemplateReadyForLaunch`, `renderTemplate`.
- `index.ts`: RBAC, RLS, preview counts, idempotent launch, retry, Brevo events.

## Target Layout

```text
marketing/
  ARCHITECTURE.md
  domain/            # consent, template, campaign, claim policies
  application/       # draft, approve, launch, measure
  infrastructure/    # provider adapters, persistence
  api/               # campaign and webhook transports
```

## Migration Notes

- Add `campaign.approval.requested` through shared `hitl`.
- Add knowledge-grounded generation with prohibited-claim checks.
- Keep consent and template enforcement ahead of every send path.
