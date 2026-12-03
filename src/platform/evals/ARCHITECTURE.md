# Evaluation Platform — Architecture

**Status:** Target

## Purpose

Provides repeatable evaluation suites for retrieval and agents, and gates promotion of prompts, models, and corpora on measured results.

## Owns

- Eval datasets per domain: enquiry, marketing, compliance, retrieval
- Golden cases, expected citations, and schema checks
- Scoring: retrieval recall, citation coverage, extraction accuracy, schema pass rate, hallucination, escalation correctness
- Eval runs and results
- Promotion/rollback decisions

## Public Facade (intended)

- Register an eval suite and dataset version.
- Run a suite against a prompt/model/corpus combination.
- Compare results and return a promotion recommendation.
- Publish results to `observability`.

## Depends On

- `agent-runtime`, `knowledge` retrieval, `observability`.

## Emits / Consumes

- Emits: `eval.run.completed`, `eval.promotion.approved`, `eval.promotion.blocked`.
- Consumes: prompt/model/corpus change requests.

## Hard Rules

1. No prompt, model, or corpus promotion without a passing suite.
2. Eval datasets are versioned and never silently overwritten.
3. Legal evals must include citation and jurisdiction checks.
4. Retrieval evals run before corpus expansion.
5. Eval data respects tenant privacy; production PII is redacted.

## Target Layout

```text
evals/
  ARCHITECTURE.md
  domain/            # suite, case, score contracts
  application/       # run, compare, gate
  infrastructure/    # dataset storage, runner adapters
  api/               # internal eval transport
```
