# CFLabs OS — System Design (Authoritative)

Promoted from [2026-11-24-base-plan-v1.design.md](file:///c:/Users/lenovo/Documents/GitHub/cosmiq%20os/cflabs-os/tasks/2026-11-24-base-plan-v1.design.md).
See also: [GLOSSARY.md](file:///c:/Users/lenovo/Documents/GitHub/cosmiq%20os/cflabs-os/GLOSSARY.md) and [ADR-0001](file:///c:/Users/lenovo/Documents/GitHub/cosmiq%20os/cflabs-os/docs/adr/0001-platform-foundation.md).

## Architecture Overview

CFLabs OS is a **Bounded-Context Modular Monolith** built on **Next.js App Router (TypeScript)** + **Neon PostgreSQL** + **`pg-boss`** worker, using Hexagonal Ports & Adapters across 9 vertical modules (`identity`, `catalog`, `crm`, `inbox`, `enquiry`, `leads`, `marketing`, `sync`, `observability`).

## Non-Negotiable Security Boundaries

1. **Database Pricing Firewall:** Runtime code connects exclusively as `cflabs_app_role` (`NOSUPERUSER NOBYPASSRLS`), which has privileges on `core.*` only and **zero grants** on the isolated `pricing` schema (reserved for the Pro Plan Quotation worker).
2. **Multi-Lab Row-Level Security:** Every Lab-scoped table in `core` enforces `lab_id = NULLIF(current_setting('app.current_lab_id', true), '')::uuid` via `withLabTransaction(pool, scope, fn)`.
3. **No Ambient Authority:** Every use case receives an explicit `LabScope { labId, actorId, role }` and narrow port dependencies.
