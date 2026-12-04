# Legal AI Customer Onboarding Gate — Implementation Plan

**Status:** Approved (Ready for Execution)
**Date:** 2026-11-30
**Requirements:** [2026-11-30-legal-ai-onboarding-gate.requirements.md](file:///c:/Users/lenovo/Documents/GitHub/cosmiq%20os/cflabs-os/tasks/2026-11-30-legal-ai-onboarding-gate.requirements.md)
**Glossary:** [GLOSSARY.md](file:///c:/Users/lenovo/Documents/GitHub/cosmiq%20os/cflabs-os/GLOSSARY.md)
**Prior Plan:** [2026-11-24-base-plan-v1.plan.md](file:///c:/Users/lenovo/Documents/GitHub/cosmiq%20os/cflabs-os/tasks/2026-11-24-base-plan-v1.plan.md)
**ADR:** [0001-platform-foundation.md](file:///c:/Users/lenovo/Documents/GitHub/cosmiq%20os/cflabs-os/docs/adr/0001-platform-foundation.md)

---

## 1. Pre-Decisions

```text
Decision:   Where to persist per-Conversation onboarding progress, retries, and opening enquiry
Options:    A. Separate `onboarding_sessions` table
            B. Mutable metadata inside `core.messages`
            C. Nullable `onboarding_state JSONB` column on `core.conversations` +
               `awaiting_staff_review BOOLEAN` on `core.customers`
Choice:     C (`conversations.onboarding_state` + `customers.awaiting_staff_review`)
Rationale:  Onboarding progress, max-retry count (3 per Conversation), and
            `pendingOpeningEnquiry` are strictly 1:1 with a Conversation lifecycle
            and cleared to `NULL` once the Customer is confirmed. Avoids extra
            joins/RLS policies while surviving pauses, refreshes, and multi-turn
            returns (R5.3, R6, R9). `awaiting_staff_review` makes no-GSTIN and
            review-pending Customers directly filterable in the Customers UI (R8, R11.1).
```

```text
Decision:   LLM extraction port for natural-language onboarding replies
Options:    A. Separate `LegalAiLlmClient` port and provider wrapper
            B. Regex-only parsing without LLM
            C. Extend existing `LlmClient` port (`src/modules/enquiry/llm-client.ts`)
               with `extractOnboardingFields(context)`
Choice:     C (Extend existing `LlmClient` port)
Rationale:  Keeps a single narrow AI boundary injected into `handleInboundEnquiry`.
            Both `GeminiLlmClient` (`generateObject` with Zod) and
            `DeterministicFallbackLlmClient` (heuristic parser for offline/test runs)
            implement the same contract with zero extra wiring.
```

```text
Decision:   Handling auto-created placeholder Customer when Contact submits an existing GSTIN
Options:    A. Keep empty placeholder Customer and mark it archived
            B. Re-link Contact to the matched Customer and delete the empty placeholder
               Customer inside the same transaction
            C. Delay Contact/Conversation creation until GSTIN is provided
Choice:     B (Transactional re-link + delete empty placeholder)
Rationale:  Messages must be persisted before AI logic runs (existing invariant),
            so an unconfirmed placeholder Customer may exist for a brand-new Contact.
            When that Contact supplies a GSTIN matching an existing Customer (R4.1),
            re-linking the Contact (and any Lead on that Conversation) to the matched
            Customer and deleting the placeholder if it has zero remaining Contacts
            keeps the Lab's Customer list clean and deduplicated (R4).
```

```text
Decision:   Enforcing per-Lab GSTIN uniqueness across existing data and Sync imports
Options:    A. Application-level check only
            B. Partial unique index on `core.customers(lab_id, UPPER(TRIM(gstin_text)))`
               after normalizing existing rows in migration `0006`
Choice:     B (DB partial unique index + normalize on write in `crm` and `sync`)
Rationale:  Guarantees R12 at the database level under concurrent inbound messages
            and CSV/Excel sync runs. Migration normalizes existing non-null `gstin_text`
            values (`UPPER(TRIM(...))`) and nulls out empty strings before adding the
            index. Duplicate GSTIN updates via staff API map cleanly to `ValidationError`
            (HTTP 400/409).
```

```text
Decision:   Error handling when `LlmClient.extractOnboardingFields` fails
Options:    A. Escalate immediately on first LLM error
            B. Fall back to deterministic regex extraction for that turn; escalate only
               if retries exceed 3 or DB fails
Choice:     B (Deterministic fallback on extraction transport error)
Rationale:  Onboarding field extraction is structured parsing (GSTIN, email, phone,
            names), not open-ended FAQ answering. Falling back to deterministic
            extraction prevents transient LLM blips from breaking onboarding while
            preserving strict validation (R7).
```

```text
Decision:   Behavior of existing Enquiry AI & Takeover tests under the new gate (R13)
Options:    A. Add a feature flag to disable the Onboarding Gate in tests
            B. Update existing Enquiry/Takeover test fixtures to seed/use `confirmed`
               Customers, and add dedicated Onboarding Gate tests for unconfirmed flows
Choice:     B (Confirmed fixtures for existing tests + dedicated Onboarding Gate tests)
Rationale:  Directly satisfies R13 without introducing test-only bypass flags in
            production orchestration code.
```

---

## 2. Backbone Data Models

### 2.1 SQL Migration (`src/db/migrations/0006_legal_ai_onboarding.sql`)

All changes remain strictly inside the `core` schema (zero references to `pricing`).

1. **`core.customers` additions:**
   - Normalize existing `gstin_text`: set empty/whitespace strings to `NULL`, uppercase & trim non-null values.
   - Add column `awaiting_staff_review BOOLEAN NOT NULL DEFAULT FALSE`.
   - Create unique partial index:
     ```sql
     CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_lab_gstin_unique
       ON core.customers (lab_id, UPPER(TRIM(gstin_text)))
       WHERE gstin_text IS NOT NULL AND TRIM(gstin_text) <> '';
     ```
2. **`core.conversations` additions:**
   - Add column `onboarding_state JSONB` (nullable, default `NULL`).

### 2.2 TypeScript Schema & Domain Types

In `src/db/schema.ts`:
- `customers.awaitingStaffReview`: `boolean("awaiting_staff_review").notNull().default(false)`
- `conversations.onboardingState`: `jsonb("onboarding_state").$type<OnboardingState | null>()`

In `src/modules/onboarding/domain.ts`:

```ts
export interface OnboardingDraft {
  gstinText?: string;
  companyName?: string;
  contactName?: string;
  phoneE164?: string;
  email?: string;
}

export interface OnboardingState {
  pendingOpeningEnquiry: string | null;
  attempts: number;
  unregisteredFlow: boolean;
  draft: OnboardingDraft;
  lastErrors: Partial<Record<keyof OnboardingDraft, string>>;
}

export type OnboardingFieldKey =
  | "gstinText"
  | "companyName"
  | "contactName"
  | "phoneE164"
  | "email";

export interface OnboardingEvaluation {
  mergedDraft: OnboardingDraft;
  missingFields: OnboardingFieldKey[];
  invalidFields: Partial<Record<OnboardingFieldKey, string>>;
  isComplete: boolean;
}
```

### 2.3 Validation Rules (R7)

| Field | Normalization | Validation Rule |
| :--- | :--- | :--- |
| `gstinText` | Trim + uppercase | 15-char Indian GSTIN regex (`^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$`) + official base-36 mod-36 checksum on character 15. |
| `phoneE164` | Strip spaces/dashes/parens; 10-digit Indian mobile (`[6-9]\d{9}`) → `+91...`; `91` + 10 digits → `+91...` | Valid E.164 (`^\+[1-9]\d{7,14}$`). |
| `email` | Trim + lowercase | Standard email format (`^[^\s@]+@[^\s@]+\.[^\s@]{2,}$`). |
| `companyName` | Trim | Non-empty string, length ≥ 2, not equal to placeholder `"Unconfirmed Prospect"`. |
| `contactName` | Trim | Non-empty string, length ≥ 2, not equal to placeholder `"Website Visitor"` or raw channel identifier. |

---

## 3. Public Module Contracts & Orchestration Flow

### 3.1 New Module: `src/modules/onboarding/`

- **`src/modules/onboarding/domain.ts`** (pure, zero DB/LLM I/O):
  - `normalizeGstin(raw: string): string`
  - `validateGstin(raw: string): { valid: boolean; normalized: string | null; error?: string }`
  - `normalizePhoneE164(raw: string): { valid: boolean; normalized: string | null; error?: string }`
  - `validateEmail(raw: string): { valid: boolean; normalized: string | null; error?: string }`
  - `validateDisplayName(raw: string, fieldLabel: "Company Name" | "Contact Person"): { valid: boolean; normalized: string | null; error?: string }`
  - `detectNoGstinIntent(message: string): boolean`
  - `evaluateOnboardingState(input: { draft: OnboardingDraft; unregisteredFlow: boolean }): OnboardingEvaluation`
  - `buildOnboardingPrompt(input: { labName: string; evaluation: OnboardingEvaluation; unregisteredFlow: boolean; openingEnquiryAcknowledged: boolean; invalidGstinAttempted: boolean }): string`
  - `MAX_ONBOARDING_ATTEMPTS = 3`

- **`src/modules/onboarding/index.ts`** (orchestration):
  - `handleOnboardingGateTurn(pool: Pool, scope: Pick<LabScope, "labId">, input: OnboardingGateInput, llmClient: LlmClient): Promise<OnboardingGateOutcome>`
  - Return discriminated union:
    - `{ status: "confirmed_continue"; contact: ContactRecord; conversation: ConversationRecord; effectiveEnquiryMessage: string | null; onboardingNote: string | null }` — Customer is confirmed; caller (`handleInboundEnquiry`) proceeds immediately to Enquiry AI on the same turn (using `effectiveEnquiryMessage` when a `pendingOpeningEnquiry` was preserved per R6, or returning a welcome confirmation if the Contact only greeted/onboarded).
    - `{ status: "awaiting_details"; conversation: ConversationRecord; reply: string; onboardingState: OnboardingState }` — Held in gate; partial draft persisted.
    - `{ status: "escalated_unregistered"; conversation: ConversationRecord; reply: string; escalationReason: string; onboardingState: OnboardingState }` — No-GSTIN 4 fields captured, Customer saved `unconfirmed` + `awaitingStaffReview = true`, Conversation escalated (R8).
    - `{ status: "escalated_max_retries"; conversation: ConversationRecord; reply: string; escalationReason: string; onboardingState: OnboardingState }` — 3 invalid/incomplete attempts reached, Conversation escalated with captured partial details (R9).

### 3.2 Extended Contracts in Existing Modules

- **`src/modules/crm/index.ts`:**
  - Extend `ContactRecord` with `customerStatus: "confirmed" | "unconfirmed"` and `awaitingStaffReview: boolean`.
  - Extend `CustomerWithContacts` with `awaitingStaffReview: boolean`.
  - Add `findCustomerByGstin(pool, scope, normalizedGstin): Promise<CustomerRecord | null>`.
  - Add `linkContactToCustomer(pool, scope, input: { contactId: string; targetCustomerId: string; conversationId?: string }): Promise<ContactRecord>` — updates `contacts.customerId` (and `leads.customerId` if any), deletes orphaned empty placeholder Customer in the same transaction.
  - Add `completeCustomerOnboarding(pool, scope, input: { contactId: string; customerId: string; draft: Required<OnboardingDraft>; status: "confirmed" | "unconfirmed"; awaitingStaffReview: boolean }): Promise<ContactRecord>`.
  - Add `updateAndConfirmCustomer(pool, scope: LabScope, customerId: string, patch: UpdateCustomerInput): Promise<CustomerWithContacts>` — enforces `assertPermission(scope, "customers:write")`, validates/normalizes GSTIN if provided, handles unique GSTIN conflict cleanly with `ValidationError`, updates Customer + primary Contact fields, sets `status` / `awaitingStaffReview`, and writes an `audit_logs` entry (`crm.customer.confirmed` / `crm.customer.updated`).

- **`src/modules/inbox/index.ts`:**
  - Extend `ConversationRecord` with `customerStatus: "confirmed" | "unconfirmed"`, `awaitingStaffReview: boolean`, and `onboardingState: OnboardingState | null`.
  - Add `updateConversationOnboardingState(pool, scope, conversationId, state: OnboardingState | null): Promise<void>`.

- **`src/modules/enquiry/llm-client.ts`:**
  - Add `onboardingExtractionSchema` (Zod) and `extractOnboardingFields(context: OnboardingExtractionContext): Promise<OnboardingExtraction>` to `LlmClient`.
  - Implement in both `GeminiLlmClient` and `DeterministicFallbackLlmClient`.

- **`src/modules/enquiry/index.ts`:**
  - Extend `EnquiryTurnResult.action` with:
    - `"onboarding_prompt"`
    - `"onboarding_unregistered_escalated"`
    - `"onboarding_max_retries_escalated"`
  - Extend `EnquiryTurnResult` with `onboarding: { verificationStatus: "confirmed" | "unconfirmed"; awaitingStaffReview: boolean; state: OnboardingState | null; captured: OnboardingDraft }`.

### 3.3 Orchestration Flow (`handleInboundEnquiry`)

```text
Inbound (WhatsApp | Email | Web Simulator)
  │
  ▼
1. findOrCreateContact() + findOrCreateConversation() + appendInboundMessage()
  │
  ▼
2. R2.1 Safety & Compliance Guards (STRICTLY BEFORE Onboarding Gate)
   ├─ Opt-out command (STOP / UNSUBSCRIBE on WA/Email) ──> recordChannelOptOut + reply
   ├─ Conversation.owner !== 'ai'                      ──> silenced_by_owner (no reply)
   ├─ Pricing Firewall (detectPriceIntent)             ──> flagConversationPrice + STANDARD_NO_PRICE_REPLY
   └─ Explicit human request (detectHumanRequest)      ──> escalateConversation + reply
  │
  ▼
3. Legal AI Onboarding Gate (R1–R9)
   ├─ contact.customerStatus === 'confirmed'           ──> BYPASS directly to Step 4
   └─ contact.customerStatus === 'unconfirmed'         ──> handleOnboardingGateTurn()
        ├─ Pre-fill known channel/DB fields (R5.1)
        ├─ Preserve opening enquiry if first turn & enquiry-like (R6)
        ├─ Extract fields via llmClient.extractOnboardingFields() (fallback to regex)
        ├─ If GSTIN provided & valid:
        │    ├─ Matches existing confirmed Customer    ──> linkContactToCustomer() -> status: confirmed_continue
        │    ├─ Matches existing unconfirmed Customer  ──> linkContactToCustomer() + merge existing fields
        │    └─ New valid GSTIN + all 5 fields valid   ──> completeCustomerOnboarding('confirmed') -> status: confirmed_continue
        ├─ Else if declares no GSTIN (R8):
        │    ├─ Switch unregisteredFlow = true; collect remaining 4 fields
        │    └─ When 4 fields valid                    ──> completeCustomerOnboarding('unconfirmed', awaitingStaffReview=true)
        │                                                  + escalateConversation() -> return
        ├─ Else (missing or invalid fields):
        │    ├─ Increment attempts if follow-up turn; persist onboarding_state (R5.3)
        │    ├─ If attempts >= 3 (R9)                  ──> escalateConversation() with captured draft -> return
        │    └─ Else                                   ──> single concise prompt for all missing/invalid fields (R5.2) -> return
  │
  ▼
4. Enquiry AI (existing Steps 5–9)
   └─ If just confirmed with preserved pendingOpeningEnquiry:
        run Enquiry AI on pendingOpeningEnquiry and prepend brief confirmation ack (R6)
```

### 3.4 HTTP & UI Integration Points

- **Web Simulator (`src/app/(app)/simulator/` & `src/app/api/simulator/messages/route.ts`):**
  - `GET /api/simulator/messages` continues returning thread + lead, plus `onboarding` snapshot.
  - `POST /api/simulator/messages` accepts optional `contactId` (existing confirmed persona) OR `phoneE164` / `email` / `contactName` / `companyName` (new unregistered prospect persona) and returns `EnquiryTurnResult` including `onboarding` status & captured fields.
  - `SimulatorPage` (Server Component) passes confirmed Contacts list from `listCustomersWithContacts` directly into `SimulatorClient` (no post-mount `useEffect` fetch for initial state).
- **Inbox (`src/app/(app)/inbox/inbox-client.tsx`):**
  - Renders `Verification Status` pill (`Confirmed`, `Unconfirmed`, `Awaiting Review`) on each Conversation row and selected thread header using `ConversationRecord.customerStatus` and `awaitingStaffReview`.
- **Customers (`src/app/(app)/customers/` & `src/app/api/customers/[id]/route.ts`):**
  - New `PATCH /api/customers/[id]` route calling `updateAndConfirmCustomer` (enforces `customers:write`).
  - Interactive `CustomersClient` component (seeded from Server Component `CustomersPage`) with status filter (`All` / `Unconfirmed` / `Awaiting Review` / `Confirmed`), inline edit drawer/panel for Company Name, GSTIN, Contact Name, Phone, Email, and **Confirm Customer** button for staff with `customers:write`.

---

## 4. Boundaries

### IN SCOPE
- Migration `0006_legal_ai_onboarding.sql` + Drizzle schema updates in `src/db/schema.ts`.
- New `src/modules/onboarding/` module (`domain.ts`, `index.ts`, `onboarding-gate.test.ts`).
- Extending `LlmClient` with `extractOnboardingFields` (Gemini + deterministic fallback).
- Integrating Onboarding Gate into `handleInboundEnquiry` after R2.1 guards.
- Extending `crm` (`ContactRecord` status, GSTIN lookup/link, `updateAndConfirmCustomer`) and `inbox` (`ConversationRecord` verification status & `onboardingState`).
- Normalizing GSTIN on write in `crm` and `sync`.
- Web Simulator Persona Switcher + Onboarding Gate inspector (R10, R10.1).
- Inbox verification status badges + Customers filter, edit, and manual confirmation UI & `PATCH /api/customers/[id]` (R11, R11.1).
- Updating existing Enquiry/Takeover test fixtures to confirmed Customers + full unit & integration test coverage (R13).

### OUT OF SCOPE
- External GSTIN government/third-party verification API calls (explicitly excluded by R4.1 for v1).
- Changes to the Pricing Firewall schema isolation (`pricing` schema) or future Quotation Agent.
- Marketing campaign eligibility changes or new outbound WhatsApp/Email templates.
- Automated bulk merging of pre-existing duplicate Customers without GSTIN.

### MUST NOT CHANGE
- Pricing Firewall isolation (`pricing` schema zero-grants to `cflabs_app_role`, `detectPriceIntent`, `containsPricingLeak`).
- R2.1 guard precedence: opt-out (`STOP`/`UNSUBSCRIBE`), human/escalated silence, Pricing Firewall, and explicit human handoff MUST execute before the Onboarding Gate.
- RLS policies on `core.*` tables and `withLabTransaction` Lab scoping.
- Persistent App Router shell (`src/app/(app)/layout.tsx`, `loading.tsx`, `requireSessionContext()`).

### MUST FOLLOW
- Use exact `GLOSSARY.md` domain terms (`Lab`, `Customer`, `Contact`, `Conversation`, `Lead`, `Legal AI`, `Onboarding Gate`, `Verification Status`).
- Use typed domain errors (`ValidationError`, `NotFoundError`, `ForbiddenError`) mapped to HTTP status codes only in route handlers.
- Keep `domain.ts` pure (zero DB, zero network, zero env reads).
- Pass initial server-known data from Server Components to Client Components (no post-mount `useEffect` fetching initial page lists).

### Boundary Sanity Check
- **Symptom vs. root cause:** Putting the gate in `handleInboundEnquiry` (the single shared inbound pipeline) enforces R1 across WhatsApp, Email, and Web Simulator from one place rather than duplicating gate checks in 3 routes.
- **Cleaner vs. messier:** Isolating pure validation + state evaluation in `src/modules/onboarding/domain.ts` keeps `src/modules/enquiry/index.ts` focused on high-level guard & turn orchestration.
- **Cuts around concepts:** `onboarding` owns verification rules & gate transitions; `crm` owns Customer/Contact persistence & deduplication; `inbox` owns Conversation state & messages; `enquiry` orchestrates the inbound turn.

---

## 5. Testing Strategy & Confirmed Public Seams

All integration tests run against real Neon Postgres (`cflabs_app_role` with RLS active), mirroring `enquiry-flow.test.ts` and `takeover.test.ts`. **Only `LlmClient` is substituted** (via `createDeterministicFallbackLlmClient()`); zero SQL or internal module mocks.

| Seam | Scope | What It Proves |
| :--- | :--- | :--- |
| **1. `src/modules/onboarding/domain.ts`** (Pure unit) | Zero I/O | Indian 15-char GSTIN format + mod-36 checksum (valid/invalid/lowercase/whitespace), E.164 Indian phone normalization (`9876543210` → `+919876543210`), email & name validation, missing-field evaluation, no-GSTIN intent detection. |
| **2. `handleInboundEnquiry(pool, scope, input, llmClient)`** (End-to-end integration) | Real Neon Postgres + RLS | Confirmed bypass; R2.1 guard precedence for unconfirmed Contacts; new valid GSTIN confirmation; existing confirmed GSTIN Contact linking + placeholder cleanup; existing unconfirmed GSTIN enrichment & promotion; multi-turn partial persistence across pauses; opening-enquiry carry-forward into Enquiry AI; invalid GSTIN guidance; unregistered/no-GSTIN 4-field capture + escalation; 3-retry max-attempt escalation; shared enforcement across WhatsApp, Email, and Web Simulator; per-Lab GSTIN uniqueness (R12). |
| **3. `updateAndConfirmCustomer(pool, scope, customerId, patch)`** (CRM integration) | Real Neon Postgres + RLS | `customers:write` RBAC (`sales` & `lab_admin` allowed, `marketing` → `ForbiddenError`), GSTIN validation & duplicate conflict error, audit log creation, and immediate Onboarding Gate bypass on the Contact's next `handleInboundEnquiry` turn. |

---

## 6. Verification Checkpoints

| After Step | Verify By | Fail Action |
| :--- | :--- | :--- |
| **Task 1** (Schema + Domain + Gate Hook) | `npm run db:migrate && npm test` (existing suites + new `onboarding/domain.test.ts` + confirmed bypass) | Fix migration, RLS grants, or confirmed fixtures before building multi-turn onboarding. |
| **Task 2** (Core Onboarding Gate Flow) | `npx vitest run src/modules/onboarding/onboarding-gate.test.ts` | Fix extraction, GSTIN linking, or opening-enquiry resume before adding edge guardrails or UI. |
| **Task 3** (Validation, No-GSTIN, 3-Retry) | `npx vitest run src/modules/onboarding/onboarding-gate.test.ts` | Fix state transitions or escalation payload before shipping. |
| **Task 4** (Web Simulator Persona + Inspector) | `npm run typecheck` + Simulator API & UI check for Confirmed vs. New Prospect personas | Fix route schema or inspector state mapping. |
| **Task 5** (Inbox Badges + Customers Confirm UI) | `npx vitest run src/modules/crm/customer-verification.test.ts && npm run typecheck && npm test` | Fix RBAC, GSTIN conflict handling, or UI state sync before declaring complete. |

---

## 7. Migration & Rollback Notes

- **Forward migration (`0006_legal_ai_onboarding.sql`):**
  - Idempotent (`ADD COLUMN IF NOT EXISTS`, `CREATE UNIQUE INDEX IF NOT EXISTS`).
  - Normalizes existing `core.customers.gstin_text` before creating `idx_customers_lab_gstin_unique`.
  - Existing `confirmed` seeded/synced Customers remain `confirmed` with `awaiting_staff_review = false` and bypass the gate seamlessly.
- **Rollback strategy:**
  - Schema changes are strictly additive (nullable `onboarding_state`, defaulted `awaiting_staff_review`, partial unique index). Rolling back application code requires no destructive schema drop; if needed, the index and two columns can be dropped cleanly without data loss to existing Customers or Conversations.

---

## 8. Acceptance Criteria

- [ ] **R1–R2.1:** Inbound messages on WhatsApp, Email, and Web Simulator all pass through the shared Onboarding Gate in `handleInboundEnquiry`, strictly after opt-out, owner-silence, Pricing Firewall, and explicit human-handoff guards.
- [ ] **R3–R3.2:** Confirmed Contacts bypass the gate directly to Enquiry AI; unknown or unconfirmed Contacts are held in the Onboarding Gate.
- [ ] **R4–R4.2:** Valid GSTIN matching an existing confirmed Customer links the Contact and proceeds immediately; matching an existing unconfirmed Customer reuses/enriches and promotes it once complete; new valid GSTIN confirms immediately with zero manual approval.
- [ ] **R5–R5.3:** Collects all 5 required fields in a single concise message, pre-filling known channel/DB fields, accepting natural-language replies in any order, and persisting partial progress across turns.
- [ ] **R6:** Opening testing enquiry or FAQ is acknowledged during onboarding and automatically answered/processed by Enquiry AI immediately upon confirmation without making the Contact repeat it.
- [ ] **R7–R9:** Enforces Indian 15-char GSTIN mod-36 checksum, E.164 phone, email, and 2-char name validation; supports Unregistered/No-GSTIN 4-field capture + `unconfirmed` (`awaitingStaffReview = true`) escalation; escalates after 3 invalid/incomplete attempts with partial details attached.
- [ ] **R10–R10.1:** Web Simulator provides Persona Switcher (Existing Confirmed Customer vs. New Unregistered Prospect) and live Onboarding Gate status + captured fields inspector.
- [ ] **R11–R11.1:** Inbox and Customers pages display Customer `Verification Status`; staff with `customers:write` can filter unconfirmed Customers, edit details/GSTIN, and click **Confirm Customer**.
- [ ] **R12–R13:** Per-Lab GSTIN uniqueness enforced in Postgres; all existing test suites pass with confirmed fixtures, and all new Onboarding Gate & CRM verification tests pass (`npm test` + `npm run typecheck`).

---

## 9. Task Breakdown (Vertical Tracer-Bullet Slices)

### Dependency Graph

```text
Task 1 (Schema + Domain Validators + Gate Bypass Hook + Confirmed Fixtures)
  └──> Task 2 (Multi-turn Extraction + GSTIN Dedup/Linking + Opening-Enquiry Carry-Forward)
         ├──> Task 3 (Invalid GSTIN + Unregistered/No-GSTIN Fallback + 3-Retry Escalation)
         ├──> Task 4 (Web Simulator Persona Switcher + Onboarding Gate Inspector)
         └──> Task 5 (Inbox Verification Badges + Customers Edit & Manual Confirm)
```

---

### Task 1: Schema Foundation, Pure Onboarding Validators & Confirmed Bypass Tracer Bullet
- **Delivers:** Adds migration `0006_legal_ai_onboarding.sql` (per-Lab unique normalized GSTIN index, `customers.awaiting_staff_review`, `conversations.onboarding_state`), implements pure GSTIN/phone/email/name validators and field evaluator in `onboarding/domain.ts`, surfaces `customerStatus` on `ContactRecord` and `ConversationRecord`, normalizes GSTIN on write in `crm` and `sync`, wires the Onboarding Gate bypass/hold check into `handleInboundEnquiry` after R2.1 guards, and updates existing Enquiry/Takeover test fixtures to use confirmed Customers.
- **Files:**
  - `src/db/migrations/0006_legal_ai_onboarding.sql` (new)
  - `src/db/schema.ts`
  - `src/modules/onboarding/domain.ts` (new)
  - `src/modules/onboarding/domain.test.ts` (new)
  - `src/modules/crm/index.ts`
  - `src/modules/inbox/index.ts`
  - `src/modules/sync/index.ts`
  - `src/modules/enquiry/index.ts`
  - `src/modules/enquiry/enquiry-flow.test.ts`
  - `src/modules/inbox/takeover.test.ts`
- **Blocked by:** none
- **Agent:** `builder`
- **Verify:** `npm run db:migrate && npx vitest run src/modules/onboarding/domain.test.ts && npm test`

### Task 2: Core Onboarding Gate — Multi-Turn Extraction, GSTIN Deduplication & Opening-Enquiry Resume
- **Delivers:** Extends `LlmClient` (`GeminiLlmClient` + `DeterministicFallbackLlmClient`) with `extractOnboardingFields`, implements `handleOnboardingGateTurn` with channel/DB pre-fill, single-message missing-field prompting, per-turn `onboarding_state` persistence, existing confirmed/unconfirmed GSTIN deduplication & transactional Contact re-linking, instant confirmation for new valid GSTINs, and automatic Enquiry AI carry-forward of the Contact's opening enquiry across WhatsApp, Email, and Web Simulator.
- **Files:**
  - `src/modules/enquiry/llm-client.ts`
  - `src/modules/onboarding/index.ts` (new)
  - `src/modules/enquiry/index.ts`
  - `src/modules/crm/index.ts`
  - `src/modules/onboarding/onboarding-gate.test.ts` (new)
- **Blocked by:** Task 1
- **Agent:** `builder`
- **Verify:** `npx vitest run src/modules/onboarding/onboarding-gate.test.ts`

### Task 3: Validation Guardrails — Invalid GSTIN, Unregistered/No-GSTIN Fallback & 3-Retry Escalation
- **Delivers:** Completes all failure and fallback paths in `handleOnboardingGateTurn`: clear invalid-GSTIN guidance inviting correction or no-GSTIN declaration, Unregistered/No-GSTIN 4-field capture saving `unconfirmed` + `awaitingStaffReview = true` and escalating to Lab staff, and the 3-attempt max-retry guardrail escalating the Conversation with all captured partial fields attached.
- **Files:**
  - `src/modules/onboarding/domain.ts`
  - `src/modules/onboarding/index.ts`
  - `src/modules/onboarding/onboarding-gate.test.ts`
- **Blocked by:** Task 2
- **Agent:** `builder`
- **Verify:** `npx vitest run src/modules/onboarding/onboarding-gate.test.ts`

### Task 4: Web Simulator Persona Switcher & Onboarding Gate Inspector
- **Delivers:** Adds Persona Switcher to `/simulator` (Existing Confirmed Customer picker vs. New Unregistered Prospect with optional phone/email) and live Onboarding Gate inspector showing verification state (`Confirmed`, `Onboarding`, `Unregistered — Escalated`) and captured onboarding fields, wired through `/api/simulator/messages`.
- **Files:**
  - `src/app/api/simulator/messages/route.ts`
  - `src/app/(app)/simulator/page.tsx`
  - `src/app/(app)/simulator/simulator-client.tsx`
- **Blocked by:** Task 2
- **Agent:** `builder`
- **Verify:** `npm run typecheck` + verify both personas in Web Simulator (`/api/simulator/messages` & UI).

### Task 5: Lab Staff Verification UI — Inbox Status Badges & Customers Edit + Manual Confirm
- **Delivers:** Displays Customer `Verification Status` badges (`Confirmed`, `Unconfirmed`, `Awaiting Review`) in Inbox and Customers; adds `updateAndConfirmCustomer` in `crm` + `PATCH /api/customers/[id]` (`customers:write` RBAC, GSTIN validation/uniqueness, audit log) and interactive unconfirmed filter, inline Customer/Contact edit, and **Confirm Customer** action on `/customers`, with integration tests verifying immediate gate bypass after staff confirmation.
- **Files:**
  - `src/modules/crm/index.ts`
  - `src/modules/crm/customer-verification.test.ts` (new)
  - `src/app/api/customers/[id]/route.ts` (new)
  - `src/app/(app)/customers/page.tsx`
  - `src/app/(app)/customers/customers-client.tsx` (new)
  - `src/app/(app)/inbox/inbox-client.tsx`
- **Blocked by:** Task 2
- **Agent:** `builder`
- **Verify:** `npx vitest run src/modules/crm/customer-verification.test.ts && npm run typecheck && npm test`
