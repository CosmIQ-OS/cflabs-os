# Jobs & Workers — Architecture

**Status:** Partial (worker entry point exists; queue split is target)

## Purpose

Runs asynchronous work outside customer request paths: document ingestion, embeddings, notifications, campaigns, follow-ups, timers, payment reconciliation, event handlers, and dashboard projections.

## Owns

- Queue definitions and routing by job type
- Schedules and delayed jobs (follow-ups, SLA timers)
- Retry policy, backoff, and dead-letter queues
- Concurrency and rate limits per queue
- Job idempotency keys and locks

## Public Facade (intended)

- Enqueue a job with type, payload, and idempotency key.
- Schedule a delayed job.
- Register a worker for a queue.
- Inspect, retry, or drain failed jobs.

## Queue Families

| Queue | Work |
| --- | --- |
| `ingestion` | Parse, chunk, embed, publish documents |
| `events` | Consume outbox events |
| `notifications` | WhatsApp/email dispatch and retries |
| `campaigns` | Audience resolution and broadcast batches |
| `commerce` | Payment reconciliation and order projections |
| `timers` | Follow-ups, SLA reminders, escalation |

## Depends On

- Platform `events`; domain facades; external providers.

## Emits / Consumes

- Emits: job lifecycle metrics to `observability`.
- Consumes: outbox events and scheduled triggers.

## Hard Rules

1. Jobs are idempotent and safe to retry.
2. Ingestion and embedding never run inside a request.
3. Locks prevent duplicate campaign broadcasts and duplicate payment actions.
4. A failed job retries with backoff before dead-lettering.
5. Long-running work is isolated by queue so one domain cannot starve another.
6. Workers establish tenant context explicitly.

## Current Implementation

- `src/worker.ts` is the current single worker entry point.

## Target Layout

```text
jobs/
  ARCHITECTURE.md
  domain/            # job, schedule, retry contracts
  application/       # enqueue, schedule, register handler
  infrastructure/    # queue adapter, worker runner
  api/               # internal enqueue transport
```

## Migration Notes

- Split the single worker into queue families as load appears.
- Add dead-letter visibility to the admin dashboard.
