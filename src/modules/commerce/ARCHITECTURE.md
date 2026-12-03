# Commerce — Architecture

**Status:** Target (pricing schema and payment spec exist; runtime to be implemented)

## Purpose

Sole authority for money and order state: deterministic fees, GST, discounts, Razorpay orders, payments, order confirmation, and live status events.

## Owns

- Deterministic pricing rules, fee tables, and discount limits
- GST determination (place of supply; SGST/CGST vs IGST)
- `orders`, `payments`, `order_status_events`
- Razorpay order creation and payment-link issuance
- HMAC-SHA256 webhook verification and idempotent reconciliation
- Payment/order projections for the live admin dashboard

## Public Facade (intended)

- Price a set of catalog items and tier selections.
- Apply an approved commercial change (from H3/H5) and return a priced snapshot.
- Create a Razorpay order from an immutable accepted quote total.
- Verify and reconcile a payment webhook.
- Confirm an order, emit status events, and expose live status.
- Issue refunds or reconcile failures.

## Depends On

- `identity`, `catalog`, `quotation`
- Platform `events`, `jobs`
- External: Razorpay API, WhatsApp/email via `inbox`

## Emits / Consumes

- Emits: `payment.link_sent`, `payment.captured`, `payment.failed`, `order.confirmed`, `order.status.changed`.
- Consumes: `quotation.accepted`, `sample.requested`.

## Hard Rules

1. Only this module computes final price, tax, and discount amounts.
2. Razorpay order amount comes only from the immutable last-approved `quotation_version.grand_total`.
3. The backend creates the Razorpay order; the client never supplies authoritative pricing.
4. Every webhook is signature-verified and idempotently reconciled before `PAID` / `CONFIRMED`.
5. Order state transitions are explicit and audited.
6. AI output may never mark a payment captured.

## Order State

```text
AWAITING_PAYMENT → PAID → CONFIRMED → SAMPLE_PENDING → ACCESSED → CLOSED
                 ↘ FAILED / EXPIRED → payment retry via inbox
```

## Target Layout

```text
commerce/
  ARCHITECTURE.md
  domain/            # pricing, tax, discount, order state machines
  application/       # price, create order, reconcile, confirm
  infrastructure/    # Razorpay client, persistence, projections
  api/               # webhook and operator transports
```

## Migration Notes

- Move pricing constants/rules out of enquiry code paths.
- Back the pricing firewall with a real absence of access from AI tools.
- Add reconciliation tests against Razorpay sandbox events before go-live.
