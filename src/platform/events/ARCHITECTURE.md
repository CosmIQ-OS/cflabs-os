# Events & Outbox — Architecture

**Status:** Target

## Purpose

Defines integration contracts and reliable publication through a transactional outbox. Replaces direct cross-module side effects.

## Owns

- Event contracts and schema versions
- Transactional outbox rows
- Idempotent consumer records
- Retry, backoff, and dead-letter state
- Projection feeds for the live dashboard

## Public Facade (intended)

- Append an event inside a domain transaction.
- Publish pending events to the worker.
- Register an idempotent handler.
- Replay or inspect failed events.

## Contract Shape

```text
event:
  id, lab_id, aggregate_type, aggregate_id,
  type, schema_version, occurred_at,
  idempotency_key, payload
```

## Core Events

```text
inquiry.received
document.uploaded / document.published / document.failed
hitl.task.created / hitl.task.decided
quotation.approved / quotation.sent / quotation.accepted / quotation.rejected
sample.requested
payment.link_sent / payment.captured / payment.failed
order.confirmed
campaign.approved / campaign.sent
legal.review.requested / legal.review.approved
```

## Depends On

- Platform `jobs` for dispatch; `observability` for traces.

## Emits / Consumes

- Emits: all domain events to subscribers.
- Consumes: published outbox rows.

## Hard Rules

1. An event is written in the same transaction as its domain change.
2. Handlers are idempotent and record processed event IDs.
3. Schema changes are versioned; consumers tolerate the prior version during rollout.
4. Failed handlers retry with backoff before dead-lettering.
5. No Kafka/NATS until measured throughput requires it.
6. The live dashboard consumes projections, not domain tables.

## Target Layout

```text
events/
  ARCHITECTURE.md
  domain/            # event envelope, schema, idempotency contracts
  application/       # append, publish, handle, replay
  infrastructure/    # outbox store, dispatcher, dead-letter
  api/               # internal event transport
```
