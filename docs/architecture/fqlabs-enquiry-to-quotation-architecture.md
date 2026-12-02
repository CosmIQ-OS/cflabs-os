# Enquiry-to-Quotation AI + HITL System Architecture (Customer Message → Quotation Dispatch)

> **Focused Scope:** Strictly covers the pre-analytical commercial pipeline from the moment a **customer sends an inquiry message** (WhatsApp / Email / Web Chat) through **customer verification, regulatory product/service scoping, AI-assisted package recommendation, Human-in-the-Loop `(H)` approvals, deterministic GST quotation generation, multi-channel dispatch, and 3-day automated follow-up**. Downstream bench testing, instrument integration, CoA release, and sample disposal are explicitly out of scope here (handled by downstream LIMS / Lakshya QLIMS 5.0).

---

## 1. End-to-End Enquiry-to-Quotation Workflow Breakdown (What, Where, When)

Grounded 1:1 in your 3 handwritten workflow sheets (`Category Map`, `Chat + DB Dashboard HITL Flow`, `Intake Decision Tree`) and the 3 Lakshya QLIMS 5.0 quotation tabs (`Quotation Details`, `Products`, `Bill Sundries`).

```mermaid
flowchart LR
    M0["1. Customer Message<br/>WhatsApp / Email"] --> M1["2. Intake AI &<br/>Customer Verification"]
    M1 -->|"Existing"| M2["3. Business Type &<br/>Product / FSSAI Map"]
    M1 -->|"New Customer"| H1["(H1) New Customer<br/>Onboarding & Guidance"]
    H1 --> M2
    M2 --> M3["4. Service & Tier AI<br/>(Standard / Custom / Basic)"]
    M3 -->|"Defined Service<br/>(c >= 0.92)"| M4["5. Deterministic Pricing,<br/>GST & Quote PDF"]
    M3 -->|"Unfamiliar / No Defined Service /<br/>New Items / Custom"| H2["(H2) Technical Scoping,<br/>Category Basic Commons & Fee Gate"]
    H2 -.->|"Ask Elements<br/>(WA / Email)"| M0
    H2 --> M4
    M4 -->|"Discount / Custom<br/>Sundries / New Item"| H3["(H3) Commercial Quote<br/>Sign-Off Gate"]
    H3 --> M5["6. Immutable Store &<br/>WA / Email Dispatch"]
    M4 -->|"Standard Catalog<br/>Auto-Pass"| M5
    M5 --> M6["7. 3-Day Automated<br/>Follow-Up Loop"]
    M6 -.->|"Edit Tests (v2)"| M3
    M6 -.->|"First Reject: Price / Service / Other"| H5["(H5) Negotiation &<br/>Counter-Offer Approval"]
    H5 -->|"Approved Counter-Quote (direct send)"| M5
    M6 -.->|"Counter-Quote Rejected (context memory)"| H5
    M6 -.->|"Accepted / PO"| M7["8. Sample Requirement<br/>& Client Package"]
    M7 --> M8["9. Razorpay Payment<br/>(Last Approved Total)"]
    M8 --> M9["10. Order Confirmed &<br/>Thank-You (WA / Email)"]
    M9 --> M10["11. Live Admin Order<br/>Dashboard + LIMS Handoff"]
```

### Stage-by-Stage Matrix (What, Where, When)

| Stage | **What** (Exact Activity) | **Where** (Interface / Service) | **When** (Trigger & SLA) | **Inputs** | **Outputs** | **Actors** |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Message Ingest & Session Start** | Receive inbound customer text, voice note, or product-label/TRF photo; capture `Name`, `Phone`, `Email`; open or resume conversation in the unified `Chat + Database` Dashboard. | WhatsApp Business Cloud API, Email (Brevo/SMTP) + Operator Dashboard | On customer message (`T+0s`); acknowledgment `< 3s`. | Inbound WhatsApp/Email payload, sender phone/email, attachments. | `conversation_id`, persisted message record, real-time Dashboard update. | Customer, Omnichannel Gateway. |
| **2. Customer Verification (`Existing` vs `New`)** | Match sender `Phone`, `Email`, or `GSTIN` against Customer Master. If **Existing**, load `Customer Code`, GST state, past quotations, and contact person. If **New**, collect onboarding info and route to `(H1)`. | Verification Service + Customer DB + `H1` Dashboard Queue | Immediately after `Start` slot capture (`< 5s` Existing; `15m` SLA for New `H1`). | Phone, email, business name, optional GSTIN. | Verified `customer_id` + state tax profile (`CGST+SGST` vs `IGST`), OR `HITL-H1` task. | Intake AI (`AI-1`), Front-Desk Staff (`H1`). |
| **3. Business Type, Product & Regulatory Map** | Identify `Business Type` (e.g., `Bakery`, `Medical`, Food Manufacturer, Water, Ayurvedic) → map to canonical `Product` (e.g., `BAKERY AND CONFECTIONARY [013, GM]`, `CONSTRUCTION WATER [CNW, LTR]`) → classify **`FSSAI (Standard)?`** vs **`Non-FSSAI`** (BIS / KSPCB / Export / Custom). | Category & Regulatory Classifier (`AI-2`) + Canonical Product MDM | Once customer is verified & product mentioned (`< 5s`). | Customer chat text/photo, `Business Type`, canonical Product catalog. | `product_id`, `regulatory_track` (`FSSAI` / `NON_FSSAI`), confidence score $c$. | Intake AI (`AI-2`), Customer. |
| **4. Service Discovery & Tiered Recommendation** | Branch A (`Service Known = Yes`): match requested parameters directly.<br>Branch B (`Ask / Custom`): ask *"What is the reason?"* (licensing, shelf-life, routine QC, export), retrieve **"How Handled Previously"** via RAG, and present **`[Standard]`** (full statutory/historical), **`[Custom]`** (client-specified tests / ask elements), and **`[Basic]`** (minimum category common tests) bundles.<br>Branch C (`Unfamiliar product` / `No Defined Service` / `New Items`): **do not auto-suggest** — auto-map to the nearest category, pull that category's basic common tests, and route to `(H2)` for human approval; run the **`ask elements`** loop via WhatsApp/Email. | Historical Quotation RAG (`AI-3`) + Category Common-Test Index + `H2` Technical Scoping Queue | After product & regulatory classification (`< 5s` defined; `2h` SLA for `H2` new/unfamiliar item). | `product_id`, regulatory track, testing reason, historical quotations (`pgvector`), canonical parameter catalog, category basic common-test sets. | Confirmed `parameter_id[]` (with `Lab Unit`, `Min Wt`, `Min Days`), OR human-approved category basic commons + `HITL-H2` task. | RAG AI (`AI-3`), Technical Coordinator (`H2`), Customer. |
| **5. Deterministic Pricing, Bill Sundries & Quote Assembly** | Look up exact `Std Fee` per parameter, sum total `Min Wt` (e.g., `100 GM`) and max `Min Days` (e.g., `3 days`), calculate `Bill Sundries` (`Discount`, `Other Charges`, `Sampling and travelling expense`, `SGST @9% + CGST @9%` or `IGST @18%`, `Round Off`), and render PDF using `[Quotation Template]`. | Deterministic Pricing/Tax Engine + PDF Renderer + `H3` Approval Queue | Upon confirmed parameter list (`< 3s` standard; `30m` SLA if `H3` triggered). | Canonical `parameter_id[]`, `Sampling By` (Client vs Lab), `Delivery Mode`, `Location`, effective-dated `tax_rules` (no abolished `KFC @1%`). | Immutable `quotation_version` (`FQLAB/xxxx/26-v1`), rendered Quotation PDF, optional QLIMS 5.0 sync payload. | Pricing Engine, Sales/Lab Coordinator (`H3`). |
| **6. Immutable Storage & Multi-Channel Dispatch** | Persist versioned quotation record & PDF in cloud DB/S3 (`Q - Is Quotation stored? ✓`); send Quotation PDF to customer on **WhatsApp** and/or **Email** with delivery/read receipt tracking. | Quotation Store + Notification Hub | Immediately on auto-pass, `H3`, or `H5` approval (`< 10s`). | Approved `quotation_version`, signed PDF URL, customer channel preference. | Stored immutable quote record, WhatsApp/Email delivery & read status, `quotation.sent` event. | Notification Service, Customer. |
| **7. Automated 3-Day Follow-Up, Rejection & Negotiation Loop** | Start durable `72-hour` follow-up timer. Auto-cancel if customer replies/accepts. At `T+72h`, send contextual WhatsApp/Email follow-up. On **ACCEPT/PO** → proceed to sample requirement confirmation. On **EDIT tests** → spawn immutable revision (`v2` / `R1`). On **REJECT** → ask the reason, classify as **Pricing / Services / Other** (customer types an Other reason); Pricing asks the customer's target price and computes the requested discount %, Services retrieves better/least matching packages, and Other captures the typed reason. Send the first negotiation case to **`H5`** for a single admin approval/counter-offer; **H5 approval dispatches the counter-quote directly via the dispatch node (N14/M5) — no rebuild pass**. If the counter-quote is rejected, the reason and full context memory return **directly to `H5`**, skipping `AI-4` and the normal workflow. Max **3 rounds**, then `H4`. If silent at Day 6, alert Sales Coordinator (`H4`). | Temporal Durable Workflow + Negotiation AI (`AI-4`) + `H5` Queue + Operator Dashboard | `T+72h` post-dispatch (Day 6 human escalation). | `quotation_id`, channel opt-in consent, conversation status, rejection reason (Pricing / Services / Other), target price / service gap, round count. | Automated Day-3 nudge, `v2` revision flow, `ACCEPTED` handoff event, approved counter-offer, or `H4` sales callback task. | Temporal Scheduler, Negotiation AI (`AI-4`), Sales Admin (`H5`), Sales Coordinator (`H4`). |
| **8. Post-Acceptance Sample Requirement & Razorpay Payment** | Only after the quotation is fully **ACCEPTED** (or PO received), confirm the final package and request the required number of samples. Capture `Delivery Mode`, `Sampling By` (Client vs Lab), `Location`, sample count and total `Min Wt`, then create a **Razorpay order / payment link for the last approved quotation total**, send it on WhatsApp/Email, and verify the Razorpay webhook. Amount is read only from the immutable accepted `quotation_version.grand_total` — zero AI math. | Sample Request Service + Razorpay Orders/Payment Links + WhatsApp/Email Chat UI | Immediately on `quotation.accepted` / PO (`< 10s`); payment link `< 3s`; webhook verified in real time. | Accepted `quotation_version.grand_total`, final `parameter_id[]`, `total_min_wt`, customer logistics, Razorpay webhook. | `sample_request` JSON, customer sample-requirement message, Razorpay payment link, `payment.captured` / `payment.failed`, receipt. | Notification Hub, Customer, Payment Service. |
| **9. Order Confirmation, Thank-You & Live Admin Status** | On `payment.captured`, mark the order **CONFIRMED**, send a branded **thank-you message on WhatsApp/Email** with the order summary and payment receipt, emit `order.confirmed`, hand off to LIMS accessioning, and stream live order/payment/sample status to the admin dashboard. | Order State Machine + Notification Hub + Live Dashboard (WebSocket/SSE) + QLIMS/LIMS handoff | Immediately on `payment.captured` (`< 5s`); dashboard updates are real-time. | `payment.captured`, accepted `quotation_version`, `sample_request`, customer channel preference. | `order.confirmed`, thank-you message + receipt, live order status card, status timeline, admin alerts. | Notification Hub, Customer, Admin/Operations, Downstream LIMS. |

---

## 2. AI vs. Human-in-the-Loop (HITL) Architecture (Enquiry-to-Quotation)

### 2.1 Core Safety Rule: The Pricing Firewall

To prevent hallucinations, unauthorized discounts, or wrong statutory test advice, the architecture enforces a hard **Pricing Firewall**:
- **Customer-Facing Enquiry AI (`AI-1`, `AI-2`, `AI-3`, `AI-4`)** can converse, collect requirements, ask *"what is the reason?"*, and present test bundles (`[Standard]`, `[Custom]`, `[Basic]`) — **it has zero write access to pricing tables and never computes GST, totals, or discounts in LLM text.**
- **Custom & Unfamiliar Path:** `[Custom]` covers client-specified tests / `ask elements`. For an unfamiliar or new product, the AI auto-finds the nearest category and pulls that category's **basic common tests**, then routes the proposal to `H2` for human approval instead of auto-suggesting it to the customer.
- **Negotiation Firewall:** `AI-4` may ask for the customer's target price and compute the requested % gap, and may categorize a rejection as Pricing / Services / Other, but it **never promises a discount**. Every negotiated change is approved by a human at `H5`. H5 approval dispatches the counter-quote **directly**; repeat counter-quote rejections return to H5 with full context memory instead of restarting the workflow.
- **Payment Integrity:** The Razorpay order amount is read **only** from the immutable accepted `quotation_version.grand_total` (last approved quotation). The backend creates the Razorpay order — never the client/browser — and every webhook is HMAC-SHA256 verified and idempotently reconciled before the order is marked `PAID` / `CONFIRMED`.
- **Internal Deterministic Quotation Engine** owns all math (`Std Fee`, `Min Wt`, `Min Days`, `SGST/CGST/IGST`, `Sampling & travelling expense`, `Round Off`) and reads strictly from validated database rows.

### 2.2 AI Subsystems Under the Hood

| Module | Role | Under-the-Hood Stack | Confidence Thresholds | Fallback & Guardrail Logic |
| :--- | :--- | :--- | :--- | :--- |
| **`AI-1`: Conversational Intake & Entity Extractor** | Handles multi-turn WhatsApp/Email chat & voice notes (English, Malayalam, Hindi); collects `Name`, `Phone`, `Email`, `Business Type`, `Product`, `Service`, `Reason`. | Tool-calling LLM (Gemini 2.5 Flash/Pro) + State Machine (LangGraph/Temporal) + ASR (Chirp/Whisper). | $\tau_{\text{auto}} \ge 0.90$<br>$\tau_{\text{review}} = 0.70\text{–}0.89$<br>Fallback $< 0.70$ | Deterministic regex + GSTN API check on phone/email/GSTIN. Low confidence, frustrated sentiment, or `New Customer` immediately hands conversation to `H1` Dashboard takeover. |
| **`AI-2`: Regulatory & Product Taxonomy Classifier** | Maps free-text client descriptions ("biscuit shelf life", "borewell water for building") to canonical QLIMS `Product` (`BAKERY AND CONFECTIONARY [013]`, `CONSTRUCTION WATER [CNW]`) and `FSSAI (Standard)` vs `Non-FSSAI`. | Hybrid vector + keyword classifier over canonical Product Master & FSSAI/BIS/KSPCB taxonomy. | $\tau_{\text{auto}} \ge 0.92$<br>Review $0.75\text{–}0.91$<br>Fallback $< 0.75$ | Must output an active `product_id` from DB. If ambiguous or multi-matrix, asks 1 targeted clarifying question; if still $< 0.92$, routes to `H2`. |
| **`AI-3`: Historical Quotation RAG ("How Handled Previously") & Tier Builder** | Searches prior approved quotations + Service Catalog + Category Common-Test Index to recommend **`[Standard]`**, **`[Custom]`**, and **`[Basic]`** packages with provenance citations (*"Similar Bakery FSSAI quote `FQLAB/5284/26`"*). For unfamiliar/new products, auto-finds the nearest category and its basic common tests and routes them to `H2` for approval instead of auto-suggesting. | **PostgreSQL `pgvector`** (dense HNSW embeddings) + **BM25** lexical search + Cross-Encoder reranker. | $\tau_{\text{auto}} \ge 0.92$ (Known product/category)<br>Unfamiliar / Unmapped / `New Items` → mandatory `H2` | Strict foreign-key check on every suggested `parameter_id` (zero hallucinated test names). Never invents a category; no confident category match goes to `H2`. Automatically flags legacy catalog duplicates (like duplicate `ACID INSOLUBLE ASH (ON DRY BASIS)`). |
| **`AI-4`: Rejection Reason & Negotiation AI** | Asks why a quotation was rejected and classifies it as **Pricing**, **Services**, or **Other** (customer types the reason). Pricing: asks the customer's target price and computes the requested discount % gap vs the current quote. Services: captures the gap and retrieves better/least matching packages. | LLM reason classifier + entity extractor over quotation context + catalog alternatives. | $\tau_{\text{category}} \ge 0.90$<br>Ambiguous → one clarifying question<br>First rejection only; repeat counter-quote rejections resume at `H5` with memory | Never promises or quotes a discount; only prepares an approval brief for `H5`. Other reasons are captured verbatim and never auto-treated as a discount. |
| **`AI-1b`: Attachment OCR / Product-Label Extractor** | Extracts product name, ingredient list, or requested test table if a customer sends a WhatsApp photo of a product label, old test report, or handwritten list. | Multimodal VLM (Gemini Vision / PaddleOCR-VL) with field-level confidence scores. | $\tau_{\text{auto}} \ge 0.95$ (typed)<br>$< 0.95$ → highlighted review | Displays cropped source photo alongside extracted parameters in the Dashboard so human staff can confirm in 1 click. |

### 2.3 Mandatory Human Approval Gates (`H1`–`H5`)

Directly implementing every `(H)` checkpoint from your handwritten sheets:

| Gate | Name | Trigger Condition | Owner Role | System Enforcement | SLA |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`H1`** | **New Customer Onboarding & Guidance** *(Note 2 `(H)`)* | Sender not matched in Customer Master (`New`), missing/invalid GSTIN, or requests credit terms. | Front-Desk / CRM Staff | Pauses formal quotation until human verifies `Name`, `Contact Person`, `Address`, `GSTIN` (setting intra-state `CGST+SGST` vs inter-state `IGST`) and guides onboarding. | `15 min` (escalates at `30 min`). |
| **`H2`** | **New Item / Unmapped Service & Regulatory Scope Gate** *(Notes 1 & 2 `(H)`)* | `No Defined Service`, `New Items` requested (`ask elements → fix`), AI mapping confidence $< 0.92$, or non-FSSAI custom test request. | Technical Coordinator / Lab Manager | Uses WhatsApp/Email `ask elements` loop to clarify exact analytes/matrix, sets approved `Fee`, `Min Wt`, `Min Days`, confirms lab capability (ISO 17025 §7.1), and optionally promotes item to Master Catalog. | `2 hours` (escalates at `4 hours`). |
| **`H3`** | **Commercial Quote Approval Gate** | Any `Discount > 0%`, manual `Sampling and travelling expense` (`Sampling By = Lab`), `Other Charges`, high-value quote (e.g., `> ₹25,000`), or `H2`-created custom items. | Sales / Branch Coordinator | Pre-filled Quote Preview in Dashboard showing exact line items, GST breakdown, and PDF preview; requires 1-click **Approve & Send**. *(100% standard catalog quotes with 0% discount can be configured for Auto-Send or 1-click Human Review per branch policy.)* | `30 min`. |
| **`H4`** | **Unconverted Quote Escalation Gate** | Customer does not respond after automated **Day-3 Follow-Up** (reaches Day 6) OR automated negotiation exceeds **3 rounds** without agreement. | Sales Executive | Surfaces warm lead card on Dashboard with full WhatsApp/Email transcript, quote PDF, and negotiation history for personal human follow-up call. | `Day 6` (`4h` callback SLA). |
| **`H5`** | **Negotiation & Counter-Offer Approval** | Customer rejects a quotation for **Pricing**, **Services**, or **Other** (typed reason) and `AI-4` prepares a negotiation case; or customer replies with a counter-offer. | Sales Admin / Branch Head (Finance escalation above policy cap) | Reviews current total vs target price, requested discount %, service alternatives, or typed Other reason. Approves the requested %, sets a lower counter %, or selects the best/least matching package. **H5 approval is the single sign-off and directly dispatches the counter-quote** (no N10/N11/N13 rebuild). If the customer rejects the counter-quote, the reason returns to H5 with full context memory. Max 3 rounds, then `H4`. | `30 min`. |

---

## 3. Scalable Engineering Blueprint (Enquiry-to-Quotation Core)

### 3.1 Answering the Database Question & Schema Design

- **Database Engine:** Dedicated **PostgreSQL 16 + `pgvector`** (relational ACID truth + semantic RAG vector search in one cluster — zero extra vector DB ops overhead) + **Redis** (conversation lock & rate limiting) + **S3** (immutable quotation PDFs & WhatsApp media attachments).
- **Clean MDM Migration from Lakshya QLIMS 5.0:** Import existing Customers, Products, and Parameters through a **Deduplication Pipeline** that collapses duplicate rows (such as the two identical `ACID INSOLUBLE ASH (ON DRY BASIS)` records) into one canonical `parameter_id` while storing legacy QLIMS codes in `parameter_legacy_aliases` for seamless Phase-1 bridge sync.

```mermaid
erDiagram
    LABS ||--o{ BRANCHES : operates
    LABS ||--o{ CUSTOMERS : manages
    CUSTOMERS ||--o{ CONTACTS : has
    LABS ||--o{ PRODUCTS : catalogs
    PRODUCTS ||--o{ PARAMETERS : defines
    LABS ||--o{ SERVICE_PACKAGES : bundles
    CUSTOMERS ||--o{ CONVERSATIONS : starts
    CONVERSATIONS ||--o{ MESSAGES : contains
    CONVERSATIONS ||--o{ QUOTATIONS : generates
    QUOTATIONS ||--o{ QUOTATION_VERSIONS : versions
    QUOTATION_VERSIONS ||--o{ QUOTATION_ITEMS : line_items
    LABS ||--o{ TAX_RULES : effective_dated
    LABS ||--o{ HITL_TASKS : routes
    LABS ||--o{ AUDIT_LOG : records
```

#### Critical Table Patterns
- **`quotations` & `quotation_versions` (Immutable Contract Storage):**
  - `quotations`: `id`, `lab_id`, `branch_id`, `ref_no` (`FQLAB/5291/26`), `customer_id`, `conversation_id`, `status` (`DRAFT | PENDING_HITL | SENT | REVISED | ACCEPTED | EXPIRED`), `active_version_no`, `followup_stage`.
  - `quotation_versions`: `version_no`, `delivery_mode`, `sampling_by`, `location`, `subtotal`, `sundries_json` (`discount`, `other_charges`, `sampling_travel_expense`, `sgst_9`, `cgst_9`, `igst_18`, `round_off`), `grand_total`, `total_min_wt`, `max_min_days`, `pdf_s3_uri`, `approved_by_user_id`, `sent_at`.
  - `quotation_items`: `product_id`, `parameter_id`, `tier_selected` (`STANDARD | CUSTOM | BASIC`), `regulatory_track`, `std_fee`, `applied_fee`, `min_days`, `min_wt`, `unit`.
  - `quotation_negotiations`: `quotation_id`, `round_no`, `rejection_category` (`PRICING | SERVICES | OTHER`), `target_price`, `requested_discount_pct`, `other_reason`, `h5_approved_by_user_id`, `approved_discount_pct`, `approved_service_change`, `status` (`PENDING_H5 | APPROVED | COUNTERED | FAILED`).
  - `sample_requests`: `quotation_id`, `accepted_version_no`, `sample_count`, `total_min_wt`, `delivery_mode`, `sampling_by`, `location`, `requested_at`, `status`.
  - `orders`: `id`, `lab_id`, `quotation_id`, `accepted_version_no`, `customer_id`, `status` (`AWAITING_PAYMENT | PAID | CONFIRMED | SAMPLE_PENDING | ACCESSED | CLOSED`), `grand_total`, `confirmed_at`.
  - `payments`: `id`, `order_id`, `quotation_id`, `provider` (`RAZORPAY`), `razorpay_order_id`, `razorpay_payment_id`, `amount`, `currency` (`INR`), `status` (`CREATED | PENDING | PAID | FAILED | EXPIRED | REFUNDED`), `webhook_payload_hash`, `captured_at`.
  - `order_status_events`: `order_id`, `event_type` (`PAYMENT_LINK_SENT | PAYMENT_CAPTURED | PAYMENT_FAILED | ORDER_CONFIRMED | SAMPLE_REQUESTED | SAMPLE_ACCESSED`), `payload_json`, `created_at` — streamed to the live admin dashboard.
- **`tax_rules` (Effective-Dated):** Stores `SGST @9%`, `CGST @9%`, `IGST @18%`, and `Round Off` with `valid_from / valid_to` dates — retiring abolished `KFC @1%` cleanly without deleting historical invoices.
- **`quotation_embeddings` (`pgvector` HNSW):** Indexes anonymized historical `(business_type, product_name, regulatory_track, reason, parameter_list)` vectors to power **"How Handled Previously"** recommendations.

### 3.2 Integration & Event-Driven Layer

| Layer | Technology & Protocol | Responsibility |
| :--- | :--- | :--- |
| **Omnichannel Ingress & Egress** | **WhatsApp Business Cloud API** (Webhooks + Meta-approved Templates) & **Email** (Brevo / SES inbound webhook + SMTP/API) | Receives customer messages, voice notes, and images; dispatches Quotation PDFs and 3-Day Follow-Ups with delivery/read receipts. |
| **External Verification** | **GSTN Verification API** | Validates Indian GSTIN during `H1`, auto-extracting Legal Name, Address, and State Code (`32` = Kerala → `SGST 9% + CGST 9%`; other states → `IGST 18%`). |
| **Payment Gateway** | **Razorpay Orders API + Payment Links + HMAC-verified Webhook** | Creates the payment order strictly from the last approved `quotation_version.grand_total`, sends the link on WhatsApp/Email, verifies `payment.captured` / `payment.failed`, and reconciles idempotently. |
| **Live Admin Dashboard** | **WebSocket / Server-Sent Events + PostgreSQL LISTEN/NOTIFY or transactional outbox** | Streams live order, payment and sample status (`AWAITING_PAYMENT → PAID → CONFIRMED → SAMPLE_PENDING → ACCESSED`) to the admin dashboard with SLA timers and failure alerts. |
| **Event Bus & Outbox** | **Transactional Outbox → Kafka / NATS JetStream** | Guarantees zero lost messages or dropped quotations across `inquiry.received`, `hitl.task.created`, `quotation.approved`, `quotation.sent`, `quotation.accepted`. |
| **Durable Timers & Loops** | **Temporal.io** | Runs the **3-Day Follow-Up** (`sleep(72h)` auto-cancelled if customer replies/accepts), **HITL SLA Escalations** (`15m` for `H1`, `2h` for `H2`, `30m` for `H3`), and Quote Validity Expiry (`30d`). |
| **Legacy Coexistence Bridge** | **Lakshya QLIMS 5.0 Sync Worker** (Optional Phase 1) | Pushes `ACCEPTED` quotations and verified `New Customers` into Lakshya QLIMS 5.0 via its database/staging adapter so bench teams keep working uninterrupted while quotation turnaround drops from hours to minutes. |
| **Outbound Webhooks** | **HMAC-SHA256 Signed Webhooks + DLQ** | Emits `quotation.accepted` so any downstream LIMS, CRM, or ERP can automatically spin up a Sample Receiving Work Order. |

### 3.3 Multi-Branch Scalability, Compliance & Security
- **Multi-Tenant / Multi-Branch Isolation:** PostgreSQL **Row-Level Security (RLS)** on `lab_id`, plus branch-scoped sequence counters (`FQLAB/{seq}/{fy}`), branch-specific GSTIN state codes, and branch letterhead templates.
- **ISO/IEC 17025 §7.1 Contract Review Auditability:** Every AI suggestion, customer clarification (`ask elements`), human `(H1/H2/H3)` sign-off, and quotation revision (`v1 → v2`) is logged in an append-only, SHA-256 hash-chained `audit_log`.
- **Privacy & Consent (India DPDP Act 2023):** Per-channel opt-in consent tracked on every `Contact` (required before automated 3-day WhatsApp follow-ups); PII encrypted at rest (AES-256) and in transit (TLS 1.3); zero customer data used for external LLM training.
