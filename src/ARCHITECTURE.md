# Source Architecture — v2.0 Scaffold

> **Status:** Architecture-only scaffold. This tree defines module and platform boundaries for the v2.0 AI Agent Platform. It contains documentation, not implementation code.

This folder structure implements the boundaries described in
[`docs/architecture/fqlabs-ai-agent-platform-architecture-v2.0.md`](../docs/architecture/fqlabs-ai-agent-platform-architecture-v2.0.md).

## Shape

```text
src/
  modules/                 Domain modules (business authority)
    identity/              Tenancy, users, roles, credentials, RLS context
    inbox/                 Conversations, messages, delivery, takeover
    knowledge/             Document registry, ingestion, retrieval (RAG)
    catalog/               Services, parameters, categories, MDM
    enquiry/               Enquiry intake and AI conversation orchestration
    quotation/             Quote lifecycle, versions, negotiation cases
    commerce/              Deterministic pricing, GST, Razorpay, orders
    marketing/             Templates, consent, audiences, campaigns
    compliance/            Legal/regulatory corpus, findings, review
    hitl/                  Shared human approval tasks and SLA
    observability/         Audit, traces, evaluations, cost
  platform/                Shared execution platform (no domain decisions)
    agent-runtime/         Agent definitions, state machines, model routing
    tools/                 Typed tool registry and policy middleware
    prompts/               Prompt registry and version provenance
    evals/                 Retrieval and agent evaluation suites
    events/                Transactional outbox and event contracts
    jobs/                  Worker queues and schedulers
```

## Boundary Rules

1. **A module owns its data.** No module reads or writes another module's tables directly.
2. **Cross-module calls use facades or events.** Facades are narrow, typed, and audited.
3. **Platform code contains no domain logic.** It executes agents; it does not price, approve, or decide compliance.
4. **Money and consequential state are deterministic.** LLM output can propose, never authorize.
5. **Every business and knowledge record carries `lab_id`.** RLS is enforced in the tenant transaction.
6. **Ingestion and campaign work run asynchronously.** Customer-facing requests never parse or embed documents.
7. **All material AI actions are versioned and auditable.** Prompt, model, corpus, tools, and human edits are recorded.
8. **Approvals use the shared `hitl` module.** Domain gates (H1–H5, campaign, legal) share queue mechanics, not decision schemas.

## Status Legend

| Status | Meaning |
| --- | --- |
| **Existing** | Behavior already implemented in the current branch; architecture doc records the target boundary. |
| **Partial** | Some code exists but does not yet meet the full v2.0 boundary. |
| **Target** | Boundary defined; implementation begins in a later phase. |

## Current to Target Mapping

| Target module | Current state | Migration note |
| --- | --- | --- |
| `identity` | Existing | Add shared HITL role mapping and agent service accounts. |
| `inbox` | Existing | Add SSE/WebSocket projection hooks for live operations. |
| `knowledge` | Partial (inside `catalog`) | Move document registry, async ingestion, embeddings, and retrieval out of `catalog`. |
| `catalog` | Existing | Keep services/parameters; hand document storage and retrieval to `knowledge`. |
| `enquiry` | Existing | Delegate quote lifecycle to `quotation` and pricing to `commerce`. |
| `quotation` | Target (inside `enquiry`) | Extract quote/version/negotiation state and case memory. |
| `commerce` | Target (inside `enquiry`/schema) | Own deterministic pricing, GST, Razorpay, orders, payments. |
| `marketing` | Existing | Add grounded content generation and campaign approval via `hitl`. |
| `compliance` | Target | New Legal & Compliance AI boundary. |
| `hitl` | Partial (workflow diagrams/spec) | Implement shared tasks, SLA, context snapshots, resume. |
| `observability` | Existing | Extend to agent runs, retrieval quality, cost, and eval results. |
| `platform/*` | Target | Introduce shared runtime, tools, prompts, evals, events, jobs. |

## Supporting Modules (outside the v2.0 core boundary)

| Module | Role | v2.0 position |
| --- | --- | --- |
| `crm` | Customer and contact records | Retained; consumed by enquiry, quotation, commerce |
| `leads` | Progressive lead capture | Retained; feeds enquiry cases |
| `sync` | External system readers and import | Retained; feeds `catalog` and `knowledge` |

These are existing supporting modules. They are not expanded in the v2.0 scaffold but must follow the same facade, tenant-isolation, and event rules.

## Dependency Direction

```text
app / api / worker
        │
        ▼
   modules (domain)
        │
        ▼
 platform (execution services)
        │
        ▼
 infrastructure (db, queue, storage, providers)
```

Domain modules may depend on platform services. Platform services must not depend on domain modules; they receive domain capabilities through registered tools.

## Related Documents

- [v2.0 target architecture](../docs/architecture/fqlabs-ai-agent-platform-architecture-v2.0.md)
- [Enquiry-to-Quotation architecture](../docs/architecture/fqlabs-enquiry-to-quotation-architecture.md)
- [Enquiry-to-Quotation workflow diagram](../docs/architecture/fqlabs-enquiry-to-quotation-workflow.html)
- [LIMS & HITL architecture](../docs/architecture/fqlabs-lims-hitl-architecture.md)
