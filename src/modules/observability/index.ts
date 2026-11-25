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

import { desc, eq, gte, and } from "drizzle-orm";
import type { Pool } from "pg";
import { withLabTransaction } from "@/db/client";
import {
  auditLogs,
  campaignRecipients,
  campaigns,
  conversations,
  leads,
  messages,
  type LeadStatus,
} from "@/db/schema";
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
    const [convRows, leadRows, cmpRows, recRows, monthlyOutbound] =
      await Promise.all([
        tx
          .select({
            owner: conversations.owner,
            priceFlagged: conversations.priceFlagged,
            channel: conversations.channel,
          })
          .from(conversations)
          .where(eq(conversations.labId, scope.labId)),

        tx
          .select({ status: leads.status })
          .from(leads)
          .where(eq(leads.labId, scope.labId)),

        tx
          .select({
            optedInCount: campaigns.optedInCount,
            excludedOptOutCount: campaigns.excludedOptOutCount,
            channel: campaigns.channel,
            createdAt: campaigns.createdAt,
          })
          .from(campaigns)
          .where(eq(campaigns.labId, scope.labId)),

        tx
          .select({
            deliveryStatus: campaignRecipients.deliveryStatus,
            channel: campaigns.channel,
            updatedAt: campaignRecipients.updatedAt,
          })
          .from(campaignRecipients)
          .innerJoin(campaigns, eq(campaignRecipients.campaignId, campaigns.id))
          .where(eq(campaignRecipients.labId, scope.labId)),

        tx
          .select({
            channel: conversations.channel,
          })
          .from(messages)
          .innerJoin(conversations, eq(messages.conversationId, conversations.id))
          .where(
            and(
              eq(messages.labId, scope.labId),
              eq(messages.direction, "outbound"),
              gte(messages.createdAt, monthStart),
            ),
          ),
      ]);

    const totalConv = convRows.length;
    const aiOwned = convRows.filter((c) => c.owner === "ai").length;
    const humanOwned = convRows.filter((c) => c.owner === "human").length;
    const escalated = convRows.filter((c) => c.owner === "escalated").length;
    const priceFlagged = convRows.filter((c) => c.priceFlagged).length;
    const aiHandledRatePct =
      totalConv === 0 ? 100 : Math.round((aiOwned / totalConv) * 100);

    const leadsByStatus: Record<LeadStatus, number> = {
      Partial: 0,
      New: 0,
      "Follow-up": 0,
      Won: 0,
      Lost: 0,
      Unsupported: 0,
    };
    for (const l of leadRows) {
      leadsByStatus[l.status]++;
    }

    const totalTargeted = cmpRows.reduce((acc, c) => acc + c.optedInCount, 0);
    const totalExcludedOptOut = cmpRows.reduce(
      (acc, c) => acc + c.excludedOptOutCount,
      0,
    );
    const sentOrDelivered = recRows.filter((r) =>
      ["sent", "delivered", "opened", "clicked", "replied"].includes(
        r.deliveryStatus,
      ),
    ).length;
    const failed = recRows.filter((r) => r.deliveryStatus === "failed").length;

    let whatsappMessages = monthlyOutbound.filter(
      (m) => m.channel === "whatsapp",
    ).length;
    let brevoEmails = monthlyOutbound.filter(
      (m) => m.channel === "email",
    ).length;

    for (const r of recRows) {
      if (
        r.updatedAt >= monthStart &&
        ["sent", "delivered", "opened", "clicked", "replied"].includes(
          r.deliveryStatus,
        )
      ) {
        if (r.channel === "whatsapp") whatsappMessages++;
        if (r.channel === "email") brevoEmails++;
      }
    }

    return {
      conversations: {
        total: totalConv,
        aiOwned,
        humanOwned,
        escalated,
        priceFlagged,
        aiHandledRatePct,
      },
      leadsByStatus,
      campaigns: {
        totalCampaigns: cmpRows.length,
        totalTargeted,
        totalExcludedOptOut,
        sentOrDelivered,
        failed,
      },
      monthlyUsage: {
        monthLabel,
        whatsappMessages,
        brevoEmails,
      },
    };
  });
}

export async function listAuditLogs(
  pool: Pool,
  scope: LabScope,
  limit = 100,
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
      .limit(limit);
  });
}
