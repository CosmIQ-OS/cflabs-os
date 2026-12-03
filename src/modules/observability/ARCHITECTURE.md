# Observability & Audit — Architecture

**Status:** Existing

## Purpose

Provides append-only operational evidence: audit logs, agent runs, prompt/model/corpus provenance, tool calls, evaluation results, cost metrics, and business KPIs.

## Owns

- Audit log records for material actions
- Agent run records and provenance
- Tool-call and retrieval records
- Evaluation results and promotion decisions
- Token, latency, and cost metrics
- Business metric projections (quote turnaround, acceptance, payment conversion, campaign engagement, legal review time)

## Public Facade (intended)

- Record an audited action with actor, tenant, and subject.
- Record an agent run with model, prompt, corpus, tools, and validation result.
- Record retrieval quality and eval outcomes.
- Query traces and cost by domain, tenant, and time window.
- Expose dashboard metrics.

## Depends On

- Infrastructure storage and metric backends.
- Receives data from every module; depends on none for business decisions.

## Emits / Consumes

- Emits: none required (terminal sink).
- Consumes: audit, run, retrieval, and evaluation records from all modules and platform services.

## Four Measurement Levels

1. **System:** queue latency, failures, retries, webhook lag, API and DB health.
2. **Retrieval:** recall@k, citation coverage, stale-document rate, no-hit rate, filter correctness.
3. **Agent:** extraction accuracy, schema failures, hallucination rate, escalation rate, approval/edit rate.
4. **Business:** quote turnaround, acceptance, negotiation rounds, payment conversion, campaign engagement, legal turnaround.

## Hard Rules

1. Audit records are append-only.
2. Sensitive content is redacted before logging.
3. Every material AI action records prompt, model, corpus, and tool provenance.
4. Cost is attributed per domain and tenant.
5. Eval results are retained before prompt/model/corpus promotion.

## Current Implementation

- `index.ts`: observability facade and audit helpers.
- `observability.test.ts`: behavior tests.

## Target Layout

```text
observability/
  ARCHITECTURE.md
  domain/            # audit, run, metric, eval contracts
  application/       # record and query use cases
  infrastructure/    # storage and metric adapters
  api/               # dashboards and exports
```

## Migration Notes

- Extend existing audit to agent runs and retrieval traces.
- Add per-domain cost and eval dashboards.
- Keep PII redaction at the recording boundary.
