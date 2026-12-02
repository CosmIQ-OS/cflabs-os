# CFLabs OS (FQLABS) — Raw UI Wireframe Prototype Guide

- **Live Interactive Prototype (Vercel):** https://fqlabs-raw-ui.vercel.app
- **Source HTML (Single-File, Offline-Ready):** [fqlabs-raw-ui-prototype.html](./fqlabs-raw-ui-prototype.html)
- **Aligned Workflow Architecture:** Updated **Enquiry → Quotation → `H5` Negotiation → Sample Requirement & Razorpay Order Closure** *(incorporating `feat/enquiry-workflow-custom-tier-negotiation-samples`)*

---

## 1. Purpose of This Raw UI Prototype

This is a **clean, functional light-mode wireframe showcase** built to validate layout, information architecture, role boundaries, and Human-in-the-Loop (HITL) handoffs before wiring up production Next.js UI screens and backend routes.

- **Zero branding distractions:** crisp neutral slate/white surfaces so the team can critique workflows, fields, and approvals directly.
- **Realistic FQLABS domain data:** uses real product codes (`BAKERY AND CONFECTIONARY [013]`, `CONSTRUCTION WATER [CNW]`, `AYURVEDIC PRODUCTS [021]`), parameters (`ACID INSOLUBLE ASH`, `2-CHLORO-ETHANOL-1`, `ACIDITY OF EXTRACTED FAT`), GST routing (`SGST 9% + CGST 9%` vs `IGST 18%`, abolished `KFC @1%` retired), and Razorpay order closure.
- **Live cross-role state:** every action performed by **Admin** (approving `H1`–`H5`, taking over a chat, sending a quote, or simulating Razorpay payment capture) mutates shared state and immediately writes a timestamped entry into the **Director's Admin Activity Feed** and **Immutable Audit Log**.

---

## 2. Two-User Role Architecture

Switch roles anytime from the top bar (**Admin (Operations)** vs. **Director (Oversight & Audit)**):

| Role | Responsibility | Access Scope |
| :--- | :--- | :--- |
| **Admin (Operations)** | Runs **100% of daily enquiry-to-order operations** | Unified Inbox & Chat Takeover, `H1`–`H5` HITL Approvals, Quotation Builder, 3-Day Follow-Up Tracker, Sample & Razorpay Orders, Customer Onboarding CRM, Catalog & Tax MDM. |
| **Director (Oversight & Audit)** | Executive visibility, governance & compliance review | Executive KPIs, Live Admin Activity Feed (every action taken by Admin), Immutable SHA-256 Audit Logs, plus read-only drill-downs into Quotations, `H5` Negotiation rounds, and Live Razorpay Orders. |

---

## 3. Screen-by-Screen Breakdown (10 Screens + Customer Modal)

### Admin Workspace (7 Operational Screens)

| # | Screen | Workflow Stage Covered | Interactive Capabilities in Prototype |
| :--- | :--- | :--- | :--- |
| **1** | **Unified Inbox (Chat + DB)** | Stage 1–4: Omnichannel WhatsApp/Email Intake & Pricing Firewall | Switch between 3 live threads (`Malabar Bakes`, `GreenLeaf Ayurveda (NEW)`, `Kochi Infra Builders`), inspect AI confidence + extracted context, click **Take Over Thread**, or send a manual `ask elements` reply (logged to Director feed). |
| **2** | **HITL Approvals (`H1`–`H5`)** | Gates `H1`, `H2`, `H3`, `H5`, `H4` | Filter by gate (`All`, `H1` New Customer, `H2` Custom/Unmapped Analyte, `H3` Commercial Discount/Travel Sign-Off, `H5` Negotiation Counter-Offer Round 1/3, `H4` Day-6 Escalation). Click **Approve** or **Ask Customer (WA)** to see live SLA badge updates and audit logging. |
| **3** | **Quotation Builder & Live PDF Preview** | Stage 5: Deterministic Pricing, GST & Quote Assembly | Modernized 3-tab Lakshya QLIMS flow (`1. Quotation Details`, `2. Products & Parameters`, `3. Bill Sundries & GST`). Edit Discount %, Sampling & Travelling Expense, or Intra/Inter-State GST routing and watch the deterministic PDF preview recalculate live. |
| **4** | **Quotations & 3-Day Follow-Up Tracker** | Stage 6–7: Immutable Versions (`v1 → v2`) & Temporal 72h Timer | View all quotes with version numbers (`FQLAB/5291/26-v1`), selected tier (`Standard / Custom / Basic`), `Min Wt` / `Min Days`, status (`PENDING_H3`, `NEGOTIATING_H5`, `ACCEPTED`, `SENT`), and follow-up state. |
| **5** | **Samples & Razorpay Orders** | Stage 8–11: Sample Package, Razorpay Capture & QLIMS Sync | Track sample requirements, Razorpay payment IDs/statuses (`AWAITING_PAYMENT → PAID → CONFIRMED → ACCESSED`), click **Simulate Paid** on pending orders to trigger webhook reconciliation + QLIMS 5.0 sync. |
| **6** | **Customers & Onboarding CRM** | Stage 2: Existing vs. New Customer Master | Inspect verified customers, GSTINs, auto-assigned GST tax modes, historical quote counts, and `NEW_H1` prospects. |
| **7** | **Catalog & Tax Rules (MDM)** | Master Data Hygiene | Inspect canonical products & parameters (`Min Days`, `Min Wt`, `Std Fee`), deduplicated legacy QLIMS aliases (`ACID INSOLUBLE ASH (ON DRY BASIS)`), and effective-dated tax rules (`KFC @1%` disabled). |

### Director Workspace (3 Dedicated Oversight Views + 2 Read-Only Drill-Downs)

| # | Screen | Purpose |
| :--- | :--- | :--- |
| **8** | **Executive Overview & KPIs** | Live Razorpay revenue, Quote→Order conversion lift, open Admin HITL queue count, average discount vs. policy cap, and Pricing Firewall / Payment Integrity compliance health. |
| **9** | **Admin Activity Feed** | Real-time chronological stream of every action performed by Admin (with actor, gate badge, reference ID, and exact action). |
| **10** | **Immutable Audit & Compliance Logs** | ALCOA+ / ISO 17025 §7.1 append-only audit table displaying `Timestamp`, `Actor (AI / Admin / Webhook)`, `Gate`, `Entity`, `Before → After Diff`, `Reason`, and `SHA-256 Chain Hash`. |

### Interactive Customer Preview Modal (`📱 Customer View`)

Accessible from the top bar in either role, demonstrating the client's 3-step journey:
1. **Tier Pick (WhatsApp):** Client picks `[Standard]`, `[Custom]`, or `[Basic]` without raw pricing exposed by the AI (Pricing Firewall).
2. **Quotation PDF & Decision:** Client reviews `FQLAB/5291/26-v1`, then clicks **Accept Quote** or **Reject / Negotiate (`Pricing • Services • Other → H5`)**.
3. **Sample Confirmation & Razorpay Checkout:** Confirms sample pickup details and pays the exact locked quote total (`₹3,832.00 INR`) via Razorpay.

---

## 4. How to Test the End-to-End Demo in 60 Seconds

1. Open https://fqlabs-raw-ui.vercel.app (works on both desktop and mobile).
2. As **Admin**, go to **HITL Approvals (H1–H5)** and click **Approve Counter-Quote (₹5,841)** on `GATE H5` (`Kochi Infra Builders`).
3. Go to **Quotation Builder**, adjust `Discount (%)` or `Sampling & Travelling Expense` in Tab 3, and click **Save Immutable v1 & Send (WA/Email)**.
4. Click **Director (Oversight & Audit)** in the top bar → open **Admin Activity Feed** and **Immutable Audit Logs** to verify every Admin action is captured live with a SHA-256 chain hash.
5. Click **📱 Customer View** in the top-right to step through the client's WhatsApp tier picker, quote decision, and Razorpay checkout.
