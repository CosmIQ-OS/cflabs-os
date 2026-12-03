# CFLabs OS (FQLABS) — Production Tech Stack Recommendation (Fast & Scalable)

- **Target Scope:** Production implementation of the 10-screen Admin & Director UI + Customer View modal defined in [fqlabs-raw-ui-prototype.md](./fqlabs-raw-ui-prototype.md)
- **Baseline Foundation:** Builds directly on [ADR-0001: Platform Foundation](../adr/0001-platform-foundation.md) and the existing `cflabs-os` codebase (Next.js 15, React 19, TypeScript, Drizzle ORM, PostgreSQL RLS, Vercel AI SDK)
- **Goal:** Ship fast for the Kerala pilot (₹15,000/mo Base Plan unit economics) and scale cleanly to 100+ multi-branch labs without a rewrite

---

## 1. Executive Verdict

**Do not rewrite or split into microservices.**

The existing **Next.js 15 + TypeScript + PostgreSQL (Drizzle + RLS) modular monolith** is already the fastest and most scalable foundation for FQLABS. To take the 10-screen wireframe prototype to production:

1. **Keep** the modular monolith core, PostgreSQL RLS multi-tenancy, and Vercel AI SDK (`@ai-sdk/google`).
2. **Add** 6 targeted production layers currently missing from `package.json` (UI primitives/tables, real-time SSE, `pgvector` hybrid RAG, integer-paise deterministic pricing + PDF generation, R2/S3 object storage, and Razorpay webhook reconciliation).
3. **Align** background jobs (`pg-boss` vs. Vercel Workflow/Inngest) with the chosen hosting topology.
4. **Defer** premature distributed infrastructure (Kafka, self-hosted Temporal, separate Python AI services, standalone vector DBs) until scale actually requires them.

---

## 2. High-Level System Architecture

```mermaid
flowchart TB
    subgraph Channels["Customer Channels & Payments"]
        WA["Meta WhatsApp Cloud API"]
        Email["Brevo Email / Inbound Parse"]
        RZP["Razorpay Orders & Webhooks"]
    end

    subgraph App["CFLabs OS Modular Monolith (Next.js 15 + TypeScript)"]
        UI["Admin (7) + Director (3) + Customer View<br/>shadcn/ui • TanStack Query/Table • RHF"]
        API["Route Handlers & Server Actions<br/>Zod Validation • RBAC • SSE Stream"]
        AI["Enquiry AI (Vercel AI SDK + Gemini 2.5)<br/>Intake • Taxonomy • RAG • Label OCR"]
        Pricing["Deterministic Pricing & PDF Engine<br/>Integer-Paise GST • @react-pdf/renderer"]
        WF["Durable Workflows & Timers<br/>72h Follow-Up • HITL SLAs • QLIMS Sync"]
    end

    subgraph Data["Data, Realtime & Storage (ap-south-1 Mumbai)"]
        PG[("PostgreSQL 16 + pgvector + RLS<br/>cflabs_app_role | cflabs_pricing_role<br/>Append-only SHA-256 audit_log")]
        Redis[("Upstash Redis<br/>Pub/Sub • Rate Limits • Locks")]
        Obj[("Cloudflare R2 / AWS S3<br/>Immutable Quote PDFs & Media")]
    end

    WA <--> API
    Email <--> API
    RZP <--> API
    UI <--> API
    API --> AI
    API --> Pricing
    API --> WF
    AI -->|"cflabs_app_role<br/>(ZERO pricing access)"| PG
    Pricing -->|"cflabs_pricing_role"| PG
    Pricing --> Obj
    WF --> PG
    API <--> Redis
```

---

## 3. Recommended Full-Stack Blueprint (Keep vs. Add)

| Layer | Recommended Technology | Status in Repo | Why It Fits FQLABS |
| :--- | :--- | :--- | :--- |
| **Web & API Core** | **Next.js 15 (App Router + Turbopack), React 19, TypeScript 5.8, Tailwind CSS v4** | **Keep** | Server Components keep initial loads fast across all 10 screens; shared TypeScript + Zod types eliminate frontend/backend drift. |
| **UI Primitives & Forms** | **shadcn/ui (Radix UI), TanStack Table, TanStack Query, React Hook Form** | **Add** | Built for dense operational UIs (3-tab Quotation Builder, filterable `H1`–`H5` approval queues, Catalog MDM, Audit Logs) with optimistic UI updates and minimal bundle overhead. |
| **Real-Time Updates** | **Server-Sent Events (SSE) + Upstash Redis Pub/Sub** *(or Ably/Pusher if pure serverless)* | **Add** | Live updates for Unified Inbox chat takeover, HITL SLA countdown badges, and the Director's Admin Activity Feed without running dedicated WebSocket infrastructure. |
| **Primary Database & Multi-Tenancy** | **PostgreSQL 16 (`ap-south-1` Mumbai) + Drizzle ORM + RLS** | **Keep** | Existing transaction-scoped `SET LOCAL app.current_lab_id` in `src/db/client.ts` is already safe under PgBouncer transaction pooling. Mumbai region ensures low latency and India DPDP Act 2023 residency. |
| **Hard Pricing Firewall** | **Dedicated Postgres Roles (`cflabs_app_role` vs. `cflabs_pricing_role`)** | **Harden** | Enforces zero Enquiry AI access to `pricing`/`quotations` schemas directly at the DB layer with zero extra microservice network hops. |
| **Historical Quote RAG** | **PostgreSQL `pgvector` (HNSW) + Full-Text Search (`tsvector`)** | **Add** | Powers *"How Handled Previously"* recommendations with hybrid semantic + exact parameter code matching inside the same Postgres cluster (inherits RLS and backups automatically). |
| **Deterministic Pricing & PDF** | **Shared Pure-TS Integer-Paise Engine + `@react-pdf/renderer`** | **Add** | Same pure TS module calculates `SGST 9% + CGST 9%`, `IGST 18%`, discounts, sundries, and Round Off in integer paise (never floating point) for both live browser preview and server PDF generation. `@react-pdf/renderer` avoids heavy headless-Chrome containers. |
| **Object Storage** | **Cloudflare R2** *(or AWS S3 `ap-south-1`)* | **Add** | Stores immutable versioned quotation PDFs (`FQLAB/5291/26-v1.pdf`) and WhatsApp attachments with signed URLs and zero egress fees (R2). |
| **Durable Timers & Background Jobs** | **Vercel Workflow SDK / Inngest** *(if Vercel)* **OR `pg-boss`** *(if Container/VPS)* | **Align** | Drives 72-hour follow-up loops (auto-cancelled on customer reply), `H1`/`H2`/`H3`/`H5` SLA escalations, Day-6 `H4` alerts, and QLIMS 5.0 sync retries. |
| **AI & Multimodal OCR** | **Vercel AI SDK (`ai` + `@ai-sdk/google`) — Gemini 2.5 Flash & Pro** | **Keep** | Fast Malayalam/Hindi/English WhatsApp intake + product-label vision OCR on Flash; complex scoping on Pro; strict `generateObject` + Zod + DB foreign-key validation prevents hallucinated tests or prices. |
| **Payments** | **Razorpay (Orders / Payment Links + HMAC-SHA256 Webhooks)** | **Add** | Locks checkout total strictly to `quotation_version.grand_total_paise`; idempotent webhook handler transitions `AWAITING_PAYMENT → PAID → CONFIRMED` and triggers QLIMS sync. |
| **Omnichannel Messaging** | **Meta WhatsApp Cloud API + Brevo (Transactional Email & Inbound Parse)** | **Keep** | Already adapted in `src/modules/inbox/adapters/`; handles interactive tier pickers, PDF dispatch, and delivery/read receipts. |
| **ISO 17025 Audit Log** | **Append-only `audit_log` + SHA-256 Hash Chain + Postgres `REVOKE UPDATE/DELETE`** | **Harden** | Guarantees ALCOA+ / ISO 17025 §7.1 tamper evidence even if application credentials are compromised. |

---

## 4. Screen-to-Stack Mapping (All 10 Prototype Screens + Customer Modal)

| Screen | Key Technical Requirements | Primary Stack Components |
| :--- | :--- | :--- |
| **1. Unified Inbox (Chat + DB)** | Live WhatsApp/Email threads, AI confidence sidebar, Chat Takeover, `ask elements` replies | SSE + Redis Pub/Sub, TanStack Query, WhatsApp/Brevo adapters, Gemini 2.5 Flash |
| **2. HITL Approvals (`H1`–`H5`)** | Gate filtering, live SLA badges (`15m`/`30m`/`2h`), 1-click approve/counter-quote | TanStack Query optimistic mutations, Durable SLA escalation timers, RBAC middleware |
| **3. Quotation Builder & Live PDF Preview** | 3-tab form, instant GST/sundries recalculation, live deterministic PDF preview | React Hook Form + Zod, shared Integer-Paise Pricing Engine, `@react-pdf/renderer`, `cflabs_pricing_role` |
| **4. Quotations & 3-Day Follow-Up Tracker** | Immutable versions (`v1 → v2`), 72h durable timer, auto-cancel on reply | Drizzle immutable `quotation_versions`, Workflow/Inngest or `pg-boss` delayed jobs |
| **5. Samples & Razorpay Orders** | Sample requirement confirmation, Razorpay payment reconciliation, QLIMS 5.0 sync | Razorpay API + HMAC-SHA256 webhook route + idempotent outbox worker |
| **6. Customers & Onboarding CRM** | GSTIN validation, Kerala (`32`) vs. inter-state GST routing, `NEW_H1` queue | GSTN verification adapter, Drizzle CRM module, TanStack Table |
| **7. Catalog & Tax Rules (MDM)** | Canonical products/parameters, legacy QLIMS alias dedupe, effective-dated tax rules | Drizzle MDM tables, `pgvector` + `tsvector` index maintenance, TanStack Table |
| **8. Executive Overview & KPIs (Director)** | Revenue, conversion lift, open HITL count, discount policy compliance | Next.js Server Components + SQL aggregate views / materialized rollups |
| **9. Admin Activity Feed (Director)** | Real-time chronological stream of all Admin actions | SSE stream fed from transactional audit/activity inserts |
| **10. Immutable Audit Logs (Director)** | Append-only before/after JSON diff + SHA-256 chain verification | Postgres append-only table + TanStack Table with cursor pagination |
| **Customer View Modal / Portal** | WhatsApp tier picker, quote PDF review, Accept/Negotiate (`H5`), Razorpay checkout | Signed short-lived customer token routes, R2 signed PDF URL, Razorpay Checkout |

---

## 5. Critical Hosting Decision (Resolve the Vercel vs. `pg-boss` Split)

The repo currently contains both `.vercel/` config and a standalone `pg-boss` worker (`src/worker.ts`). Because `pg-boss` requires a persistent worker process, choose **one** of these two clean topologies:

### Option A — Serverless-First (Fastest to Ship & Auto-Scale)
- **Compute:** **Vercel** (`bom1` Mumbai region)
- **Database:** **Neon** or **Supabase Postgres** (`ap-south-1` Mumbai, pooled connection string)
- **Durable Jobs & Timers:** **Vercel Workflow SDK** or **Inngest** (replaces `pg-boss` so 72h follow-ups, HITL SLA timers, and QLIMS sync run durably with zero worker ops)
- **Realtime & Cache:** **Upstash Redis** (Pub/Sub + SSE)
- **Storage:** **Cloudflare R2**
- **Best for:** Small team shipping fastest with zero DevOps and instant preview environments.

### Option B — Container-First (Lowest Fixed Cost & Maximum Data Control)
- **Compute:** **AWS ECS / Railway / Fly.io** (`ap-south-1` Mumbai) running 2 small containers from the same repo: `web` (`next start`) + `worker` (`npm run worker`)
- **Database:** **AWS RDS PostgreSQL 16** (`ap-south-1` Mumbai)
- **Durable Jobs & Timers:** Keep **`pg-boss`** + Postgres Transactional Outbox
- **Realtime:** Native Postgres `LISTEN/NOTIFY` → Next.js SSE (add Redis Pub/Sub only when scaling past 2+ web replicas)
- **Storage:** **AWS S3 (`ap-south-1`)** or **Cloudflare R2**
- **Best for:** Predictable ₹15,000/mo lab unit economics, strict single-cloud India DPDP residency, and easy VPN/private-link bridging to legacy Lakshya QLIMS 5.0.

---

## 6. What to Explicitly Skip in Phase 1 (Avoid Premature Complexity)

Although enterprise blueprints reference distributed brokers and orchestrators, **skip these until 50+ active labs**:

1. **Kafka / NATS JetStream** — Postgres Transactional Outbox + `pg-boss` (or Inngest/Workflow) handles 100k+ quotations/month cleanly.
2. **Self-hosted Temporal.io** — High operational burden; only adopt if downstream multi-week LIMS bench workflows become complex.
3. **Separate Python AI Microservice** — Adds network hops, duplicate auth, and schema drift; Vercel AI SDK in TypeScript covers Gemini tool-calling, structured output, and multimodal OCR directly.
4. **Standalone Vector DB (Pinecone / Qdrant)** — `pgvector` inside PostgreSQL keeps multi-tenant RLS isolation and transactional consistency in one place.
5. **Chatwoot / Low-Code CRM (Dify / n8n)** — Already ruled out in [ADR-0001](../adr/0001-platform-foundation.md) due to dual-stack overhead and Pricing Firewall incompatibility.

---

## 7. Packages to Install Next

```bash
# UI primitives, forms, tables & server-state caching
npm install @tanstack/react-query @tanstack/react-table react-hook-form @hookform/resolvers

# Deterministic PDF generation
npm install @react-pdf/renderer

# Payments & object storage (S3-compatible for R2 or AWS S3)
npm install razorpay @aws-sdk/client-s3 @aws-sdk/s3-request-presigner

# Optional (if choosing Option A / Vercel Serverless)
npm install @upstash/redis
```

*(Install `shadcn/ui` primitives selectively via `npx shadcn@latest add button tabs dialog sheet badge table command select` so you own the component source code cleanly.)*

---

## 8. Scaling Path (1 Lab → 200+ Multi-Branch Labs Without Rewrite)

| Stage | Scale | Infrastructure Adjustments |
| :--- | :--- | :--- |
| **Stage 1 (Pilot → 20 Labs)** | 1–20 labs, ~10k quotes/mo | Single modular monolith, single Postgres (`ap-south-1`) with RLS + `pgvector`, R2/S3, Workflow/Inngest or 1 `pg-boss` worker. |
| **Stage 2 (20 → 100 Labs)** | Regional expansion | Enable PgBouncer transaction pooling, add 1 Postgres read replica for Director Analytics & Audit Logs, scale web & worker replicas horizontally behind Redis Pub/Sub. |
| **Stage 3 (100+ Labs / Enterprise)** | High-volume multi-branch | Partition `messages` and `audit_log` by month, isolate PDF/AI/QLIMS workers into dedicated autoscale queues, and evaluate Temporal only if full bench-LIMS orchestration is added. |
