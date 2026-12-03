# FQLABS AI Agent Platform Architecture — v2.0

> **Status:** Proposed target architecture. This document records the recommended scalable design; it does not imply that all components are implemented.
>
> **Scope:** A shared platform for the current Enquiry-to-Quotation AI + HITL workflow and future Marketing AI and Legal & Compliance AI agents, including large-corpus RAG, deterministic commercial operations, human approvals, payments, and live operational visibility.

---

## 1. Objectives

Version 2.0 must support:

1. The existing enquiry journey from omnichannel intake through quotation, negotiation, acceptance, sample requirements, Razorpay payment, order confirmation, thank-you messaging, LIMS handoff, and live admin status.
2. Marketing AI for consent-safe audience selection, grounded content generation, campaign approval, delivery, and performance learning.
3. Legal & Compliance AI for jurisdiction-aware retrieval, clause/risk analysis, regulatory mapping, evidence-backed findings, and mandatory human review.
4. A growing document corpus without coupling document ingestion to interactive customer response times.
5. Consistent tenant isolation, human approval, auditability, evaluation, and cost control across all agents.

### Primary architectural decision

Build **one shared agent platform with domain-specific agents**, not three independent AI products. Retain a **modular monolith with asynchronous workers** until measured scale justifies service extraction.

---

## 2. Guiding Principles

1. **Shared platform, separate domain authority.** Retrieval, HITL, audit, model routing, and agent execution are shared; domain data, policies, tools, and decisions remain isolated.
2. **Deterministic systems own consequential state.** Pricing, GST, discounts, payments, consent, order state, and compliance release cannot be decided by free-form LLM output.
3. **AI is grounded and typed.** Material AI outputs use structured schemas, retrieval filters, citations, confidence, and validation.
4. **HITL is a platform capability.** Approval queues, SLA escalation, context snapshots, and resume-after-approval are implemented once.
5. **Ingestion is asynchronous.** Large documents never block customer-facing requests.
6. **Events are integration contracts.** Modules communicate through narrow facades and idempotent events, not unrestricted cross-module database access.
7. **Scale by evidence.** Introduce dedicated vector databases, streaming platforms, or microservices only after operational measurements justify them.

---

## 3. Target System Context

```mermaid
flowchart TB
    C[Customer / Staff / Admin]
    CH[WhatsApp / Email / Web]
    GW[Omnichannel Gateway & Inbox]
    ORCH[Conversation & Case Orchestrator]

    EQ[Enquiry & Sales AI]
    MK[Marketing AI]
    LC[Legal & Compliance AI]

    RT[Shared Agent Runtime]
    RAG[Knowledge & RAG Service]
    HITL[Shared HITL Service]
    TOOLS[Domain Tool Registry]
    POLICY[Policy & Permission Middleware]

    CAT[Catalog & MDM]
    QUOTE[Quotation & Negotiation]
    PAY[Deterministic Commerce: Pricing / GST / Razorpay / Orders]
    MKT[Marketing Campaign Service]
    LEGAL[Compliance Rules & Review Service]

    DB[(PostgreSQL + pgvector + RLS)]
    OBJ[(Object Storage)]
    REDIS[(Redis)]
    JOBS[Job Queue + Transactional Outbox]
    OBS[Audit / Traces / Evals / Cost Metrics]
    DASH[Live Admin Dashboard]

    C --> CH --> GW --> ORCH
    ORCH --> EQ
    ORCH --> MK
    ORCH --> LC
    EQ --> RT
    MK --> RT
    LC --> RT
    RT --> RAG
    RT --> HITL
    RT --> TOOLS
    RT --> POLICY
    TOOLS --> CAT
    TOOLS --> QUOTE
    TOOLS --> PAY
    TOOLS --> MKT
    TOOLS --> LEGAL
    RAG --> DB
    RAG --> OBJ
    RT --> REDIS
    ORCH --> JOBS
    PAY --> JOBS
    MKT --> JOBS
    LEGAL --> JOBS
    JOBS --> DASH
    RT --> OBS
    HITL --> OBS
```

The initial deployable units remain small:

- **Next.js application:** dashboard, APIs, webhooks, and module facades.
- **Worker processes:** ingestion, embeddings, campaigns, timers, notifications, payment reconciliation, and event handlers.
- **PostgreSQL:** transactional truth, RLS tenant isolation, lexical retrieval, and pgvector embeddings.
- **Redis:** locks, rate limits, ephemeral orchestration state, and caching.
- **Object storage:** source documents, generated PDFs, receipts, and immutable artifacts.

---

## 4. Domain Boundaries

| Domain | Responsibility | Authority and restrictions |
| --- | --- | --- |
| Identity & Tenancy | Labs, branches, users, roles, credentials | Owns RBAC and RLS context |
| Omnichannel Inbox | Messages, threads, templates, delivery, opt-in | Owns customer communication |
| Knowledge / RAG | Document registry, parsing, chunking, embeddings, retrieval | Supplies grounded evidence, not final decisions |
| Catalog & MDM | Products, parameters, categories, common-test sets, service bundles | Returns canonical IDs only |
| Enquiry & Quotation | Intake, scoping, tiers, versions, responses, negotiation cases | Never calculates final price in LLM text |
| Commerce | Fees, GST, discounts, Razorpay, orders | Sole authority for money and order state |
| Marketing | Audiences, campaigns, generated content, scheduling | Cannot override consent or bypass approval |
| Legal & Compliance | Regulatory retrieval, clause analysis, findings, evidence packs | Advisory only until authorized human review |
| HITL | Approval tasks, roles, SLA, context snapshots, resume | Shared across all agent domains |
| Observability | Audit, traces, evaluations, usage and cost | Append-only operational evidence |

Cross-module access uses public facades or events. Direct writes to another module's tables are prohibited.

---

## 5. Knowledge and Large-Corpus RAG Architecture

### 5.1 Asynchronous ingestion

```mermaid
flowchart LR
    U[Upload / Connector] --> V[Validation & Checksum]
    V --> R[Document Registry]
    R --> Q[Ingestion Job Queue]
    Q --> P[Parser Adapter]
    P --> K[Type-Aware Chunking]
    K --> M[Metadata Enrichment]
    M --> E[Batch Embedding]
    E --> I[Vector + Lexical Index]
    I --> QC[Ingestion Quality Checks]
    QC --> PUB[Published Corpus Version]
```

The document registry is the source of truth for lifecycle and publication:

```text
documents:
  id, lab_id, domain, document_type, title, source_uri, checksum,
  version, status, jurisdiction, effective_from, effective_to,
  parser_version, chunker_version, embedding_model, published_at
```

Processing states should include `UPLOADED`, `PROCESSING`, `REVIEW_REQUIRED`, `PUBLISHED`, `FAILED`, and `ARCHIVED`.

### 5.2 Type-aware processing

| Corpus | Processing emphasis |
| --- | --- |
| Product / service documents | Product, category, parameters, regulatory track, canonical IDs |
| Historical quotations | Business type, product, reason, package, approved version, outcome |
| Marketing / brand material | Brand voice, audience, channel, approved claims, prohibited claims |
| Laws / regulations / contracts | Jurisdiction, statute/standard, clause, version, effective dates, citation location |

PDF, DOCX, XLSX, HTML, Markdown, text, and OCR inputs use separate parser adapters behind one interface. A failed page, table, or OCR region is recorded for review rather than silently discarded.

### 5.3 Retrieval contract

Every agent uses the same retrieval API with mandatory tenant and domain filters:

```json
{
  "labId": "lab_123",
  "agent": "enquiry",
  "query": "basic common tests for this product category",
  "filters": {
    "productId": "013",
    "documentType": "service_catalog",
    "corpusStatus": "PUBLISHED"
  },
  "topK": 12
}
```

The response contains chunks, canonical metadata, document versions, citation locations, lexical/vector scores, reranker scores, and the corpus version used.

### 5.4 Retrieval rules

- Apply `lab_id` isolation before semantic ranking.
- Combine pgvector similarity, BM25/PostgreSQL FTS, metadata filters, and reranking.
- Keep logical collections separate: service knowledge, historical quotations, marketing content, and legal/regulatory material.
- Marketing cannot retrieve margin, pricing-firewall, or restricted legal material.
- Enquiry cannot present uncited statutory claims as fact.
- Legal responses must resolve the active jurisdiction and effective document version.
- Expired or superseded documents are excluded by default but remain auditable.
- Retrieval and answer evaluation datasets are maintained per domain before corpus expansion.

### 5.5 Technology policy

Start with **PostgreSQL + pgvector + object storage + existing workers**. Do not add a dedicated vector database merely because file count is high. Reassess using measured ingestion latency, query latency, index size, recall, and operational cost.

---

## 6. Shared Agent Runtime

Each agent is a versioned configuration plus a domain workflow, not a standalone prompt.

```text
AgentDefinition:
  id, domain, version, model_policy,
  allowed_tools[], retrieval_scopes[],
  output_schemas[], hitl_gates[], prompt_versions[]
```

### Runtime responsibilities

- Conversation/case state-machine execution and checkpoints.
- Typed tool invocation through a central registry.
- Structured output validation with Zod/JSON Schema.
- Policy middleware for RLS, consent, pricing, legal review, and tool permissions.
- Model routing: inexpensive models for classification/extraction; stronger models for complex drafting and reasoning.
- Prompt, model, corpus, and tool-call provenance on every run.
- Retry, timeout, token budget, rate limit, and fallback behavior.

### Memory model

| Memory | Lifetime | Examples |
| --- | --- | --- |
| Turn | Current request | Current question or uploaded file |
| Conversation | One thread | Recent customer dialogue |
| Case | Quote, order, campaign, or legal matter | H5 negotiation rounds and rejection history |
| Customer | Long-lived profile | Preferences, previous quotes, consent |
| Organization | Versioned knowledge | SOPs, catalog, brand rules, regulations |

Case memory is persisted independently of the LLM context window. Re-entry into negotiation therefore loads a context snapshot instead of replaying the entire workflow.

---

## 7. Shared Human-in-the-Loop Service

```text
hitl_tasks:
  id, lab_id, domain, case_type, case_id, gate_code,
  assigned_role, payload_json, context_snapshot_json,
  status, sla_due_at, decided_by, decision_json, created_at
```

The service provides:

- Role-scoped queues and assignment.
- Immutable context snapshots and supporting evidence.
- SLA timers, reminders, and escalation.
- Approve, reject, counter, edit, and send-back decisions as typed actions.
- Workflow resume from a persisted checkpoint.
- Append-only decision audit.

The same service supports enquiry gates H1–H5, campaign approval, and legal/compliance review. Domain-specific decision schemas differ; queue and audit mechanics do not.

---

## 8. Deterministic and Probabilistic Boundary

### AI may

- Classify intent and rejection reasons.
- Extract entities and requested services.
- Retrieve and cite evidence.
- Recommend Standard, Custom, or Basic packages.
- Draft quotations summaries, campaigns, findings, and customer messages.
- Summarize case history for human reviewers.

### AI may not

- Compute final prices, tax, or discounts.
- Authorize a commercial concession.
- Change consent or opt-out state.
- Mark a payment captured without a verified provider webhook.
- Declare legal compliance or approve regulated claims autonomously.
- Bypass an assigned human approval gate.

### Payment integrity

- Razorpay order amount comes only from the immutable last-approved `quotation_version.grand_total`.
- The backend creates the Razorpay order; the browser/client never supplies authoritative pricing.
- Razorpay webhooks are HMAC-SHA256 verified and idempotently reconciled before an order becomes `PAID` or `CONFIRMED`.

---

## 9. Domain Agent Designs

### 9.1 Enquiry & Sales AI

The current target workflow is documented visually in `fqlabs-enquiry-to-quotation-workflow.html`.

```text
Intake → Verification (H1) → Product/Regulatory Map
→ Standard / Custom / Basic recommendation
→ Unfamiliar/New item scoping (H2)
→ Deterministic pricing and GST → Initial commercial approval (H3 if required)
→ Immutable quote and dispatch → 3-day follow-up
→ Accept / Edit / Reject
```

Rejection and closure rules:

- First rejection is classified as Pricing, Services, or Other; Other preserves the customer's typed reason.
- Pricing captures the customer's target price and calculates the requested discount percentage for an admin brief; the AI never promises it.
- Services supplies better or least-matching alternatives for admin selection.
- H5 is the single negotiation and counter-quote approval gate.
- H5-approved counter-quotes dispatch directly through the quotation dispatch node; they do not rebuild through initial pricing/store stages.
- Repeat counter-quote rejection returns directly to H5 with full context memory.
- Negotiation stops after three rounds and escalates to H4.
- Only full quotation acceptance or PO triggers package/sample confirmation and the required-sample request.
- Razorpay uses the last approved quotation total.
- Payment capture triggers order confirmation, WhatsApp/Email thank-you and receipt, live admin status, and LIMS handoff.

### 9.2 Marketing AI

Recommended workflow:

```text
Goal / brief → consent-safe audience → grounded content draft
→ policy/claim checks → human campaign approval → scheduled delivery
→ delivery/engagement events → performance summary → approved learning loop
```

Constraints:

- Reuse existing consent supremacy and approved-template enforcement.
- Generated content never silently becomes a live campaign.
- Audience and content recommendations use separate typed schemas.
- Performance learning updates recommendations only after validation; it must not autonomously rewrite policy or consent rules.

### 9.3 Legal & Compliance AI

Recommended workflow:

```text
Matter intake → jurisdiction/document resolution → legal RAG retrieval
→ clause/obligation/risk extraction → cited findings and confidence
→ mandatory authorized review → approved response/evidence pack
```

Constraints:

- Every material finding carries source, clause/page, version, and effective date.
- Conflicting or missing sources trigger clarification or human review.
- The agent produces findings and recommendations, not an autonomous legal determination.
- Prompts, sources, findings, edits, and final approvals are retained for audit.

---

## 10. Events and Workflow Integration

Use a **transactional outbox plus job queue** before introducing Kafka or NATS.

```text
Domain transaction → outbox row → worker → idempotent handlers → projections/notifications
```

Core events include:

- `inquiry.received`
- `document.uploaded`, `document.published`, `document.failed`
- `hitl.task.created`, `hitl.task.decided`
- `quotation.approved`, `quotation.sent`, `quotation.accepted`, `quotation.rejected`
- `sample.requested`
- `payment.link_sent`, `payment.captured`, `payment.failed`
- `order.confirmed`
- `campaign.approved`, `campaign.sent`
- `legal.review.requested`, `legal.review.approved`

Every event has an ID, tenant, aggregate, schema version, occurrence time, and idempotency key. Consumers record processed event IDs. Failed handlers retry with backoff and eventually enter a dead-letter queue.

The live admin dashboard initially consumes these events through SSE or WebSocket projections; no separate real-time platform is required initially.

---

## 11. Data Architecture

### 11.1 Storage classes

| Data | Store |
| --- | --- |
| Tenants, users, customers, cases, quotes, orders | PostgreSQL transactional schemas |
| Documents, chunks, embeddings, corpus metadata | PostgreSQL + pgvector |
| Source files, quotation PDFs, receipts | Object storage |
| Locks, rate limits, ephemeral state, caches | Redis |
| Outbox, jobs, delivery and audit records | PostgreSQL / queue-backed persistence |

### 11.2 Core commercial records

- `quotations`: identity, customer, active version, lifecycle status, follow-up stage.
- `quotation_versions`: immutable commercial snapshot, totals, sampling fields, PDF, approver.
- `quotation_items`: canonical product/parameter IDs and `STANDARD | CUSTOM | BASIC` selection.
- `quotation_negotiations`: round, `PRICING | SERVICES | OTHER`, target, requested/approved discount, service change, Other reason, H5 decision.
- `sample_requests`: accepted version, sample count, weight, delivery mode, sampling party, location, status.
- `orders`: accepted version, total, and `AWAITING_PAYMENT | PAID | CONFIRMED | SAMPLE_PENDING | ACCESSED | CLOSED` state.
- `payments`: provider IDs, amount, currency, status, webhook hash, capture time.
- `order_status_events`: append-only status events projected to the live dashboard.

### 11.3 Tenant and version rules

- Every business and knowledge record carries `lab_id`; branch scope is added where applicable.
- RLS is enforced inside the transaction that establishes tenant context.
- Quotes, source documents, corpus versions, prompt versions, and approvals are immutable or append-only where audit requires it.
- Legacy identifiers remain alias mappings rather than overwriting canonical MDM records.

---

## 12. Security, Privacy, and Governance

- Deny tools by default; grant each agent only its domain tools and retrieval scopes.
- Encrypt provider credentials and PII at rest; use TLS in transit.
- Verify WhatsApp, email-provider, Razorpay, and internal webhook signatures.
- Maintain DPDP consent and opt-out enforcement before automated messaging.
- Apply rate limits and idempotency to inbound webhooks and outbound actions.
- Do not use customer data for external model training.
- Redact or restrict sensitive content in logs and model traces.
- Record prompt, model, corpus, tool calls, human edits, and final decision for material AI actions.
- Review legal/compliance sources for provenance, jurisdiction, and effective dates before publication.

---

## 13. Observability, Evaluation, and Cost Control

Track four levels separately:

1. **System:** queue latency, failures, retries, webhook lag, API latency, database/index health.
2. **Retrieval:** recall@k, citation coverage, stale-document rate, no-hit rate, filter correctness.
3. **Agent:** extraction accuracy, schema failures, hallucination rate, escalation rate, approval/edit rate.
4. **Business:** quote turnaround, acceptance, negotiation rounds, payment conversion, campaign engagement, legal review turnaround.

Every agent run records model, token usage, latency, retrieval IDs, prompt version, tools, output validation, and estimated cost. Evaluation suites run before prompt/model/corpus promotion. Cost controls include model routing, retrieval limits, context compression, caching, batch embeddings, and per-domain budgets.

---

## 14. Suggested Code Organization

```text
src/
  modules/
    identity/
    inbox/
    knowledge/        # registry, ingestion, retrieval
    catalog/
    enquiry/
    quotation/
    commerce/         # pricing, GST, Razorpay, orders
    marketing/
    compliance/
    hitl/
    observability/
  platform/
    agent-runtime/
    tools/
    prompts/
    evals/
    events/
    jobs/
```

Each module exposes a narrow facade. Shared platform code contains no domain business decisions. Domain modules cannot import another domain's persistence internals.

### 14.1 Repository Scaffold

This structure is materialized in the branch as documentation-only boundaries. See [`src/ARCHITECTURE.md`](../../src/ARCHITECTURE.md) for the index, status legend, and current-to-target mapping. Every module and platform service has an `ARCHITECTURE.md` describing its ownership, public facade, events, hard rules, and migration notes. The scaffold contains **no implementation code**; existing files remain unchanged.

---

## 15. Delivery Sequence

### Phase 1 — Harden the current base

- Preserve existing enquiry, inbox, marketing, and catalog behavior.
- Add shared HITL tasks, outbox events, and agent-run audit records.
- Represent the approved enquiry workflow as a versioned state machine.

### Phase 2 — Build the RAG platform

- Add document registry, asynchronous ingestion, embeddings, metadata, citations, and corpus publication.
- Place existing KB search behind the shared retrieval contract.
- Add retrieval and answer evaluations.

### Phase 3 — Implement quotation and commerce runtime

- Implement deterministic pricing/GST, quote versions, negotiation case memory, direct H5 counter-quote dispatch, Razorpay, orders, and live status projections.

### Phase 4 — Marketing AI

- Reuse consent, inbox, knowledge, HITL, and idempotent campaigns.
- Add grounded content generation, audience recommendations, and performance evaluation.

### Phase 5 — Legal & Compliance AI

- Establish a separate legal corpus and jurisdiction/effective-date metadata.
- Add cited clause/risk extraction and mandatory authorized review.

### Phase 6 — Measured scale-out

- Add read replicas, partition large tables, and scale workers by queue.
- Extract high-load ingestion/retrieval workers before considering broader service decomposition.
- Reassess streaming, vector infrastructure, Kubernetes, or multi-region deployment only from operational evidence.

---

## 16. Explicit Non-Goals for v2.0 Initial Delivery

- Three independent agent codebases.
- A single mega-prompt containing all business rules.
- Synchronous parsing/embedding of large documents during customer requests.
- Unfiltered cross-tenant or cross-domain vector retrieval.
- Autonomous legal approval, campaign publication, discounting, or payment confirmation.
- Premature microservices, Kubernetes, Kafka, or a dedicated vector database without measured need.

---

## 17. Architecture Decisions Summary

| Decision | v2.0 position |
| --- | --- |
| System shape | Modular monolith plus asynchronous workers |
| Agent strategy | One shared runtime, separate domain agents and permissions |
| Knowledge | Shared RAG platform with tenant/domain/version filters and citations |
| Primary data platform | PostgreSQL + pgvector + RLS |
| Human control | Shared HITL service with SLA, context snapshots, and resume |
| Integration | Transactional outbox and idempotent events |
| Commercial truth | Deterministic pricing, GST, negotiation approval, Razorpay reconciliation |
| Live operations | Event-backed SSE/WebSocket dashboard projections |
| Expansion | Marketing and Legal AI reuse platform services without sharing unrestricted authority |
| Scaling | Measurement-driven, starting with ingestion/retrieval workers |
