/**
 * CONTRACT: ObservabilityModule (see DESIGN.md §7.9, R29, R30)
 *
 * GUARANTEES:
 *   - Computes Lab-scoped operational Analytics strictly inside `withLabTransaction`
 *     (RLS enforced): conversation counts, AI vs escalated breakdown, Lead funnel,
 *     Campaign engagement, and current-month WhatsApp/Brevo usage counters.
 *   - Reads immutable Lab-scoped `core.audit_logs` ordered newest-first.
 *   - Enforces `analytics:read` and `audit:read` RBAC permissions.
 *
 * EXPECTS:
 *   - `pool` connected as `cflabs_app_role` and explicit `LabScope`.
 *
 * DOES NOT:
 *   - Mutate operational domain entities or access the `pricing` schema.
 */

import { desc, eq, sql } from "drizzle-orm";
import type { Pool } from "pg";
import { withLabTransaction } from "@/db/client";
import { auditLogs, type LeadStatus } from "@/db/schema";
import { assertPermission, type LabScope } from "@/shared/scope";

export interface LabAnalyticsSnapshot {
  conversations: {
    total: number;
    aiOwned: number;
    humanOwned: number;
    escalated: number;
    priceFlagged: number;
    aiHandledRatePct: number;
  };
  leadsByStatus: Record<LeadStatus, number>;
  campaigns: {
    totalCampaigns: number;
    totalTargeted: number;
    totalExcludedOptOut: number;
    sentOrDelivered: number;
    failed: number;
  };
  monthlyUsage: {
    monthLabel: string;
    whatsappMessages: number;
    brevoEmails: number;
  };
}

export interface AuditLogEntry {
  id: string;
  actorUserId: string | null;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

export async function getLabAnalytics(
  pool: Pool,
  scope: LabScope,
): Promise<LabAnalyticsSnapshot> {
  assertPermission(scope, "analytics:read");

  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const monthLabel = monthStart.toISOString().slice(0, 7);

  return withLabTransaction(pool, scope, async (tx) => {
    const result = await tx.execute<{
      total_conv: number;
      ai_owned: number;
      human_owned: number;
      escalated: number;
      price_flagged: number;
      lead_partial: number;
      lead_new: number;
      lead_followup: number;
      lead_won: number;
      lead_lost: number;
      lead_unsupported: number;
      total_campaigns: number;
      total_targeted: number;
      total_excluded_opt_out: number;
      sent_or_delivered: number;
      failed_deliveries: number;
      monthly_wa_messages: number;
      monthly_email_messages: number;
      monthly_wa_campaigns: number;
      monthly_email_campaigns: number;
    }>(sql`
      SELECT
        COALESCE(conv.total_conv, 0)::int AS total_conv,
        COALESCE(conv.ai_owned, 0)::int AS ai_owned,
        COALESCE(conv.human_owned, 0)::int AS human_owned,
        COALESCE(conv.escalated, 0)::int AS escalated,
        COALESCE(conv.price_flagged, 0)::int AS price_flagged,
        COALESCE(ld.lead_partial, 0)::int AS lead_partial,
        COALESCE(ld.lead_new, 0)::int AS lead_new,
        COALESCE(ld.lead_followup, 0)::int AS lead_followup,
        COALESCE(ld.lead_won, 0)::int AS lead_won,
        COALESCE(ld.lead_lost, 0)::int AS lead_lost,
        COALESCE(ld.lead_unsupported, 0)::int AS lead_unsupported,
        COALESCE(cmp.total_campaigns, 0)::int AS total_campaigns,
        COALESCE(cmp.total_targeted, 0)::int AS total_targeted,
        COALESCE(cmp.total_excluded_opt_out, 0)::int AS total_excluded_opt_out,
        COALESCE(rec.sent_or_delivered, 0)::int AS sent_or_delivered,
        COALESCE(rec.failed_deliveries, 0)::int AS failed_deliveries,
        COALESCE(msg.monthly_wa_messages, 0)::int AS monthly_wa_messages,
        COALESCE(msg.monthly_email_messages, 0)::int AS monthly_email_messages,
        COALESCE(rec.monthly_wa_campaigns, 0)::int AS monthly_wa_campaigns,
        COALESCE(rec.monthly_email_campaigns, 0)::int AS monthly_email_campaigns
      FROM (
        SELECT
          COUNT(*) AS total_conv,
          COUNT(*) FILTER (WHERE owner = 'ai') AS ai_owned,
          COUNT(*) FILTER (WHERE owner = 'human') AS human_owned,
          COUNT(*) FILTER (WHERE owner = 'escalated') AS escalated,
          COUNT(*) FILTER (WHERE price_flagged = true) AS price_flagged
        FROM core.conversations
        WHERE lab_id = ${scope.labId}
      ) conv,
      (
        SELECT
          COUNT(*) FILTER (WHERE status = 'Partial') AS lead_partial,
          COUNT(*) FILTER (WHERE status = 'New') AS lead_new,
          COUNT(*) FILTER (WHERE status = 'Follow-up') AS lead_followup,
          COUNT(*) FILTER (WHERE status = 'Won') AS lead_won,
          COUNT(*) FILTER (WHERE status = 'Lost') AS lead_lost,
          COUNT(*) FILTER (WHERE status = 'Unsupported') AS lead_unsupported
        FROM core.leads
        WHERE lab_id = ${scope.labId}
      ) ld,
      (
        SELECT
          COUNT(*) AS total_campaigns,
          COALESCE(SUM(opted_in_count), 0) AS total_targeted,
          COALESCE(SUM(excluded_opt_out_count), 0) AS total_excluded_opt_out
        FROM core.campaigns
        WHERE lab_id = ${scope.labId}
      ) cmp,
      (
        SELECT
          COUNT(*) FILTER (
            WHERE r.delivery_status IN ('sent', 'delivered', 'opened', 'clicked', 'replied')
          ) AS sent_or_delivered,
          COUNT(*) FILTER (WHERE r.delivery_status = 'failed') AS failed_deliveries,
          COUNT(*) FILTER (
            WHERE r.updated_at >= ${monthStart}
              AND c.channel = 'whatsapp'
              AND r.delivery_status IN ('sent', 'delivered', 'opened', 'clicked', 'replied')
          ) AS monthly_wa_campaigns,
          COUNT(*) FILTER (
            WHERE r.updated_at >= ${monthStart}
              AND c.channel = 'email'
              AND r.delivery_status IN ('sent', 'delivered', 'opened', 'clicked', 'replied')
          ) AS monthly_email_campaigns
        FROM core.campaign_recipients r
        INNER JOIN core.campaigns c ON r.campaign_id = c.id
        WHERE r.lab_id = ${scope.labId}
      ) rec,
      (
        SELECT
          COUNT(*) FILTER (WHERE c.channel = 'whatsapp') AS monthly_wa_messages,
          COUNT(*) FILTER (WHERE c.channel = 'email') AS monthly_email_messages
        FROM core.messages m
        INNER JOIN core.conversations c ON m.conversation_id = c.id
        WHERE m.lab_id = ${scope.labId}
          AND m.direction = 'outbound'
          AND m.created_at >= ${monthStart}
      ) msg
    `);

    const row = result.rows[0]!;
    const totalConv = Number(row.total_conv);
    const aiOwned = Number(row.ai_owned);
    const aiHandledRatePct =
      totalConv === 0 ? 100 : Math.round((aiOwned / totalConv) * 100);

    const leadsByStatus: Record<LeadStatus, number> = {
      Partial: Number(row.lead_partial),
      New: Number(row.lead_new),
      "Follow-up": Number(row.lead_followup),
      Won: Number(row.lead_won),
      Lost: Number(row.lead_lost),
      Unsupported: Number(row.lead_unsupported),
    };

    return {
      conversations: {
        total: totalConv,
        aiOwned,
        humanOwned: Number(row.human_owned),
        escalated: Number(row.escalated),
        priceFlagged: Number(row.price_flagged),
        aiHandledRatePct,
      },
      leadsByStatus,
      campaigns: {
        totalCampaigns: Number(row.total_campaigns),
        totalTargeted: Number(row.total_targeted),
        totalExcludedOptOut: Number(row.total_excluded_opt_out),
        sentOrDelivered: Number(row.sent_or_delivered),
        failed: Number(row.failed_deliveries),
      },
      monthlyUsage: {
        monthLabel,
        whatsappMessages:
          Number(row.monthly_wa_messages) + Number(row.monthly_wa_campaigns),
        brevoEmails:
          Number(row.monthly_email_messages) +
          Number(row.monthly_email_campaigns),
      },
    };
  });
}

export async function listAuditLogs(
  pool: Pool,
  scope: LabScope,
  limit = 100,
  offset = 0,
): Promise<AuditLogEntry[]> {
  assertPermission(scope, "audit:read");
  return withLabTransaction(pool, scope, async (tx) => {
    return tx
      .select({
        id: auditLogs.id,
        actorUserId: auditLogs.actorUserId,
        actorRole: auditLogs.actorRole,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        metadata: auditLogs.metadata,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .where(eq(auditLogs.labId, scope.labId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit)
      .offset(offset);
  });
}
