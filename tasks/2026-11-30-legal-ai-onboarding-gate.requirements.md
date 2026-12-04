# Legal AI Customer Onboarding Gate — Requirements
Source: discovery session, 2026-11-30 / Status: COMPLETE

## Scope & Channel Enforcement
- R1: Enforce the **Onboarding Gate** on all AI-handled inbound channels — **WhatsApp**, **Email**, and **Web Simulator** — using a single shared gate flow.
- R2: Gate every AI reply (including general FAQs and service intake) for unconfirmed Contacts, superseding the Base Plan v1 zero-friction FAQ behavior (`R16`).
- R2.1: Honor high-priority safety and compliance guards **before** the Onboarding Gate:
  - Channel opt-out commands (`STOP` / `UNSUBSCRIBE`) still record opt-out immediately.
  - **Pricing Firewall** no-price replies still trigger immediately on pricing requests without leaking pricing data.
  - Explicit human-handoff requests still escalate the Conversation to Lab staff immediately.
  - Conversations already owned by a human or escalated remain silent to the AI.

## Database Lookup & Confirmation
- R3: On every inbound message, look up the sender in the Lab's database by channel identifier (phone number or email address) to find an existing **Contact** and their linked **Customer**.
- R3.1: If the matched **Customer** has **Verification Status** `confirmed`, bypass the Onboarding Gate and proceed directly to Enquiry AI (FAQs or service intake).
- R3.2: If no matching Contact exists, or the linked Customer has **Verification Status** `unconfirmed`, hold the Conversation in the Onboarding Gate.
- R4: Deduplicate Customers by normalized GSTIN within each Lab so multiple Contacts from the same organization link to one Customer record.
- R4.1: When a Contact submits a GSTIN during onboarding, check the Lab's database first:
  - If the GSTIN matches an existing `confirmed` Customer, link this Contact to that Customer and proceed immediately to Enquiry AI.
  - If the GSTIN matches an existing `unconfirmed` Customer, reuse and enrich that Customer record, pre-filling any valid details already stored, and promote it to `confirmed` once all required details are complete.
  - If the GSTIN is not yet in the Lab's database, validate its 15-character Indian GSTIN format and checksum (no external GST API required for v1), save the new Customer with **Verification Status** `confirmed`, and proceed directly to Enquiry AI.
- R4.2: No manual Lab staff approval is required when a Customer passes GSTIN lookup/validation and supplies all required fields.

## Required Fields & Conversational Onboarding UX
- R5: Collect five onboarding fields before confirming an unconfirmed Customer:
  1. **GST Number (GSTIN)**
  2. **Customer Name** (prompted naturally as *"Company Name"*)
  3. **Contact Name** (prompted naturally as *"Contact Person"*)
  4. **Phone Number**
  5. **Email Address**
- R5.1: Pre-fill any field already known from the inbound channel (e.g., WhatsApp phone number, Email address) or from an existing `unconfirmed` Customer/Contact record, and only ask for missing or invalid fields.
- R5.2: Request all missing fields together in a single concise, friendly message rather than a rigid one-question-at-a-time interrogation, accepting natural-language replies in any order.
- R5.3: Persist partial onboarding fields on every turn so that if a Contact pauses, refreshes, or returns later, the AI only asks for the still-missing or invalid fields.
- R6: Preserve the Contact's opening enquiry: if a new Contact's first message already states a testing request or question, briefly acknowledge it, complete the Onboarding Gate, and automatically resume Enquiry AI handling of that original enquiry once the Customer is confirmed without making them repeat it.

## Validation, Unregistered Fallback & Guardrails
- R7: Validate all collected fields before confirming the Customer:
  - **GSTIN**: 15-character Indian GSTIN format and mod-36 checksum (trimmed and uppercased). On invalid input, reply with a clear explanation asking them to double-check the GSTIN or let the AI know if they do not have one.
  - **Phone Number**: valid mobile number normalized to E.164 (10-digit Indian numbers default to `+91`).
  - **Email Address**: valid standard email format.
  - **Company Name** and **Contact Person**: non-empty text (minimum 2 characters).
- R8: Support an **Unregistered / No-GSTIN** fallback path:
  - Ask for GSTIN first; if the Contact states they are unregistered or have no GSTIN, collect the remaining four fields (Company Name, Contact Person, Phone Number, Email Address), save the Customer as `unconfirmed` (flagged as awaiting staff review), and escalate/hand off the Conversation to Lab staff rather than dead-ending.
- R9: Enforce a **max-retry guardrail**: after **3 invalid or incomplete onboarding attempts** in a Conversation, escalate the Conversation to Lab staff (`escalated`) with all captured partial details attached so the Contact is never stuck in a loop.

## Lab Staff UI & Simulator Visibility
- R10: Add a **Persona Switcher** to the **Web Simulator** allowing testers/demos to start a Conversation either as an **Existing Confirmed Customer** (selecting a confirmed Contact) or as a **New Unregistered Prospect** (with optional phone/email).
- R10.1: Display an **Onboarding Gate status** section in the Web Simulator inspector showing the current verification state (`Confirmed`, `Onboarding`, `Unregistered — Escalated`) and captured onboarding fields.
- R11: Surface Customer **Verification Status** clearly in both **Inbox** and **Customers** views.
- R11.1: On the **Customers** page, allow Lab staff with `customers:write` permission to filter/view unconfirmed Customers, edit Customer/Contact details (including GSTIN), and manually click **Confirm Customer** so previously unverified or no-GSTIN Customers can use Enquiry AI seamlessly on future Conversations.

## Data Integrity & Verification
- R12: Enforce per-Lab uniqueness on normalized GSTIN across Customers (when GSTIN is present).
- R13: Keep existing Enquiry AI test coverage passing using confirmed Customer fixtures, and add dedicated unit and integration tests covering all Onboarding Gate paths (confirmed bypass, new GSTIN confirmation, existing GSTIN Contact linking, partial multi-turn progress, invalid GSTIN & retry escalation, unregistered/no-GSTIN handoff, opening-enquiry carry-forward, and staff manual confirmation).

## Open Questions
- None — all discovery branches settled.

## Next Step
→ software-design | implementation-plan
