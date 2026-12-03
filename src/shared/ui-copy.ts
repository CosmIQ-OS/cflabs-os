/**
 * User-facing copy and display labels.
 *
 * These maps translate internal enum values and architecture terminology into
 * plain language for lab admins and staff. The underlying database values,
 * API payloads and route paths are never changed here.
 */

export const ROLE_LABELS: Record<string, string> = {
  cosmiq_operator: "CosmIQ operator",
  lab_admin: "Lab admin",
  sales: "Sales staff",
  marketing: "Marketing staff",
};

export const LEAD_STATUS_LABELS: Record<string, string> = {
  Partial: "Incomplete details",
  New: "New enquiry",
  "Follow-up": "Pending approval",
  Won: "Order completed",
  Lost: "Lost",
  Unsupported: "Not offered",
};

export const APPROVAL_GATE_LABELS: Record<string, string> = {
  H1: "New customer",
  H2: "Custom test scope",
  H3: "Quote sign-off",
  H4: "Follow-up",
  H5: "Negotiation",
};

export const APPROVAL_STATUS_LABELS: Record<string, string> = {
  none: "Not requested",
  pending: "Approval pending",
  approved: "Approved",
  rejected: "Rejected",
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  not_requested: "Not requested",
  pending: "Payment pending",
  paid: "Paid",
  failed: "Payment failed",
  refunded: "Refunded",
};

export const CONVERSATION_OWNER_LABELS: Record<string, string> = {
  ai: "AI replying",
  human: "Staff replying",
  escalated: "Needs staff",
};

export const DELIVERY_STATUS_LABELS: Record<string, string> = {
  queued: "Sending",
  sent: "Sent",
  delivered: "Delivered",
  read: "Read",
  failed: "Failed",
};

export const CONSENT_LABELS: Record<string, string> = {
  unknown: "Not confirmed",
  opted_in: "Allowed",
  opted_out: "Blocked",
};

export const CHANNEL_LABELS: Record<string, string> = {
  whatsapp: "WhatsApp",
  email: "Email",
  web_simulator: "Web chat",
};

export const MESSAGE_AUTHOR_LABELS: Record<string, string> = {
  contact: "Customer",
  ai: "Enquiry AI",
  staff: "Staff",
  campaign: "Campaign",
};

export const CUSTOMER_STATUS_LABELS: Record<string, string> = {
  active: "Active",
  inactive: "Inactive",
  prospect: "Prospect",
};

export const CAMPAIGN_STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  scheduled: "Scheduled",
  sending: "Sending",
  completed: "Sent",
  failed: "Failed",
};

export const TEMPLATE_APPROVAL_LABELS: Record<string, string> = {
  approved: "approved",
  pending: "pending approval",
  draft: "draft",
};

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  "catalog.service.created": "Added a service",
  "catalog.service.updated": "Updated a service",
  "catalog.service.deleted": "Deleted a service",
  "catalog.kb.faq_created": "Added an FAQ",
  "catalog.kb.document_uploaded": "Uploaded a document",
  "catalog.kb.deleted": "Deleted an internal document",
  "identity.credentials.updated": "Updated connection settings",
  "lab.provisioned": "Added a new lab",
  "inbox.conversation.taken_over": "Took over a conversation",
  "inbox.conversation.handed_back_to_ai": "Handed a conversation back to AI",
  "inbox.message.retried": "Retried a failed message",
  "inbox.conversation.idle_auto_resumed": "AI resumed a conversation",
  "leads.lead.updated": "Updated an enquiry",
  "leads.approval.requested": "Sent an order for approval",
  "leads.approval.approved": "Approved an order",
  "leads.approval.rejected": "Rejected an order",
  "leads.approval.ask_customer": "Asked the customer for more details",
  "leads.followup.sent": "Sent a customer follow-up",
  "leads.payment.updated": "Updated payment status",
  "marketing.template.created": "Created a message template",
  "marketing.campaign.launched": "Sent a campaign",
  "sync.run.finished": "Completed an import",
};

const AUDIT_ENTITY_LABELS: Record<string, string> = {
  service: "service",
  knowledge_entry: "internal document",
  lab_credential: "connection settings",
  lab: "lab",
  conversation: "conversation",
  message: "message",
  lead: "enquiry",
  template: "message template",
  campaign: "campaign",
  sync_run: "import",
};

export function label(value: string, map: Record<string, string>): string {
  return map[value] ?? humanize(value);
}

/** Turns `snake_case`, `kebab-case` or dotted values into sentence case. */
export function humanize(value: string): string {
  const words = value
    .replace(/[._-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .trim()
    .toLowerCase();
  if (!words) return value;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Turns an intake answer key like `sample_quantity` into "Sample quantity". */
export function formatFieldLabel(key: string): string {
  return humanize(key);
}

export function formatAuditAction(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? humanize(action);
}

export function formatAuditEntity(entityType: string): string {
  return AUDIT_ENTITY_LABELS[entityType] ?? humanize(entityType);
}
