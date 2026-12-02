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
    M2 --> M3["4. Service & Tier AI<br/>(Standard / Suggestion / Basic)"]
    M3 -->|"Defined Service<br/>(c >= 0.92)"| M4["5. Deterministic Pricing,<br/>GST & Quote PDF"]
    M3 -->|"No Defined Service /<br/>New Items / Ask Elements"| H2["(H2) Technical Scoping,<br/>Element Fix & Fee Gate"]
    H2 -.->|"Ask Elements<br/>(WA / Email)"| M0
    H2 --> M4
    M4 -->|"Discount / Custom<br/>Sundries / New Item"| H3["(H3) Commercial Quote<br/>Sign-Off Gate"]
    H3 --> M5["6. Immutable Store &<br/>WA / Email Dispatch"]
    M4 -->|"Standard Catalog<br/>Auto-Pass"| M5
    M5 --> M6["7. 3-Day Automated<br/>Follow-Up Loop"]
    M6 -.->|"Revision / Edit (v2)"| M3
```

### Stage-by-Stage Matrix (What, Where, When)

| Stage | **What** (Exact Activity) | **Where** (Interface / Service) | **When** (Trigger & SLA) | **Inputs** | **Outputs** | **Actors** |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Message Ingest & Session Start** | Receive inbound customer text, voice note, or product-label/TRF photo; capture `Name`, `Phone`, `Email`; open or resume conversation in the unified `Chat + Database` Dashboard. | WhatsApp Business Cloud API, Email (Brevo/SMTP) + Operator Dashboard | On customer message (`T+0s`); acknowledgment `< 3s`. | Inbound WhatsApp/Email payload, sender phone/email, attachments. | `conversation_id`, persisted message record, real-time Dashboard update. | Customer, Omnichannel Gateway. |
| **2. Customer Verification (`Existing` vs `New`)** | Match sender `Phone`, `Email`, or `GSTIN` against Customer Master. If **Existing**, load `Customer Code`, GST state, past quotations, and contact person. If **New**, collect onboarding info and route to `(H1)`. | Verification Service + Customer DB + `H1` Dashboard Queue | Immediately after `Start` slot capture (`< 5s` Existing; `15m` SLA for New `H1`). | Phone, email, business name, optional GSTIN. | Verified `customer_id` + state tax profile (`CGST+SGST` vs `IGST`), OR `HITL-H1` task. | Intake AI (`AI-1`), Front-Desk Staff (`H1`). |
| **3. Business Type, Product & Regulatory Map** | Identify `Business Type` (e.g., `Bakery`, `Medical`, Food Manufacturer, Water, Ayurvedic) → map to canonical `Product` (e.g., `BAKERY AND CONFECTIONARY [013, GM]`, `CONSTRUCTION WATER [CNW, LTR]`) → classify **`FSSAI (Standard)?`** vs **`Non-FSSAI`** (BIS / KSPCB / Export / Custom). | Category & Regulatory Classifier (`AI-2`) + Canonical Product MDM | Once customer is verified & product mentioned (`< 5s`). | Customer chat text/photo, `Business Type`, canonical Product catalog. | `product_id`, `regulatory_track` (`FSSAI` / `NON_FSSAI`), confidence score $c$. | Intake AI (`AI-2`), Customer. |
| **4. Service Discovery & Tiered Recommendation** | Branch A (`Service Known = Yes`): match requested parameters directly.<br>Branch B (`Ask / Suggestion [Custom]`): ask *"What is the reason?"* (licensing, shelf-life, routine QC, export), retrieve **"How Handled Previously"** via RAG, and present **`[Standard]`**, **`[Suggestion]`**, and **`[Basic]`** bundles.<br>Branch C (`No Defined Service` / `New Items`): run **`ask elements`** loop via WhatsApp/Email and escalate to `(H2)`. | Historical Quotation RAG (`AI-3`) + `H2` Technical Scoping Queue | After product & regulatory classification (`< 5s` defined; `2h` SLA for `H2` new item). | `product_id`, regulatory track, testing reason, historical quotations (`pgvector`), canonical parameter catalog. | Confirmed `parameter_id[]` (with `Lab Unit`, `Min Wt`, `Min Days`), OR `ask elements` prompt + `HITL-H2` task. | RAG AI (`AI-3`), Technical Coordinator (`H2`), Customer. |
| **5. Deterministic Pricing, Bill Sundries & Quote Assembly** | Look up exact `Std Fee` per parameter, sum total `Min Wt` (e.g., `100 GM`) and max `Min Days` (e.g., `3 days`), calculate `Bill Sundries` (`Discount`, `Other Charges`, `Sampling and travelling expense`, `SGST @9% + CGST @9%` or `IGST @18%`, `Round Off`), and render PDF using `[Quotation Template]`. | Deterministic Pricing/Tax Engine + PDF Renderer + `H3` Approval Queue | Upon confirmed parameter list (`< 3s` standard; `30m` SLA if `H3` triggered). | Canonical `parameter_id[]`, `Sampling By` (Client vs Lab), `Delivery Mode`, `Location`, effective-dated `tax_rules` (no abolished `KFC @1%`). | Immutable `quotation_version` (`FQLAB/xxxx/26-v1`), rendered Quotation PDF, optional QLIMS 5.0 sync payload. | Pricing Engine, Sales/Lab Coordinator (`H3`). |
| **6. Immutable Storage & Multi-Channel Dispatch** | Persist versioned quotation record & PDF in cloud DB/S3 (`Q - Is Quotation stored? ✓`); send Quotation PDF to customer on **WhatsApp** and/or **Email** with delivery/read receipt tracking. | Quotation Store + Notification Hub | Immediately on auto-pass or `H3` approval (`< 10s`). | Approved `quotation_version`, signed PDF URL, customer channel preference. | Stored immutable quote record, WhatsApp/Email delivery & read status, `quotation.sent` event. | Notification Service, Customer. |
| **7. Automated 3-Day Follow-Up & Revision Loop** | Start durable `72-hour` follow-up timer. Auto-cancel if customer replies/accepts. At `T+72h`, send contextual WhatsApp/Email follow-up; if customer requests edits, spawn immutable revision (`v2` / `R1`); if silent at Day 6, alert Sales Coordinator (`H4`). | Temporal Durable Workflow + Operator Dashboard | `T+72h` post-dispatch (Day 6 human escalation). | `quotation_id`, channel opt-in consent, conversation status. | Automated Day-3 nudge, `v2` revision flow, `ACCEPTED` handoff event, or `H4` sales callback task. | Temporal Scheduler, Sales Coordinator (`H4`). |

---

## 2. AI vs. Human-in-the-Loop (HITL) Architecture (Enquiry-to-Quotation)

### 2.1 Core Safety Rule: The Pricing Firewall

To prevent hallucinations, unauthorized discounts, or wrong statutory test advice, the architecture enforces a hard **Pricing Firewall**:
- **Customer-Facing Enquiry AI (`AI-1`, `AI-2`, `AI-3`)** can converse, collect requirements, ask *"what is the reason?"*, and present test bundles (`[Standard]`, `[Suggestion]`, `[Basic]`) — **it has zero write access to pricing tables and never computes GST, totals, or discounts in LLM text.**
- **Internal Deterministic Quotation Engine** owns all math (`Std Fee`, `Min Wt`, `Min Days`, `SGST/CGST/IGST`, `Sampling & travelling expense`, `Round Off`) and reads strictly from validated database rows.

### 2.2 AI Subsystems Under the Hood

| Module | Role | Under-the-Hood Stack | Confidence Thresholds | Fallback & Guardrail Logic |
| :--- | :--- | :--- | :--- | :--- |
| **`AI-1`: Conversational Intake & Entity Extractor** | Handles multi-turn WhatsApp/Email chat & voice notes (English, Malayalam, Hindi); collects `Name`, `Phone`, `Email`, `Business Type`, `Product`, `Service`, `Reason`. | Tool-calling LLM (Gemini 2.5 Flash/Pro) + State Machine (LangGraph/Temporal) + ASR (Chirp/Whisper). | $\tau_{\text{auto}} \ge 0.90$<br>$\tau_{\text{review}} = 0.70\text{–}0.89$<br>Fallback $< 0.70$ | Deterministic regex + GSTN API check on phone/email/GSTIN. Low confidence, frustrated sentiment, or `New Customer` immediately hands conversation to `H1` Dashboard takeover. |
| **`AI-2`: Regulatory & Product Taxonomy Classifier** | Maps free-text client descriptions ("biscuit shelf life", "borewell water for building") to canonical QLIMS `Product` (`BAKERY AND CONFECTIONARY [013]`, `CONSTRUCTION WATER [CNW]`) and `FSSAI (Standard)` vs `Non-FSSAI`. | Hybrid vector + keyword classifier over canonical Product Master & FSSAI/BIS/KSPCB taxonomy. | $\tau_{\text{auto}} \ge 0.92$<br>Review $0.75\text{–}0.91$<br>Fallback $< 0.75$ | Must output an active `product_id` from DB. If ambiguous or multi-matrix, asks 1 targeted clarifying question; if still $< 0.92$, routes to `H2`. |
| **`AI-3`: Historical Quotation RAG ("How Handled Previously") & Tier Builder** | Searches prior approved quotations + Service Catalog to recommend **`[Standard]`**, **`[Suggestion]`**, and **`[Basic]`** packages with provenance citations (*"Similar Bakery FSSAI quote `FQLAB/5284/26`"*). | **PostgreSQL `pgvector`** (dense HNSW embeddings) + **BM25** lexical search + Cross-Encoder reranker. | $\tau_{\text{auto}} \ge 0.92$ (Defined Service)<br>Unmapped / `New Items` → mandatory `H2` | Strict foreign-key check on every suggested `parameter_id` (zero hallucinated test names). Automatically flags legacy catalog duplicates (like duplicate `ACID INSOLUBLE ASH (ON DRY BASIS)`). |
| **`AI-4`: Attachment OCR / Product-Label Extractor** | Extracts product name, ingredient list, or requested test table if a customer sends a WhatsApp photo of a product label, old test report, or handwritten list. | Multimodal VLM (Gemini Vision / PaddleOCR-VL) with field-level confidence scores. | $\tau_{\text{auto}} \ge 0.95$ (typed)<br>$< 0.95$ → highlighted review | Displays cropped source photo alongside extracted parameters in the Dashboard so human staff can confirm in 1 click. |

### 2.3 Mandatory Human Approval Gates (`H1`–`H4`)

Directly implementing every `(H)` checkpoint from your handwritten sheets:

| Gate | Name | Trigger Condition | Owner Role | System Enforcement | SLA |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`H1`** | **New Customer Onboarding & Guidance** *(Note 2 `(H)`)* | Sender not matched in Customer Master (`New`), missing/invalid GSTIN, or requests credit terms. | Front-Desk / CRM Staff | Pauses formal quotation until human verifies `Name`, `Contact Person`, `Address`, `GSTIN` (setting intra-state `CGST+SGST` vs inter-state `IGST`) and guides onboarding. | `15 min` (escalates at `30 min`). |
| **`H2`** | **New Item / Unmapped Service & Regulatory Scope Gate** *(Notes 1 & 2 `(H)`)* | `No Defined Service`, `New Items` requested (`ask elements → fix`), AI mapping confidence $< 0.92$, or non-FSSAI custom test request. | Technical Coordinator / Lab Manager | Uses WhatsApp/Email `ask elements` loop to clarify exact analytes/matrix, sets approved `Fee`, `Min Wt`, `Min Days`, confirms lab capability (ISO 17025 §7.1), and optionally promotes item to Master Catalog. | `2 hours` (escalates at `4 hours`). |
| **`H3`** | **Commercial Quote Approval Gate** | Any `Discount > 0%`, manual `Sampling and travelling expense` (`Sampling By = Lab`), `Other Charges`, high-value quote (e.g., `> ₹25,000`), or `H2`-created custom items. | Sales / Branch Coordinator | Pre-filled Quote Preview in Dashboard showing exact line items, GST breakdown, and PDF preview; requires 1-click **Approve & Send**. *(100% standard catalog quotes with 0% discount can be configured for Auto-Send or 1-click Human Review per branch policy.)* | `30 min`. |
| **`H4`** | **Unconverted Quote Escalation Gate** | Customer does not respond after automated **Day-3 Follow-Up** (reaches Day 6) OR replies requesting negotiation/custom terms. | Sales Executive | Surfaces warm lead card on Dashboard with full WhatsApp/Email transcript + quote PDF for personal human follow-up call. | `Day 6` (`4h` callback SLA). |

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
  - `quotation_items`: `product_id`, `parameter_id`, `tier_selected` (`STANDARD | SUGGESTION | BASIC | CUSTOM`), `regulatory_track`, `std_fee`, `applied_fee`, `min_days`, `min_wt`, `unit`.
- **`tax_rules` (Effective-Dated):** Stores `SGST @9%`, `CGST @9%`, `IGST @18%`, and `Round Off` with `valid_from / valid_to` dates — retiring abolished `KFC @1%` cleanly without deleting historical invoices.
- **`quotation_embeddings` (`pgvector` HNSW):** Indexes anonymized historical `(business_type, product_name, regulatory_track, reason, parameter_list)` vectors to power **"How Handled Previously"** recommendations.

### 3.2 Integration & Event-Driven Layer

| Layer | Technology & Protocol | Responsibility |
| :--- | :--- | :--- |
| **Omnichannel Ingress & Egress** | **WhatsApp Business Cloud API** (Webhooks + Meta-approved Templates) & **Email** (Brevo / SES inbound webhook + SMTP/API) | Receives customer messages, voice notes, and images; dispatches Quotation PDFs and 3-Day Follow-Ups with delivery/read receipts. |
| **External Verification** | **GSTN Verification API** | Validates Indian GSTIN during `H1`, auto-extracting Legal Name, Address, and State Code (`32` = Kerala → `SGST 9% + CGST 9%`; other states → `IGST 18%`). |
| **Event Bus & Outbox** | **Transactional Outbox → Kafka / NATS JetStream** | Guarantees zero lost messages or dropped quotations across `inquiry.received`, `hitl.task.created`, `quotation.approved`, `quotation.sent`, `quotation.accepted`. |
| **Durable Timers & Loops** | **Temporal.io** | Runs the **3-Day Follow-Up** (`sleep(72h)` auto-cancelled if customer replies/accepts), **HITL SLA Escalations** (`15m` for `H1`, `2h` for `H2`, `30m` for `H3`), and Quote Validity Expiry (`30d`). |
| **Legacy Coexistence Bridge** | **Lakshya QLIMS 5.0 Sync Worker** (Optional Phase 1) | Pushes `ACCEPTED` quotations and verified `New Customers` into Lakshya QLIMS 5.0 via its database/staging adapter so bench teams keep working uninterrupted while quotation turnaround drops from hours to minutes. |
| **Outbound Webhooks** | **HMAC-SHA256 Signed Webhooks + DLQ** | Emits `quotation.accepted` so any downstream LIMS, CRM, or ERP can automatically spin up a Sample Receiving Work Order. |

### 3.3 Multi-Branch Scalability, Compliance & Security
- **Multi-Tenant / Multi-Branch Isolation:** PostgreSQL **Row-Level Security (RLS)** on `lab_id`, plus branch-scoped sequence counters (`FQLAB/{seq}/{fy}`), branch-specific GSTIN state codes, and branch letterhead templates.
- **ISO/IEC 17025 §7.1 Contract Review Auditability:** Every AI suggestion, customer clarification (`ask elements`), human `(H1/H2/H3)` sign-off, and quotation revision (`v1 → v2`) is logged in an append-only, SHA-256 hash-chained `audit_log`.
- **Privacy & Consent (India DPDP Act 2023):** Per-channel opt-in consent tracked on every `Contact` (required before automated 3-day WhatsApp follow-ups); PII encrypted at rest (AES-256) and in transit (TLS 1.3); zero customer data used for external LLM training.
