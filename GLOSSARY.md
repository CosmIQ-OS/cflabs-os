# CFLabs OS

AI-driven customer enquiry, intake, and marketing platform for food testing laboratories (CosmIQ OS product family).

## Language

**Lab**:
A food testing laboratory organization onboarded onto CFLabs OS. Every user, customer, catalog item, conversation, and campaign belongs to a single Lab.
_Avoid_: tenant, workspace, account, client

**Customer**:
A business organization (existing client or prospective buyer) that contacts a Lab for testing services.
_Avoid_: client, account, company

**Contact**:
An individual person belonging to a Customer, reachable by WhatsApp phone number or email address, with per-channel marketing consent status.
_Avoid_: user, subscriber, lead_contact

**Conversation**:
A continuous message thread between a Contact and a Lab on a single channel (WhatsApp, Email, or Web Simulator), owned either by the Enquiry AI or by a human staff member.
_Avoid_: ticket, chat, session, thread

**Service**:
A testing offering in a Lab's catalog (for example, Spice Testing) specifying accepted sample types, turnaround time, and configurable intake questions.
_Avoid_: product, test_type, item

**Lead**:
A structured service request captured from a Conversation — including service-specific intake answers, customer details, and transcript — or an unmet demand tagged as Unsupported Service.
_Avoid_: enquiry_record, deal, opportunity, request

**Campaign**:
A targeted outbound Marketing AI broadcast sent to a filtered audience of opted-in Contacts via Meta-approved WhatsApp templates or Brevo email.
_Avoid_: blast, broadcast, newsletter

**Pricing Firewall**:
The hard architectural isolation ensuring customer-facing agents and channels have zero access to pricing, discount, margin, or draft quotation data, and that the future Quotation Agent has zero outbound customer channels.
_Avoid_: price_guard, prompt_filter

**Legal AI**:
The customer-facing verification and onboarding capability that confirms a Customer's business identity (starting with GSTIN lookup and validation) before Enquiry AI handles their Conversation.
_Avoid_: compliance_bot, kyc_agent

**Onboarding Gate**:
The pre-enquiry check on every AI-handled Conversation that verifies whether an inbound Contact belongs to a confirmed Customer, collecting and validating Customer and Contact details before permitting Enquiry AI replies.
_Avoid_: signup_wall, auth_gate, kyc_form

**Verification Status**:
Whether a Customer is confirmed for autonomous AI enquiry and intake (`confirmed`) or awaiting onboarding completion or Lab staff review (`unconfirmed`).
_Avoid_: kyc_status, approved_flag, active_state
