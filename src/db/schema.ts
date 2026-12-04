/**
 * CONTRACT: CoreDbSchema (see DESIGN.md §6, Plan §2)
 *
 * GUARANTEES:
 *   - Declares Drizzle table mappings exclusively in the `core` PostgreSQL schema.
 *   - Never references or imports any table from the isolated `pricing` schema.
 *
 * EXPECTS:
 *   - Matching SQL migrations (`src/db/migrations/*.sql`) have been applied.
 *
 * DOES NOT:
 *   - Manage database connections, transactions, or RLS session variables.
 */

import {
  boolean,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import type { IntakeQuestion } from "@/modules/catalog/domain";
import type { OnboardingState } from "@/modules/onboarding/domain";
import type { UserRole } from "@/shared/scope";

export const coreSchema = pgSchema("core");

export const labs = coreSchema.table("labs", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  timezone: text("timezone").notNull().default("Asia/Kolkata"),
  idleHandbackHours: integer("idle_handback_hours").notNull().default(24),
  status: text("status").$type<"active" | "suspended">().notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const users = coreSchema.table("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  labId: uuid("lab_id").references(() => labs.id, { onDelete: "cascade" }),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  role: text("role").$type<UserRole>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = coreSchema.table("sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  activeLabId: uuid("active_lab_id")
    .notNull()
    .references(() => labs.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const passwordResetTokens = coreSchema.table("password_reset_tokens", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const labCredentials = coreSchema.table("lab_credentials", {
  id: uuid("id").defaultRandom().primaryKey(),
  labId: uuid("lab_id")
    .notNull()
    .references(() => labs.id, { onDelete: "cascade" }),
  provider: text("provider").$type<"meta_whatsapp" | "brevo">().notNull(),
  encryptedConfig: text("encrypted_config").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const auditLogs = coreSchema.table("audit_logs", {
  id: uuid("id").defaultRandom().primaryKey(),
  labId: uuid("lab_id")
    .notNull()
    .references(() => labs.id, { onDelete: "cascade" }),
  actorUserId: uuid("actor_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  actorRole: text("actor_role").notNull(),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const services = coreSchema.table("services", {
  id: uuid("id").defaultRandom().primaryKey(),
  labId: uuid("lab_id")
    .notNull()
    .references(() => labs.id, { onDelete: "cascade" }),
  sourceId: text("source_id"),
  name: text("name").notNull(),
  category: text("category").notNull().default("General"),
  description: text("description").notNull().default(""),
  acceptedSampleTypes: text("accepted_sample_types").notNull().default(""),
  sampleQuantity: text("sample_quantity").notNull().default(""),
  standards: text("standards").notNull().default(""),
  turnaroundTime: text("turnaround_time").notNull().default(""),
  intakeQuestions: jsonb("intake_questions")
    .$type<IntakeQuestion[]>()
    .notNull()
    .default([]),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const knowledgeEntries = coreSchema.table("knowledge_entries", {
  id: uuid("id").defaultRandom().primaryKey(),
  labId: uuid("lab_id")
    .notNull()
    .references(() => labs.id, { onDelete: "cascade" }),
  kind: text("kind").$type<"faq" | "document">().notNull(),
  title: text("title").notNull(),
  content: text("content").notNull(),
  sourceFilename: text("source_filename"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type ChannelKind = "whatsapp" | "email" | "web_simulator";
export type ConversationOwner = "ai" | "human" | "escalated";
export type ConsentState = "opted_in" | "opted_out" | "unknown";
export type LeadStatus =
  | "Partial"
  | "New"
  | "Follow-up"
  | "Won"
  | "Lost"
  | "Unsupported";

export type LeadApprovalGate = "H1" | "H2" | "H3" | "H4" | "H5";
export type LeadApprovalStatus = "none" | "pending" | "approved" | "rejected";
export type LeadPaymentStatus =
  | "not_requested"
  | "pending"
  | "paid"
  | "failed"
  | "refunded";

export const customers = coreSchema.table("customers", {
  id: uuid("id").defaultRandom().primaryKey(),
  labId: uuid("lab_id")
    .notNull()
    .references(() => labs.id, { onDelete: "cascade" }),
  sourceId: text("source_id"),
  companyName: text("company_name").notNull(),
  gstinText: text("gstin_text"),
  status: text("status")
    .$type<"confirmed" | "unconfirmed">()
    .notNull()
    .default("unconfirmed"),
  awaitingStaffReview: boolean("awaiting_staff_review").notNull().default(false),
  tags: text("tags").array().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const contacts = coreSchema.table("contacts", {
  id: uuid("id").defaultRandom().primaryKey(),
  labId: uuid("lab_id")
    .notNull()
    .references(() => labs.id, { onDelete: "cascade" }),
  customerId: uuid("customer_id")
    .notNull()
    .references(() => customers.id, { onDelete: "cascade" }),
  sourceId: text("source_id"),
  name: text("name").notNull(),
  phoneE164: text("phone_e164"),
  email: text("email"),
  whatsappConsent: text("whatsapp_consent")
    .$type<ConsentState>()
    .notNull()
    .default("unknown"),
  whatsappConsentAt: timestamp("whatsapp_consent_at", { withTimezone: true }),
  emailConsent: text("email_consent")
    .$type<ConsentState>()
    .notNull()
    .default("unknown"),
  emailConsentAt: timestamp("email_consent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const conversations = coreSchema.table("conversations", {
  id: uuid("id").defaultRandom().primaryKey(),
  labId: uuid("lab_id")
    .notNull()
    .references(() => labs.id, { onDelete: "cascade" }),
  contactId: uuid("contact_id")
    .notNull()
    .references(() => contacts.id, { onDelete: "cascade" }),
  channel: text("channel").$type<ChannelKind>().notNull(),
  owner: text("owner").$type<ConversationOwner>().notNull().default("ai"),
  escalationReason: text("escalation_reason"),
  priceFlagged: boolean("price_flagged").notNull().default(false),
  onboardingState: jsonb("onboarding_state").$type<OnboardingState | null>(),
  lastCustomerMessageAt: timestamp("last_customer_message_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
  takenOverAt: timestamp("taken_over_at", { withTimezone: true }),
  takenOverBy: uuid("taken_over_by").references(() => users.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const messages = coreSchema.table("messages", {
  id: uuid("id").defaultRandom().primaryKey(),
  labId: uuid("lab_id")
    .notNull()
    .references(() => labs.id, { onDelete: "cascade" }),
  conversationId: uuid("conversation_id")
    .notNull()
    .references(() => conversations.id, { onDelete: "cascade" }),
  direction: text("direction").$type<"inbound" | "outbound">().notNull(),
  authorType: text("author_type")
    .$type<"contact" | "ai" | "staff" | "campaign">()
    .notNull(),
  authorUserId: uuid("author_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  body: text("body").notNull(),
  templateName: text("template_name"),
  externalMessageId: text("external_message_id"),
  emailMessageId: text("email_message_id"),
  deliveryStatus: text("delivery_status")
    .$type<"queued" | "sent" | "delivered" | "read" | "failed">()
    .notNull()
    .default("delivered"),
  deliveryError: text("delivery_error"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const leads = coreSchema.table("leads", {
  id: uuid("id").defaultRandom().primaryKey(),
  labId: uuid("lab_id")
    .notNull()
    .references(() => labs.id, { onDelete: "cascade" }),
  conversationId: uuid("conversation_id")
    .notNull()
    .references(() => conversations.id, { onDelete: "cascade" }),
  customerId: uuid("customer_id")
    .notNull()
    .references(() => customers.id, { onDelete: "cascade" }),
  contactId: uuid("contact_id")
    .notNull()
    .references(() => contacts.id, { onDelete: "cascade" }),
  serviceId: uuid("service_id").references(() => services.id, {
    onDelete: "set null",
  }),
  requestedServiceText: text("requested_service_text"),
  status: text("status").$type<LeadStatus>().notNull().default("Partial"),
  intakeAnswers: jsonb("intake_answers")
    .$type<Record<string, string>>()
    .notNull()
    .default({}),
  assignedUserId: uuid("assigned_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  notes: text("notes").notNull().default(""),
  sourceChannel: text("source_channel").$type<ChannelKind>().notNull(),
  approvalGate: text("approval_gate").$type<LeadApprovalGate>(),
  approvalStatus: text("approval_status")
    .$type<LeadApprovalStatus>()
    .notNull()
    .default("none"),
  approvalRequestedAt: timestamp("approval_requested_at", { withTimezone: true }),
  approvalDecidedAt: timestamp("approval_decided_at", { withTimezone: true }),
  approvalDecidedBy: uuid("approval_decided_by").references(() => users.id, {
    onDelete: "set null",
  }),
  paymentStatus: text("payment_status")
    .$type<LeadPaymentStatus>()
    .notNull()
    .default("not_requested"),
  paymentAmount: integer("payment_amount"),
  paymentReference: text("payment_reference"),
  followUpAt: timestamp("follow_up_at", { withTimezone: true }),
  followUpCount: integer("follow_up_count").notNull().default(0),
  lastFollowUpAt: timestamp("last_follow_up_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type MarketingChannel = "whatsapp" | "email";
export type TemplateApprovalStatus = "approved" | "pending" | "draft";
export type CampaignStatus =
  | "draft"
  | "scheduled"
  | "sending"
  | "completed"
  | "partially_failed";
export type RecipientDeliveryStatus =
  | "queued"
  | "sent"
  | "delivered"
  | "opened"
  | "clicked"
  | "replied"
  | "failed"
  | "skipped_opt_out";

export const templates = coreSchema.table("templates", {
  id: uuid("id").defaultRandom().primaryKey(),
  labId: uuid("lab_id")
    .notNull()
    .references(() => labs.id, { onDelete: "cascade" }),
  channel: text("channel").$type<MarketingChannel>().notNull(),
  externalTemplateId: text("external_template_id"),
  name: text("name").notNull(),
  subject: text("subject"),
  body: text("body").notNull(),
  variables: text("variables").array().notNull().default([]),
  approvalStatus: text("approval_status")
    .$type<TemplateApprovalStatus>()
    .notNull()
    .default("draft"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const campaigns = coreSchema.table("campaigns", {
  id: uuid("id").defaultRandom().primaryKey(),
  labId: uuid("lab_id")
    .notNull()
    .references(() => labs.id, { onDelete: "cascade" }),
  templateId: uuid("template_id")
    .notNull()
    .references(() => templates.id, { onDelete: "restrict" }),
  name: text("name").notNull(),
  channel: text("channel").$type<MarketingChannel>().notNull(),
  customContent: jsonb("custom_content")
    .$type<Record<string, string>>()
    .notNull()
    .default({}),
  audienceFilter: jsonb("audience_filter")
    .$type<{ tag?: string }>()
    .notNull()
    .default({}),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
  idempotencyKey: text("idempotency_key").notNull(),
  status: text("status").$type<CampaignStatus>().notNull().default("draft"),
  optedInCount: integer("opted_in_count").notNull().default(0),
  excludedOptOutCount: integer("excluded_opt_out_count").notNull().default(0),
  createdBy: uuid("created_by").references(() => users.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const campaignRecipients = coreSchema.table("campaign_recipients", {
  id: uuid("id").defaultRandom().primaryKey(),
  labId: uuid("lab_id")
    .notNull()
    .references(() => labs.id, { onDelete: "cascade" }),
  campaignId: uuid("campaign_id")
    .notNull()
    .references(() => campaigns.id, { onDelete: "cascade" }),
  contactId: uuid("contact_id")
    .notNull()
    .references(() => contacts.id, { onDelete: "cascade" }),
  deliveryStatus: text("delivery_status")
    .$type<RecipientDeliveryStatus>()
    .notNull()
    .default("queued"),
  externalMessageId: text("external_message_id"),
  errorMessage: text("error_message"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type SyncSourceKind = "csv" | "excel" | "aws_s3" | "aws_rds";
export type SyncTargetEntity = "customers" | "services";
export type SyncRunStatus =
  | "running"
  | "completed"
  | "completed_with_errors"
  | "failed";

export interface SyncRowError {
  rowNumber: number;
  field?: string;
  message: string;
}

export const syncRuns = coreSchema.table("sync_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  labId: uuid("lab_id")
    .notNull()
    .references(() => labs.id, { onDelete: "cascade" }),
  sourceKind: text("source_kind").$type<SyncSourceKind>().notNull(),
  targetEntity: text("target_entity").$type<SyncTargetEntity>().notNull(),
  status: text("status").$type<SyncRunStatus>().notNull(),
  importedCount: integer("imported_count").notNull().default(0),
  updatedCount: integer("updated_count").notNull().default(0),
  failedCount: integer("failed_count").notNull().default(0),
  rowErrors: jsonb("row_errors").$type<SyncRowError[]>().notNull().default([]),
  startedBy: uuid("started_by").references(() => users.id, {
    onDelete: "set null",
  }),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});
