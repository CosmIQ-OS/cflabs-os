# Agent Runtime — Architecture

**Status:** Target

## Purpose

Runs versioned agent definitions and domain state machines with model routing, structured outputs, memory, retries, budgets, and checkpointing. Shared by Enquiry, Marketing, and Compliance agents.

## Owns

- `AgentDefinition`: id, domain, version, model policy, allowed tools, retrieval scopes, output schemas, HITL gates, prompt versions
- Workflow execution and checkpoints
- Model routing and fallback policy
- Context assembly under token/retrieval budgets
- Memory tiers: turn, conversation, case, customer
- Structured output validation and repair policy
- Run provenance handed to `observability`

## Public Facade (intended)

- Start a run for an agent and case.
- Resume a run from a checkpoint after a HITL decision.
- Cancel or time out a run.
- Return typed output or a validated failure.
- Describe agent capabilities and versions.

## Depends On

- `platform/tools`, `platform/prompts`, `platform/events`, `platform/evals`
- `knowledge` retrieval through a tool, not direct DB access
- `hitl` through a tool for approval requests

## Emits / Consumes

- Emits: `agent.run.started`, `agent.run.completed`, `agent.run.failed`, `agent.checkpoint.saved`.
- Consumes: `hitl.task.decided` to resume paused runs.

## Hard Rules

1. Agents receive only their declared tools and retrieval scopes.
2. Model output is invalid until it passes the declared schema.
3. Case memory is persisted independently of the context window.
4. The runtime never computes price, tax, discount, payment, consent, or compliance status.
5. Every run records model, prompt, corpus, tools, and cost.
6. A resumed run continues from its checkpoint; it does not replay completed steps.

## Target Layout

```text
agent-runtime/
  ARCHITECTURE.md
  domain/            # agent definition, run, memory policies
  application/       # start, resume, cancel, route
  infrastructure/    # model providers, checkpoint store
  api/               # internal run transports
```

## Migration Notes

- Wrap existing enquiry LLM calls behind a versioned agent definition.
- Add case-memory persistence before enabling H5 re-entry.
- Add model routing and per-domain budgets.
