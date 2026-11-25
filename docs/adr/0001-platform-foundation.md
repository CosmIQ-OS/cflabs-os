# ADR-0001: Platform Foundation for CFLabs OS

**Status:** Accepted
**Date:** 2026-11-24

## Decision

Build **CFLabs OS** fresh in `cflabs-os/` as a **focused custom TypeScript modular monolith** (Next.js/React or TypeScript web/API + PostgreSQL + AI SDK + Meta WhatsApp Cloud API + Brevo) using **managed webhook plumbing** for inbound email (e.g., Brevo Inbound Parse rather than a custom IMAP/SMTP server) and a **background job queue** for campaigns and AWS read-only sync.

We explicitly choose **not** to build on top of Chatwoot (or workflow tools like Dify/n8n).

## Context

CFLabs OS starts with the **Base Plan** (Enquiry AI + Marketing AI at Rs 15,000/mo for a Kerala food-lab pilot) and expands into the **Pro Plan** (Legal Verification Agent + Quotation Agent with a hard DB-level Pricing Firewall) and **Phase 3 multi-lab scaling**.

Only 1 of the 9 planned admin modules is a support inbox; the other 8 (Customers, Leads, Verification, Quotations, Marketing, Catalog/Intake, Knowledge Base, Analytics) are custom vertical SaaS workflows. The system must also be polished enough to demo to prospective labs and serve as a clean software design reference build.

## Considered Options

1. **Option A — Extend Chatwoot + Custom AI Backend:** Gives a mature omnichannel inbox and native mobile apps fast, but introduces a dual stack (Ruby on Rails + Vue + Redis + Sidekiq alongside our AI backend), split staff UI across two apps, dual-database sync complexity, and heavier per-lab ops overhead.
2. **Option B/C — Focused Custom TypeScript Modular Monolith + Managed Channel/Job Plumbing (Chosen):** Single cohesive TypeScript + PostgreSQL codebase with clean port/adapter boundaries (`ChannelPort`, `EmailPort`, `SyncPort`, `LlmPort`), unified lab dashboard with a mobile-responsive web inbox, native PostgreSQL role/schema isolation for the Pricing Firewall, and `lab_id` + RLS readiness for Phase 3 multi-tenancy.
3. **Option C (Ruled Out) — Low-code AI/CRM Platforms (Dify, n8n, Twenty):** Poor fit for hard DB-level Pricing Firewall, custom lab RBAC, or omnichannel WhatsApp + Email inbox workflows.

## Consequences

**Positive**
- **Hard Pricing Firewall by design:** PostgreSQL schema/role separation (`enquiry_role` has zero grants on future `pricing`/`quotations` schemas; Quotation service holds zero customer-channel credentials).
- **One unified customer-demoable UI:** Inbox (with human takeover), Marketing, Catalog/Intake, and future Verification/Quotations share one auth/RBAC system and design language.
- **Lean unit economics:** Single web/API app + managed Postgres fits the Rs 15,000/mo Base Plan margin.
- **Clean software design:** Hexagonal / modular monolith boundaries without fighting a third-party Rails monolith.

**Trade-offs & Limitations**
- **Channel edge cases are our responsibility:** We must handle WhatsApp 24-hour session windows, template status webhooks, delivery receipts, and email thread headers (`In-Reply-To` / `References`) cleanly behind channel adapters.
- **Scoped v1 Inbox:** No native iOS/Android push app or full Zendesk-style SLA/CSAT suite in v1 — mobile-responsive web inbox only.

## Reversal Condition

Reopen this decision (and consider attaching Chatwoot strictly as a headless/external inbox via API + webhooks) if:
1. Pilot or early paying labs require **native mobile push apps and full multi-team helpdesk features** (SLAs, round-robin routing, CSAT) that would divert >30% of engineering time away from core lab workflows (Marketing, Legal Verification, Quotations), **or**
2. Maintaining WhatsApp Cloud API + inbound email threading becomes a recurring reliability bottleneck that blocks pilot delivery.
