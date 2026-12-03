# Platform — Architecture

**Status:** Target

The platform executes agents. It contains no pricing, approval, consent, or compliance decisions; those belong to domain modules and are exposed to agents as typed tools.

## Services

| Service | Responsibility |
| --- | --- |
| `agent-runtime/` | Agent definitions, workflow state machines, model routing, checkpoints |
| `tools/` | Typed tool registry, permission/policy middleware, invocation receipts |
| `prompts/` | Versioned prompt registry and provenance |
| `evals/` | Retrieval and agent evaluation suites and promotion gates |
| `events/` | Transactional outbox, event contracts, idempotent handlers |
| `jobs/` | Worker queues, schedules, retries, dead-letter handling |

## Rules

1. Platform code never imports a domain module directly; domains register capabilities as tools.
2. Every tool call is typed, permission-checked, and recorded.
3. Every agent run is reproducible from recorded prompt, model, corpus, and tool versions.
4. Events carry tenant, aggregate, schema version, and idempotency key.
5. Jobs are idempotent and safe to retry.
6. Evaluation results gate promotion of prompts, models, and corpora.

## Composition

```text
agent-runtime
   ├── calls tools ──► domain facades
   ├── calls prompts
   ├── emits events ──► events ──► jobs
   ├── records runs ──► observability
   └── gated by evals
```
