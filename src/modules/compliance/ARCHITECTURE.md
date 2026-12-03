# Legal & Compliance AI — Architecture

**Status:** Target

## Purpose

Provides jurisdiction-aware legal and regulatory retrieval, clause/obligation/risk extraction, and cited findings for authorized human review. Advisory only.

## Owns

- Legal matter intake and case state
- Jurisdiction and applicable-source resolution
- Clause, obligation, and risk findings
- Regulatory mapping and evidence packs
- Review checklists and required human sign-off
- Legal matter audit trail and source versions

## Public Facade (intended)

- Open a legal/compliance matter with scope and jurisdiction.
- Retrieve applicable sources with active version and effective dates.
- Produce cited findings with confidence and risk level.
- Request authorized review through `hitl`.
- Record reviewer edits and final approved output.
- Export an evidence pack.

## Depends On

- `identity`, `knowledge` (legal collection), `hitl`
- Platform `agent-runtime`, `tools`, `prompts`, `evals`

## Emits / Consumes

- Emits: `legal.review.requested`, `legal.finding.produced`, `legal.review.approved`, `legal.evidence.exported`.
- Consumes: `hitl.task.decided`, `document.published` (legal corpus).

## Hard Rules

1. Every material finding cites source, clause/page, version, and effective date.
2. Conflicting or missing sources trigger clarification or human review, never a guess.
3. The agent produces findings and recommendations, not an autonomous legal determination.
4. Legal sources are reviewed for provenance and jurisdiction before publication.
5. Prompts, sources, findings, edits, and approvals are retained for audit.
6. Never reuse enquiry or marketing tools with broader authority.

## Finding Shape (contract)

```text
finding:
  matter_id, jurisdiction, source_ids[], clause_ref,
  obligation, risk_level, confidence, rationale,
  conflicting_sources[], reviewer_status
```

## Target Layout

```text
compliance/
  ARCHITECTURE.md
  domain/            # matter, finding, risk, jurisdiction policies
  application/       # intake, analyze, review, export
  infrastructure/    # legal corpus adapters, persistence
  api/               # matter and review transports
```

## Migration Notes

- Establish a legal-only corpus and metadata before enabling the agent.
- Add legal eval sets with citation and jurisdiction checks.
- Gate all output behind authorized human review from day one.
