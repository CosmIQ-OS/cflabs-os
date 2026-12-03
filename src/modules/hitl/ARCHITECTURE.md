# Shared HITL — Architecture

**Status:** Partial (gates H1–H5 are specified; shared task service is target)

## Purpose

Implements human-in-the-loop approval once for every agent domain: role-scoped queues, context snapshots, SLA, typed decisions, resume-after-approval, and append-only audit.

## Owns

- `hitl_tasks`: tenant, domain, case, gate, role, payload, context snapshot, status, SLA, decision
- Assignment and escalation state
- Decision audit history
- Resume checkpoints for paused workflows

## Public Facade (intended)

- Create a task with domain, gate code, payload, and context snapshot.
- List/claim tasks for a role and tenant.
- Decide with a typed action: approve, reject, counter, edit, send back.
- Escalate on SLA breach.
- Resume the originating workflow from its checkpoint.
- Return full decision history for audit.

## Gate Catalog

| Gate | Domain | Purpose |
| --- | --- | --- |
| H1 | Enquiry | Customer/GST verification exception |
| H2 | Enquiry | Unfamiliar/new product scoping |
| H3 | Quotation | Initial commercial approval |
| H4 | Quotation | Escalation / negotiation stop |
| H5 | Quotation | Single negotiation and counter-quote approval |
| Campaign review | Marketing | Content and audience approval |
| Legal review | Compliance | Authorized findings sign-off |

## Depends On

- `identity` for roles and permissions.
- `observability` for audit records.
- Platform `events` and `jobs` for creation, reminders, and escalation.

## Emits / Consumes

- Emits: `hitl.task.created`, `hitl.task.assigned`, `hitl.task.decided`, `hitl.task.escalated`.
- Consumes: domain requests to open or resume a case.

## Hard Rules

1. Decision schemas are domain-specific; queue and SLA mechanics are shared.
2. Context is snapshotted at creation, not reconstructed by re-running AI.
3. A workflow resumes from its checkpoint; it does not replay earlier steps.
4. Decisions are append-only and attribute the deciding user.
5. SLA escalation never auto-approves a task.

## Target Layout

```text
hitl/
  ARCHITECTURE.md
  domain/            # task, gate, decision, SLA policies
  application/       # create, claim, decide, escalate, resume
  infrastructure/    # persistence, notification adapters
  api/               # queue and decision transports
```

## Migration Notes

- Replace per-workflow approval code with this service.
- Define a typed decision schema per gate before migrating it.
- Wire the admin dashboard to the shared queue.
