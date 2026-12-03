# Prompt Registry — Architecture

**Status:** Target

## Purpose

Stores versioned prompts and templates with ownership, evaluation status, and provenance so every agent response is reproducible.

## Owns

- Prompt IDs, versions, and templates
- Domain ownership and allowed agents
- Variable schemas and output contracts
- Evaluation status and promotion state
- Prompt-to-model compatibility notes
- Rollback history

## Public Facade (intended)

- Resolve the active prompt version for an agent and task.
- Render a prompt with validated variables.
- Propose and promote a new version after evals pass.
- Roll back to a prior version.

## Depends On

- `platform/evals` for promotion gates.
- `observability` for run provenance.

## Emits / Consumes

- Emits: `prompt.version.published`, `prompt.version.rolled_back`.
- Consumes: eval results.

## Hard Rules

1. Prompts are immutable once published; changes create a new version.
2. Every agent run records the prompt ID and version used.
3. A prompt cannot be promoted without passing its eval suite.
4. Prompts never embed secrets or tenant-specific data.
5. Domain prompts cannot be shared across domains without review.

## Target Layout

```text
prompts/
  ARCHITECTURE.md
  domain/            # prompt, version, variable contracts
  application/       # render, publish, roll back
  infrastructure/    # registry storage
  api/               # internal resolution transport
```
