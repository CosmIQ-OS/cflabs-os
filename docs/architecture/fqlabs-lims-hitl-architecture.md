# Enterprise LIMS & Human-in-the-Loop (HITL) AI Architecture Blueprint

> **Source Discovery Synthesis:** This architecture is grounded directly in all **13 source artifacts** extracted from the two WhatsApp archives — 10 production screenshots of **Lakshya QLIMS 5.0 - SYN** (v5.0.5.419, Ref series `FQLAB/5268–5291/26`, Indian NABL/FSSAI/KSPCB analytical testing context) and 3 handwritten workflow & HITL decision-tree diagrams covering omnichannel intake, regulatory category mapping, tiered quotation recommendations, and human approval checkpoints.

---

## 0. Forensic Audit of Raw Lab Artifacts & Direct Answers to Team Questions

### 0.1 What the 13 Source Artifacts Reveal

| Source Group | Key Evidence Extracted | Architectural Implications |
| :--- | :--- | :--- |
| **Legacy Desktop UI (`Lakshya QLIMS 5.0 - SYN`)** | Thick-client Windows WinForms app (`Sample → Quotation → New Quotation`). 3 tabs: `Quotation Details` (`Ref No`, `Customer`, `New Customer`, `Delivery Mode`, `Sampling By`, `Location`, `Report Format`, `Branch`), `Products` (hierarchical Product → Parameter grids with `Lab Unit`, `Parameter Group`, `Package`, `Fee`, `Min Days`, `Min Wt`, `Std Fee`, `Discount`), and `Bill Sundries` (`Discount`, `Other Charges`, `Sampling and travelling expense`, `SGST @9%`, `CGST @9%`, `IGST @18%`, `KFC @1%`, `Round Off`). | Single-workstation bottleneck, manual re-keying from WhatsApp/Email inquiries, rigid desktop UX, no conversational intake or automated follow-up. |
| **Domain & Catalog Scope** | Multi-matrix analytical testing lab (`FQLAB` Research Centre): `ALCOHOLIC BEVERAGES`, `AYURVEDIC PRODUCTS`, `BAKERY AND CONFECTIONARY` (`013`, `GM`), `CANNED & PROCESSED FOODS`, `CATTLE FEED`, `CHEMICAL PRODUCTS`, `COFFEE AND COCOA PRODUCTS`, `CONSTRUCTION WATER` (`CNW`, `LTR`). Parameters include `2-CHLORO-ETHANOL-1` (Rs. 1000), `ACEULFAME K-1` (Rs. 100), `ACID INSOLUBLE ASH` (Rs. 440, `%`, `Min Days: 3`, `Min Wt: 100 GM`), `ACIDITY (AS CACO3)` (Rs. 385), `ACIDITY OF EXTRACTED FAT` (Rs. 750). Desk sticky note references **KSPCB** (Kerala State Pollution Control Board). | Primary compliance footprint is **ISO/IEC 17025:2017 (NABL)**, **FSSAI**, **BIS**, and **KSPCB/EPA**, while handwritten Note 1 explicitly lists `Business Type → Medical / Bakery / ...` — requiring an **expandable dual-vertical architecture** supporting both Analytical/Food/Environmental Testing and Clinical/Diagnostic (**ISO 15189 / HL7 / FHIR / HIPAA**) branches. |
| **Legacy Master Data Hygiene Flaws** | 1. Duplicate parameter entry visible in live dropdown: **`ACID INSOLUBLE ASH (ON DRY BASIS)` appears twice identically at Rs. 440**.<br>2. Typo in active analyte master: **`ACEULFAME K-1`** instead of `Acesulfame K`.<br>3. Deprecated regional cess **`KFC @1%` (Kerala Flood Cess, abolished Aug 2021)** remains enabled in the tax sundry master.<br>4. Free-text `Product Detail` and unvalidated manual customer onboarding. | Requires canonical Master Data Management (MDM) with semantic deduplication, effective-dated tax rules engine (GSTIN state-code auto-routing for CGST+SGST vs IGST), and immutable versioned catalogs. |
| **Handwritten Note 1: Category Map** | `Business Type (Medical / Bakery / ...)` → `Product` → `FSSAI (Standard)?` vs `Non-FSSAI` → `Previously Defined Service` vs `No Defined Service`. | Drives a deterministic-first, AI-assisted **Regulatory Taxonomy & Test-Matrix Decision Engine**. |
| **Handwritten Note 2: HITL Quotation & Dashboard Flow** | `Chat + Database (Dashboard)` → `Customer Verification (Existing vs New → add manually + (H) Guidance)` → `Product → Category → Service → Quotation` with `(H)` gate + `ask` loop over **WhatsApp & Email** → `Defined` vs `New Items → ask elements → fix → (H)` → `[Quotation Template]` + `[Product/Service/Items details — How handled previously]` + **`3-day follow-up`**. | Explicitly mandates **Human-in-the-Loop `(H)` checkpoints** on new customer onboarding, ambiguous product/service mapping, and uncatalogued ("new item") parameter pricing, plus RAG retrieval over historical quotations ("how handled previously") and durable 3-day follow-up automation. |
| **Handwritten Note 3: Intake State Machine** | `Start (Name, Phone, Email)` → `Existing? (Yes/No)` → `Product (FSSAI / BIS)` → `Service Known? (Yes → Quote → WhatsApp/Email)` vs `Ask/Suggestion [Custom] ("what is reason?")` → Tiered options: **`[Standard]`**, **`[Suggestion]`**, **`[Basic]`** → Dispatch via **WhatsApp / Email**. | Models an interactive multi-turn conversational intake state machine with a **Pricing Firewall** (AI recommends test tiers and scopes; pricing calculation and final quote dispatch are governed by deterministic rules + HITL approval). |

### 0.2 Direct Answers to the Open Questions in Handwritten Note 2

1. **`Q - Is Quotation stored? ✓`**
   - **Yes — as an immutable, version-controlled contract artifact.** Under **ISO/IEC 17025:2017 Clause 7.1** (*Review of requests, tenders and contracts*), every quotation, revision (`v1`, `v2`), customer clarification, parameter list, `Min Wt` / `Min Days` commitment, and tax breakdown must be stored immutably with full audit lineage. If a customer modifies parameters 2 days later, the system generates `FQLAB/5291/26-R1` rather than mutating the original record.
2. **`Q - Want we create new database?`**
   - **Yes — build a new cloud-native PostgreSQL 16 (+ `pgvector` + TimescaleDB) database using the Strangler-Fig Migration Pattern.** Do **not** write AI agents, WhatsApp chat state, vector embeddings, or multi-branch workflows directly into Lakshya QLIMS 5.0's legacy SQL schema (which already exhibits duplicate master records and desktop locking). Instead:
     - **Phase 1 (Coexistence):** New LIMS + AI Platform owns omnichannel intake, CRM, clean MDM, versioned quotations, HITL queues, and analytics, while an asynchronous **QLIMS Bridge Worker** syncs approved quotations/customers to legacy QLIMS 5.0 if the lab continues bench operations there during transition.
     - **Phase 2 (Full Cutover):** Analytical execution, instrument ingestion, NABL CoA reporting, and GST e-invoicing migrate natively onto the new database, retiring QLIMS 5.0 cleanly with zero data loss.

---

## 1. Deliverable 1: End-to-End Workflow Breakdown (What, Where, When)

The enterprise lifecycle spans **9 sequential & event-driven stages** (Stages 0–8), uniting the lab's exact pre-analytical quotation/WhatsApp intake reality with full enterprise LIMS execution, compliance validation, reporting, billing, and disposal.

```mermaid
flowchart LR
    S0["S0: Omnichannel Intake<br/>& Customer Verification"] --> S1["S1: Regulatory Map,<br/>Scoping & Quotation"]
    S1 -->|"3-Day Timer"| FUP["Automated Follow-Up<br/>WhatsApp / Email"]
    FUP -.-> S1
    S1 -->|"PO / Approval"| S2["S2: Field Sampling,<br/>Receiving & Accessioning"]
    S2 --> S3["S3: Prep, Aliquoting<br/>& Worklist Routing"]
    S3 --> S4["S4: Instrument Testing<br/>& Raw Data Capture"]
    S4 --> S5["S5: QC, Delta-Check<br/>& OOS Validation"]
    S5 --> S6["S6: Technical Review<br/>& Signatory Release"]
    S6 --> S7["S7: CoA / Report<br/>Generation & Delivery"]
    S7 --> S8["S8: GST Billing,<br/>Archiving & Disposal"]
```

### 1.1 Master Lifecycle Matrix (What, Where, When)

| Stage | **What** (Core Activity) | **Where** (System / Physical Station) | **When** (Trigger & Timing SLA) | **Inputs** | **Outputs** | **Primary Actors** |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Stage 0: Omnichannel Inquiry & Customer Verification** | Capture client inquiry via WhatsApp, Email, Web Portal, or Walk-in; extract contact (`Name`, `Phone`, `Email`, `GSTIN`); match against Customer Master (`Existing` vs `New`). | Omnichannel Gateway + Unified `Chat + Database` Operator Dashboard | Inbound message/call/walk-in (`T+0s`); verification SLA `< 30s` (Existing) or `< 15m` (New HITL). | WhatsApp/Email thread, TRF photo/PDF, phone/email, GSTIN/company name. | Verified `customer_id`, `contact_id`, `conversation_id`, or `HITL-H1` onboarding task. | Customer, Intake AI Agent, Front-Desk Coordinator (`H1`). |
| **Stage 1: Regulatory Mapping, Package Scoping & Quotation** | Classify `Business Type → Product → FSSAI (Standard) vs Non-FSSAI/BIS/KSPCB`; match `Previously Defined Service` or trigger `New Items → ask elements`; propose `[Standard] / [Suggestion] / [Basic]` tiers; compute Fees, `Min Wt`, `Min Days`, GST (`SGST 9%+CGST 9%` or `IGST 18%`), `Sampling & Travelling Expense`; dispatch PDF & start `3-day follow-up`. | AI Scoping Engine + Deterministic Pricing/Tax Service + Quotation Dashboard | Immediately after Customer Verification (`T+1m`); standard quote SLA `< 10m`; new-item HITL SLA `< 2h`; follow-up at `T+72h`. | Product description, business type, test reason (licensing, export, QC), historical quotes (RAG), price master, state GST code. | Versioned Quotation (`FQLAB/xxxx/26-v1`), PDF (`Quotation Report Format`), WhatsApp/Email dispatch log, Temporal 3-day timer, or `HITL-H2` scoping task. | Intake AI, Historical RAG Engine, Technical Sales / Lab Coordinator (`H2`), Customer. |
| **Stage 2: Order Confirmation, Field Sampling & Accessioning** | Convert accepted quote/PO to Work Order; optionally dispatch Field Sampler (water/KSPCB/effluent) with GPS/photo chain-of-custody; physically receive sample; validate `Product Weight ≥ Σ(Min Wt)` (e.g., `100 GM`), container integrity, seal, cold-chain temp; mint barcode/QR Accession ID. | Field Mobile App (offline-first) + Sample Receiving Bay + Barcode Printer | On Quote acceptance / sample drop-off / field collection; receiving SLA `< 30m` from arrival. | Signed Quote/PO, physical sample(s), TRF/form (OCR-scanned), field sampling GPS/temp logs, courier manifest. | `sample_id` (`ACC-2026-xxxxx`), ZPL QR/Barcode labels, Chain-of-Custody (CoC) record, or `HITL-H3` Sample Deviation/Rejection Notice. | Client, Field Sampler, Sample Custodian / Accessioning Officer (`H3`), OCR AI. |
| **Stage 3: Sample Prep, Aliquoting & Intelligent Worklist Routing** | Split composite sample into discipline-specific aliquots (Wet Chemistry, Chromatography GC/LC-MS, ICP-OES/Metals, Microbiology, Ayurvedic); auto-assign to qualified analysts & calibrated instruments based on `Min Days` TAT, queue load, and NABL competency matrix. | Sample Prep Room + LIMS Worklist Scheduler + AI Routing Service | Immediately on `Sample.Accepted` event; routing `< 5s`; prep within `2–4h` (urgent/micro `< 1h`). | Accepted `sample_id`, parameter list, `Min Days` SLA, analyst competency matrix, instrument calibration/status telemetry. | Child aliquot barcodes, prioritized bench worklists, reagent reservation events, prep ELN entries. | Sample Prep Technician, AI Worklist Optimizer, Section Supervisor. |
| **Stage 4: Analytical Testing & Instrument Data Acquisition** | Execute SOP test methods (IS/AOAC/FSSAI/APHA/ASTM); push worklists to instruments; capture raw chromatograms, spectra, weights, and titrations via Edge Gateway (ASTM/HL7/OPC-UA/CSV/AnIML); compute derived values (e.g., Acid Insoluble Ash on Dry/Moisture-Free Basis). | Analytical Benches (GC-MS/MS, LC-MS/MS, ICP-OES, HPLC, Balances, Micro Incubators) + Lab Edge Gateway | Per scheduled worklist slot within `Min Days` window (e.g., 3 days for Acid Insoluble Ash). | Aliquot barcode scan, SOP method version, CRM/reagent lot IDs, raw instrument output files/streams. | Raw immutable readings (`raw_observations`), calculated parameter results, attached chromatograms/raw spectra, QC blank/spike/control charts. | Lab Analyst, Instrument Edge Gateway, Automated Calc Engine. |
| **Stage 5: Automated QC, Delta-Check & Anomaly Validation** | Evaluate Internal Quality Control (Westgard/Shewhart rules, % recovery, RPD duplicates), compare against statutory limits (FSSAI/BIS/KSPCB) with Measurement Uncertainty (ILAC-G8 guard-banding), run AI cross-parameter consistency & historical client-product delta checks. | Validation Engine + AI Anomaly/Delta-Check Service | Immediately upon `Result.Captured` event (`< 2s` latency per batch). | Calculated results, batch QC controls, statutory specification tables, client historical baseline, MU budgets. | Pass/Flagged status (`AUTO_VALIDATED`, `DELTA_WARNING`, `OOS_CRITICAL`), retest/dilution orders, or `HITL-H4` Critical/OOS Alert. | Deterministic Rules Engine, AI Anomaly Engine, QA/QC Officer (`H4`). |
| **Stage 6: Multi-Tier Technical Review & Authorized Signatory Release** | Resolve low-confidence OCR/AI extractions (`H5`), review anomalous/OOS/retest records (`H6`), perform final technical verification and PKI/DSC electronic sign-off by NABL Authorized Signatory (or Pathologist for Medical branch) (`H7`); mint official NABL ULR (`TC-XXXX260000xxxxxF`). | LIMS Review Workbench (Exception-First UI) + PKI / eSign HSM | Triggered on `Batch.Validated` or `HITL` escalation; routine SLA `< 4h`, Critical/Panic `< 30m`. | Validated result set, raw instrument chromatograms, QC pass status, AI draft interpretive summary, signatory scope matrix. | Cryptographically signed `TestReport` record, NABL ULR number, locked immutable snapshot, ALCOA+ signature audit entry. | Section Head (`H5`/`H6`), Quality Manager, NABL Authorized Signatory / Pathologist (`H7`). |
| **Stage 7: Report Generation, Multi-Channel Delivery & Regulatory Sync** | Render branded NABL/ISO 17025 Certificate of Analysis (CoA) PDF with tamper-evident verification QR code; dispatch via Client Portal, Email, and WhatsApp (with payment/credit-hold gate); optionally push structured XML/FHIR/JSON to FSSAI INFoLNET, KSPCB, or Hospital EHR. | Document Rendering Service + Notification Hub + Regulatory API Adapters | Immediately on `Report.Signed` event (`< 15s` rendering & dispatch). | Signed report payload, tenant letterhead/NABL accreditation logo rules (accredited vs non-accredited scope split), client delivery prefs. | Tamper-evident PDF CoA, QR verification endpoint, delivery receipts (WhatsApp/Email read status), HL7 ORU / FHIR `DiagnosticReport` (clinical). | Document Engine, Notification Service, Client / Ordering Physician / Regulator. |
| **Stage 8: Billing, GST e-Invoicing, Archiving & Sample Disposal** | Reconcile quoted vs actual tests + field `Sampling & Travelling Expense`; apply validated GST (`CGST 9% + SGST 9%` intra-state or `IGST 18%` inter-state, `Round Off`); generate GSTN IRN e-Invoice & sync to Tally/ERP; schedule sample retention countdown (30–90 days) & WORM 5–10 year record archival. | Billing & GST Engine + ERP Sync + Sample Archive Vault | Upon Report Release (or pre-release for cash-on-delivery clients); retention disposal at `T+30/60/90d`. | Finalized work order, actual bill sundries, customer credit limit & GSTIN, retention policy per matrix (perishable food vs dry spice vs water). | Tax Invoice + IRN QR, ERP ledger voucher, payment reconciliation, `HITL-H8` credit override log, disposal certificate, WORM archive hash. | Accounts/Billing Officer (`H8`), ERP Sync Worker, Sample Custodian. |

---

## 2. Deliverable 2: AI vs. Human-in-the-Loop (HITL) Architecture

### 2.1 Core Architectural Principle: The Deterministic + AI + HITL Triad

In an accredited laboratory (ISO/IEC 17025, ISO 15189, GLP), **probabilistic AI must never directly mutate regulatory decisions, pricing math, analytical calculations, or final clinical/safety releases.** We enforce three strict architectural boundaries:

1. **Pricing & Commercial Firewall:** Customer-facing Conversational AI (WhatsApp/Email) operates in a zero-trust sandbox with read-only access to the *Service & Regulatory Catalog* — it can recommend `[Standard]`, `[Suggestion]`, and `[Basic]` parameter bundles, but **cannot invent prices, apply ad-hoc discounts, or bypass the deterministic Tax/Pricing Engine**.
2. **Calculation & Compliance Determinism:** Unit conversions, dry-basis/moisture-free ash formulas, GST tax logic, `Min Wt` summation, Westgard QC rules, and FSSAI/BIS MRL pass/fail checks run exclusively in **deterministic, versioned rule engines** — never inside an LLM prompt.
3. **Calibrated Confidence Routing (Three-Band Gate):** Every AI inference emits a calibrated confidence score $c \in [0, 1]$ alongside cited provenance:
   - **Band A — Auto-Proceed ($c \ge \tau_{\text{auto}}$):** System proceeds automatically with an immutable audit entry and asynchronous QA sampling.
   - **Band B — HITL Pre-Filled Review ($\tau_{\text{review}} \le c < \tau_{\text{auto}}$):** AI populates the operator dashboard with highlighted fields, citations ("matched historical quote `FQLAB/5284/26`"), and one-click Approve/Edit.
   - **Band C — Mandatory Human Fallback ($c < \tau_{\text{review}}$ or Novel/High-Risk Flag):** AI halts automation, blocks progression, and routes to a named specialist role with structured context.

### 2.2 AI Capability Blueprint (Under the Hood)

| # | AI Module | Lifecycle Stage | Under-the-Hood Model & Pipeline | Confidence Thresholds | Deterministic Guardrail & Fallback Logic |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **AI-1** | **Omnichannel Conversational Intake & Entity Extractor** | S0, S1 | Tool-calling LLM (e.g., Gemini 2.5 Flash / Pro) wrapped in a finite-state orchestrator (LangGraph / Temporal) parsing WhatsApp text, voice notes (ASR via Whisper/Chirp), and emails in English + regional languages (Malayalam/Hindi/Tamil). Extracts `Name`, `Phone`, `Email`, `Business Type`, `Product`, `Reason`. | $\tau_{\text{auto}} = 0.90$<br>$\tau_{\text{review}} = 0.70$ | Phone/Email/GSTIN validated via regex + GSTN API lookup. If customer is **New** or intent confidence $< 0.70$, immediately hands off to `HITL-H1` (Dashboard Human Takeover) with full conversation summary. |
| **AI-2** | **Regulatory Taxonomy & Historical Quotation RAG ("How Handled Previously")** | S1 | Hybrid retrieval (**PostgreSQL `pgvector` dense embeddings + BM25 lexical search**) across: (a) FSSAI/BIS/KSPCB statutory standards, (b) canonical Product–Parameter catalog, and (c) past approved quotations. Reranked via Cross-Encoder to generate **`[Standard]`**, **`[Suggestion]`**, and **`[Basic]`** packages. | $\tau_{\text{auto}} = 0.92$<br>$\tau_{\text{review}} = 0.75$ | Grounded strictly to active `parameter_id`s in the DB (hallucinated parameter IDs fail schema validation). If product/matrix has **No Defined Service** or requires **New Items**, triggers `ask elements` prompt and locks at `HITL-H2` for Technical Coordinator pricing & method approval. |
| **AI-3** | **TRF, Sample Label & Certificate OCR / VLM Extraction** | S0, S2 | Vision-Language Model + Document Layout Parser (e.g., Gemini Multimodal / PaddleOCR-VL) extracting handwritten Test Request Forms (TRFs), courier labels, batch numbers, manufacturing/expiry dates, and COA attachments into JSON schema with field-level bounding boxes. | $\tau_{\text{auto}} = 0.95$ (typed)<br>$\tau_{\text{review}} = 0.80$ | Mandatory cross-check against linked Quotation (`Product`, `Customer`, `Parameter count`). Any handwritten field $< 0.95$ or mismatch against Quote highlights the bounding box on the Accessioning screen (`HITL-H3` / `HITL-H5`). |
| **AI-4** | **Master Data Hygiene & Semantic Deduplicator** | MDM / S1 | Embedding cosine similarity (`pgvector`, threshold $> 0.93$) + chemical/analytical synonym normalizer catching duplicate catalog entries (e.g., the real QLIMS duplicate `ACID INSOLUBLE ASH (ON DRY BASIS)` or `ACEULFAME K-1` typo for `Acesulfame K`). | Advisory only ($\tau_{\text{flag}} = 0.88$) | Never auto-merges or deletes master records; generates a Quality Manager merge-review queue preserving legacy aliases for backward compatibility with old QLIMS codes. |
| **AI-5** | **Intelligent Worklist, Sample-Weight & TAT Optimizer** | S2, S3 | Constraint-programming solver (OR-Tools) + Gradient-Boosted Trees (LightGBM) predicting true bench cycle time from historical turnaround logs, instrument batching efficiency (e.g., grouping ICP-OES/GC-MS runs), and analyst load. | Deterministic hard constraints; ML soft-ranking | **Hard constraints never violated:** `Sample Weight ≥ Σ(Min Wt)` (e.g., 100 GM for Acid Insoluble Ash), analyst holds active NABL competency for that method, instrument calibration date $> \text{today}$. Fallback: FIFO by earliest `Min Days` SLA deadline. |
| **AI-6** | **Analytical QC, Delta-Check & OOS Anomaly Engine** | S5 | Ensemble of deterministic **Westgard/Shewhart rules** + **Isolation Forest / Robust Z-Score** for cross-parameter biological/chemical plausibility (e.g., Acid Insoluble Ash > Total Ash, moisture + fat + protein + ash > 102%, sudden 5$\sigma$ shift vs same client's prior bakery batches). | Critical OOS = deterministic rule; AI anomaly score $> 0.80$ flags review | **Zero false-negative policy:** Any statutory limit exceedance (FSSAI/BIS/KSPCB) or clinical panic value ALWAYS routes to `HITL-H4` regardless of AI score. AI never suppresses a deterministic QC failure; it only adds supplementary anomaly flags with feature attribution. |
| **AI-7** | **Predictive Reagent Inventory & Draft Report Synthesizer** | S3, S6, S7 | Time-series demand forecaster (Prophet / LightGBM) mapping confirmed Quotation/Worklist volume to reagent & reference standard consumption (CRM expiry alerts) + constrained LLM drafting plain-language **Executive Compliance Summaries** & non-conformance explanations for CoAs. | Inventory alert at 14-day stockout risk; Report draft always requires `HITL-H7` | Draft CoA narrative strictly references verified numeric JSON fields (no free-form number generation) and carries a `DRAFT — UNVERIFIED` watermark until PKI sign-off by Authorized Signatory (`HITL-H7`). |

### 2.3 Mandatory Human Approval Gates (H1–H8)

Every `(H)` checkpoint from the handwritten workflow notes is preserved and expanded into an end-to-end compliance safety net:

| Gate ID | Gate Name | Trigger Condition | Required Human Role | Action & System Enforcement | SLA & Escalation | Compliance Basis |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`H1`** | **New Customer & Credit Onboarding Gate** *(Note 2 `(H)`)* | Unmatched customer (`New`), invalid/missing GSTIN, or high-value credit request. | Front-Desk / CRM Coordinator | Verifies business entity, GST state code (CGST+SGST vs IGST), billing address, credit terms, and triggers `Guidance` for onboarding. Blocks formal quote issuance until approved. | `15 min` (escalates to Branch Sales Lead at `30 min`). | Financial controls, GST Compliance, ISO 17025 §7.1. |
| **`H2`** | **Unmapped Service / New Item & Regulatory Scope Gate** *(Notes 1 & 2 `(H)`)* | Product has `No Defined Service`, `New Items` requested (`ask elements → fix`), AI regulatory confidence $< 0.92$, or non-standard discount/custom method. | Technical Coordinator / Lab Manager | Confirms FSSAI vs Non-FSSAI/BIS/KSPCB method applicability, verifies lab NABL scope & `Min Wt`/`Min Days`, sets fee, and optionally promotes new item into Master Catalog. | `2 hours` (escalates to Technical Manager at `4 hours`). | ISO/IEC 17025 §7.1.1 (capability & resource review before contract). |
| **`H3`** | **Sample Acceptance / Deviation / Rejection Gate** | Received weight $< \sum \text{Min Wt}$ (e.g., `< 100 GM`), broken tamper seal, cold-chain excursion, expired sample, or OCR TRF mismatch. | Sample Custodian + Client Consent (for conditional acceptance) | Inspects physical specimen, records photographic evidence, logs Deviation Disclaimer ("Tested as received — insufficient weight") or issues formal Sample Rejection Notice. | `30 min` (urgent/microbiology `15 min`). | ISO/IEC 17025 §7.4.3 (handling of test items & deviations). |
| **`H4`** | **Critical / Panic / OOS Value Escalation Gate** | Analytical value exceeds FSSAI/BIS/KSPCB statutory safety limit (e.g., high `2-Chloro-Ethanol`, heavy metals, pathogens), clinical panic value, or QC/delta-check anomaly $> 0.80$. | QA/QC Officer + Section Head | Mandates root-cause verification (re-check chromatogram/dilution, authorize duplicate retest on reserve aliquot, verify CRM/blank). Blocks report generation until dispositioned. | `30 min` (Clinical panic / food recall risk: `15 min` SMS/phone alert). | ISO/IEC 17025 §7.10 (Nonconforming work), ISO 15189 §7.3.7. |
| **`H5`** | **Low-Confidence AI Extraction / Manual Calc Verification Gate** | OCR field confidence $< 0.95$, legacy manual bench entry (non-interfaced instrument), or manual formula override. | Peer Analyst / Section Supervisor | Side-by-side verification of source image/bench sheet against extracted values with four-eyes sign-off (`entered_by ≠ verified_by`). | `2 hours`. | 21 CFR Part 11 / ALCOA+ (Data Integrity). |
| **`H6`** | **Technical & Quality Review Gate** | Batch contains any retest, dilution override, Measurement Uncertainty (MU) boundary result (close to statutory limit), or subcontracted parameter. | Quality Manager / Section Head | Audits raw instrument data trail, uncertainty guard-band statement, and calibration traceability before queuing for final signature. | `4 hours`. | ISO/IEC 17025 §7.7 & §7.8.6 (Decision rules & statement of conformity). |
| **`H7`** | **Authorized Signatory / Pathologist Final Release Gate** | **100% of official CoAs / Test Reports** (mandatory hard gate — AI can NEVER self-release an official report). | NABL Authorized Signatory (scoped by discipline) / MD Pathologist (Medical) | Reviews full report + AI draft summary; applies **PKI / Aadhaar eSign / USB DSC Digital Signature** with MFA re-authentication; triggers ULR generation & immutability lock. | `4 hours` (STAT/Express `1 hour`). | ISO/IEC 17025 §7.8.1.2, NABL 133, ISO 15189 §7.4.1. |
| **`H8`** | **Billing Exception, Credit Hold & Write-Off Gate** | Discount $> 10\%$, post-quote scope variance $> 15\%$, overdue client credit limit breach, or credit-note issuance. | Accounts Manager / Branch Head | Approves commercial exception or enforces `Payment-Before-Report-Download` hold (while never blocking critical health/safety verbal notification). | `2 hours`. | Commercial governance & GST e-Invoicing audit. |

---

## 3. Deliverable 3: Scalable Engineering Blueprint

### 3.1 Database Architecture & Schema Strategy

To directly answer Note 2's architecture question (**"Want we create new database?"**): we provision a **dedicated, cloud-native PostgreSQL 16 cluster** (with `pgvector` for RAG/semantic deduplication and **TimescaleDB** for instrument telemetry & QC control-chart time series), backed by **S3-compatible Object Storage with Object Lock (WORM)** for raw chromatograms, TRF scans, and signed PDFs, and **Redis** for low-latency conversation state & rate limiting.

#### Core Multi-Tenant Entity-Relationship Model

```mermaid
erDiagram
    LABS ||--o{ BRANCHES : operates
    LABS ||--o{ CUSTOMERS : serves
    CUSTOMERS ||--o{ CONTACTS : has
    LABS ||--o{ PRODUCT_CATEGORIES : defines
    PRODUCT_CATEGORIES ||--o{ PARAMETERS : maps_to
    LABS ||--o{ TEST_PACKAGES : bundles
    CUSTOMERS ||--o{ CONVERSATIONS : initiates
    CONVERSATIONS ||--o{ QUOTATIONS : produces
    QUOTATIONS ||--o{ QUOTATION_VERSIONS : versions
    QUOTATION_VERSIONS ||--o{ QUOTATION_ITEMS : contains
    QUOTATIONS ||--o| WORK_ORDERS : converts_to
    WORK_ORDERS ||--o{ SAMPLES : registers
    SAMPLES ||--o{ ALIQUOTS : splits_into
    ALIQUOTS ||--o{ TEST_RUNS : executes
    INSTRUMENTS ||--o{ TEST_RUNS : produces_raw_data
    TEST_RUNS ||--o{ RESULTS : records
    WORK_ORDERS ||--o{ TEST_REPORTS : releases
    WORK_ORDERS ||--o{ INVOICES : bills
    LABS ||--o{ HITL_TASKS : governs
    LABS ||--o{ AUDIT_LOG : immutably_tracks
```

#### Key Schema Engineering Patterns (PostgreSQL 16 DDL Highlights)

1. **Strict Multi-Tenant Isolation via Row-Level Security (RLS):**
   - Every operational table carries `lab_id UUID NOT NULL` and `branch_id UUID NOT NULL`.
   - PostgreSQL RLS policies enforce `USING (lab_id = current_setting('app.current_lab_id')::uuid)` at the database engine layer, making cross-tenant data leakage impossible even under application bugs.
2. **Immutable Versioned Quotations (Addressing `Q - Is Quotation stored? ✓`):**
   - `quotations` holds stable identity (`ref_no` e.g. `FQLAB/5291/26`, `status`, `followup_count`, `next_followup_at`).
   - `quotation_versions` is append-only (`version_no`, `tax_snapshot JSONB`, `sundries_snapshot JSONB`, `subtotal`, `grand_total`, `pdf_s3_uri`, `approved_by_hitl_id`).
   - `quotation_items` snapshots `product_code`, `parameter_id`, `std_fee`, `applied_fee`, `min_days`, `min_wt`, `wt_unit`, `regulatory_standard` (`FSSAI` / `BIS` / `KSPCB` / `CUSTOM`) so future price-list updates never alter historical quotes.
3. **Canonical MDM with Alias Table & Vector Index:**
   - `parameters` stores one canonical row per analyte + basis + test method (e.g., `ACID INSOLUBLE ASH (ON DRY BASIS)` — single canonical UUID) with an `embedding vector(1536)` HNSW index.
   - `parameter_legacy_aliases` maps legacy Lakshya QLIMS IDs (including duplicate rows!) cleanly to the single canonical `parameter_id`.
4. **Effective-Dated Tax & Bill Sundries Engine:**
   - Replaces hardcoded legacy checkboxes (`KFC @1%`!) with `tax_rules (jurisdiction, tax_code, rate_pct, valid_from, valid_to, is_mandatory)` so abolished levies automatically deactivate while historical invoices remain reproducible.
5. **Hash-Chained ALCOA+ Audit Trail:**
   - `audit_log` is an append-only partitioned table (UPDATE/DELETE revoked for all DB roles) storing `prev_hash` and `record_hash = SHA256(prev_hash || entity_id || actor_id || old_val || new_val || timestamp_utc)` for tamper-evident ISO 17025 / 21 CFR Part 11 audits.

---

### 3.2 API & Instrument Integration Layer (Dual-Track: Analytical + Clinical)

Because the lab operates analytical chemistry/microbiology instruments today (GC-MS/MS, LC-MS/MS, ICP-OES, HPLC, analytical balances) while expanding into multi-vertical/medical testing (`Note 1: Business Type → Medical / Bakery`), the integration layer uses a **Pluggable Protocol Adapter Architecture**:

```mermaid
flowchart TB
    subgraph Channels["External & Omnichannel APIs"]
        WA["WhatsApp Business Cloud API"]
        EM["Email / SMTP / Brevo"]
        PORTAL["Client & Physician Web Portal"]
        ERP["Tally / Zoho / GSTN IRP e-Invoice"]
        REG["FSSAI INFoLNET / KSPCB / Hospital EHR"]
    end

    subgraph CoreAPI["Cloud API Gateway (Kong / Envoy + OAuth2/mTLS)"]
        REST["Versioned REST / OpenAPI 3.1"]
        FHIR["HL7 FHIR R4 Server<br/>(ServiceRequest, Specimen,<br/>Observation, DiagnosticReport)"]
        WH["Outbound Webhook Dispatcher<br/>(HMAC-SHA256 Signed)"]
    end

    subgraph EdgeGW["On-Prem Lab Edge Gateway (Docker / Go / Rust on Lab LAN)"]
        ASTM["ASTM E1381 / E1394<br/>Serial & TCP Listener"]
        HL7["HL7 v2.5.1 MLLP Engine<br/>(ORM^O01 / ORU^R01)"]
        ANALYTICAL["Analytical CDS Adapters<br/>(Empower, Chromeleon, MassHunter,<br/>AnIML / Allotrope ASM / CSV Watcher)"]
        SERIAL["RS-232 / OPC-UA Bridge<br/>(Balances, pH Meters, Titrators)"]
        QLIMS["Lakshya QLIMS 5.0<br/>Strangler-Fig Sync Adapter"]
        SQLITE["Local SQLite Store-and-Forward Buffer"]
    end

    Channels <--> CoreAPI
    CoreAPI <-->|"mTLS + gRPC / WSS"| EdgeGW
    EdgeGW --> SQLITE
```

#### Protocol & Connector Specifications
- **Analytical Laboratory Instruments (Primary — Food/Water/Chemical/Ayurvedic):**
  - **Chromatography & Mass Spec (GC-MS/MS, LC-MS/MS, HPLC, ICP-OES):** File-watcher / API connectors parsing **Allotrope Simple Model (ASM)**, **AnIML XML**, and vendor exports (Waters Empower, Thermo Chromeleon, Agilent MassHunter, Shimadzu LabSolutions) directly into `raw_observations`, attaching source chromatogram PDFs to S3.
  - **Benchtop Instruments (Analytical Balances, Karl Fischer Titrators, pH/Conductivity Meters):** RS-232/USB-to-Ethernet serial bridges emitting structured JSON readings to the Edge Gateway — eliminating manual transcription errors for `Product Weight` and `Acid Insoluble Ash` crucible weighings.
- **Clinical & Healthcare Interoperability (Expandable Medical Vertical):**
  - **ASTM E1381 (low-level framing) / E1394 (record spec):** Bi-directional host-query mode for hematology, biochemistry, and immunoassay analyzers (`H|P|O|R|L` frames).
  - **HL7 v2.5.1 over MLLP:** Inbound `ORM^O01` lab orders from Hospital HIS/LIS; outbound `ORU^R01` verified results with abnormal flags (`L`, `H`, `LL`, `HH`).
  - **HL7 FHIR R4 API:** Native REST endpoints for `Patient`, `ServiceRequest`, `Specimen`, `Observation`, and `DiagnosticReport` for ABDM (Ayushman Bharat Digital Mission) & modern EHR integration.
- **Store-and-Forward Resilience:** Every branch runs a lightweight **Lab Edge Gateway** container with a local encrypted SQLite buffer. If branch internet drops, instruments keep streaming results and printing ZPL barcodes seamlessly, auto-reconciling via idempotency keys upon reconnection.
- **Legacy Lakshya QLIMS 5.0 Strangler-Fig Bridge:** Runs read-only polling/CDC on QLIMS 5.0 during migration to keep Customer/Product references synchronized without risking legacy database corruption.

---

### 3.3 Event-Driven Architecture (Queues, Durable Workflows & Webhooks)

All state transitions follow the **Transactional Outbox Pattern** (writing domain state + event row in a single PostgreSQL ACID transaction, relayed by Debezium/Outbox worker to **Apache Kafka / NATS JetStream**):

| Domain Event Topic | Producers | Downstream Consumers & Side Effects |
| :--- | :--- | :--- |
| `inquiry.message.received` | WhatsApp / Email Webhook Ingest | Intake AI Orchestrator → Customer Verification → Dashboard WebSocket push. |
| `quotation.sent` | Quotation Service | **Temporal Durable Workflow** starts `72-hour (3-day) Follow-Up Timer`; cancels automatically if `quotation.accepted` or `sample.received` arrives; otherwise triggers contextual WhatsApp/Email nudge + alerts Sales Coordinator on Day 6. |
| `hitl.task.created` | AI / Rules / Accessioning Services | Routes to RBAC role queue (`H1`–`H8`), pushes real-time SSE/WebSocket alert to Dashboard, starts SLA escalation timer in Temporal. |
| `sample.accessioned` | Receiving Service | Prints ZPL QR/Barcode labels via Edge Gateway; triggers AI Worklist Optimizer (`AI-5`); decrements forecasted reagent stock (`AI-7`). |
| `result.ingested` | Edge Gateway / Bench ELN | Triggers Deterministic QC & Statutory MRL Engine + AI Anomaly/Delta-Check (`AI-6`); if OOS/Panic → immediate `hitl.task.created` (`H4`) + SMS/Pager alert. |
| `report.signed` | Signatory Workbench (`H7`) | Mints NABL ULR, renders tamper-evident PDF CoA, dispatches via WhatsApp/Email/Portal, emits `invoice.finalize`, triggers client/EHR webhooks (HMAC-SHA256 signed, exponential backoff, Dead Letter Queue). |
| `sample.retention.expired` | Temporal Retention Scheduler | Generates Sample Disposal Worklist for Custodian; logs bio/chemical disposal manifest. |

---

### 3.4 Multi-Tenant & Multi-Branch Scalability

- **Hierarchical Isolation (`Organization / Lab` → `Branch` → `Discipline / Lab Unit`):**
  - Supports scaling from a single research center (e.g., Kerala HQ `FQLAB`) to a nationwide multi-branch NABL testing network or multi-tenant SaaS (e.g., CosmIQ / CFLabs OS).
  - Each branch maintains independent **NABL Certificate / ULR Counters**, **GSTIN state codes** (automatically determining CGST+SGST vs IGST per branch-to-client state pair), **Instrument Inventories**, **Local Edge Gateways**, and **Sample Transfer Chains** (inter-branch subcontracting when Branch A collects a water sample and transfers LC-MS pesticide aliquots to Branch B).
- **Compute & Data Scaling Strategy:**
  - **Stateless Horizontal Autoscaling:** API services, AI orchestrators, and PDF renderers run on containerized Kubernetes / ECS / Cloud Run with HPA scaling on queue depth & CPU.
  - **Read/Write Separation:** Transactional OLTP on PostgreSQL Primary; heavy dashboards, RAG vector queries, and regulatory trend analytics offloaded to Read Replicas.
  - **Disaster Recovery:** Continuous WAL archiving (Point-in-Time Recovery), cross-AZ synchronous replication, and daily encrypted cross-region backups (**RPO ≤ 5 min, RTO ≤ 30 min**).

---

### 3.5 Compliance, Security & Audit Control Matrix

| Standard / Regulation | Target Scope | Architectural Controls Implemented |
| :--- | :--- | :--- |
| **ISO/IEC 17025:2017 & NABL (133)** | Primary Analytical Testing Lab (Food, Water, Chemical, Ayurvedic, Env.) | Versioned quote/contract review (§7.1); Equipment calibration expiry locks (§6.4 — blocks worklist assignment if calibration expired); Analyst competency matrix enforcement (§6.2); Measurement Uncertainty (MU) guard-banding (§7.8.6); Automated NABL ULR generation & accredited/non-accredited parameter segregation on CoAs; 5-year WORM record retention. |
| **ISO 15189:2022** | Expandable Medical / Clinical Diagnostics Branch | Pre-examination specimen rejection audit, Westgard IQC + EQA/PT tracking, critical/panic value verbal-readback logging (`H4`), MD Pathologist final verification (`H7`), HL7/FHIR structured reporting. |
| **GLP & 21 CFR Part 11 (ALCOA+)** | Raw Data Integrity & Electronic Signatures | Attributable, Legible, Contemporaneous, Original, Accurate (**ALCOA+**): raw instrument files stored read-only in WORM S3; every edit demands a mandatory `reason_for_change`; SHA-256 hash-chained `audit_log`; two-factor PKI/DSC electronic signatures binding signer identity, timestamp, and meaning ("Reviewed" / "Approved"). |
| **HIPAA & India DPDP Act 2023** | PHI / PII Privacy & Consent | Field-level envelope encryption (AWS KMS / Cloud KMS AES-256-GCM) for PII/PHI; TLS 1.3 everywhere + mTLS for Edge Gateways; explicit per-channel WhatsApp/Email consent tracking; zero PII/PHI sent to external LLM training pipelines (enterprise zero-data-retention API agreements + PII tokenization before prompt assembly); Right-to-Erasure handling balanced against statutory lab retention mandates. |

---

## 4. Phased Implementation Roadmap (Strangler-Fig Rollout)

| Phase | Horizon | Scope & Deliverables | Risk Mitigation |
| :--- | :--- | :--- | :--- |
| **Phase 1: AI-Assisted Intake, Clean MDM & Quotation OS** | Weeks 1–6 | Deploy PostgreSQL + `pgvector` DB; deduplicate Lakshya QLIMS product/parameter masters & fix tax rules; launch WhatsApp/Email Intake AI + `Standard/Suggestion/Basic` RAG recommender + `H1`/`H2` Dashboard + PDF Quotation Generator + 3-Day Temporal Follow-Up + QLIMS 5.0 Bridge. | Zero disruption to active analytical benches; immediately eliminates manual quotation bottleneck & boosts conversion via 3-day follow-ups. |
| **Phase 2: Sample Accessioning, Prep & Edge Instrument Gateway** | Weeks 7–14 | Roll out Field Sampling Mobile App, Barcode/QR Accessioning (`H3`), TRF OCR (`AI-3`), Intelligent Worklist Routing (`AI-5`), and On-Prem Edge Gateway for Balances & GC/LC-MS/ICP-OES CSV/ASTM ingestion. | Parallel-run alongside legacy bench sheets for 2 weeks per discipline to validate ISO 17025 method software verification. |
| **Phase 3: QC/Anomaly AI, PKI CoA Release & GST e-Invoicing** | Weeks 15–22 | Activate Deterministic QC + AI Anomaly/Delta-Check (`AI-6`), `H4`–`H7` Exception-First Review Workbench, PKI/DSC NABL ULR CoA Renderer, GSTN e-Invoicing & Tally sync (`H8`), and retire legacy QLIMS 5.0. | Full NABL software validation package (IQ/OQ/PQ) executed before final legacy retirement. |
| **Phase 4: Multi-Branch Expansion & Clinical HL7/FHIR Module** | Weeks 23+ | Enable multi-branch inter-lab sample transfers, predictive reagent inventory (`AI-7`), and optional Clinical/Medical branch pack (HL7 v2 / FHIR R4 / ISO 15189 / HIPAA). | Feature-flagged per `lab_id` / `branch_id` without core schema refactoring. |
