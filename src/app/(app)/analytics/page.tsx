import { Suspense } from "react";
import { getLabAnalytics } from "@/modules/observability";
import { getAppPool } from "@/shared/http";
import { hasPermission, type LabScope } from "@/shared/scope";
import { requireSessionContext } from "@/shared/session";
import { TabNav } from "@/components/tab-nav";
import { LEAD_STATUS_LABELS } from "@/shared/ui-copy";

async function AnalyticsMetrics({ scope }: { scope: LabScope }) {
  const analytics = await getLabAnalytics(getAppPool(), scope);

  return (
    <>
      <section className="grid grid-cols-2 md:grid-cols-4 gap-6 border-y border-slate-200 py-6">
        <div>
          <div className="text-xs font-medium text-slate-500">
            Conversations
          </div>
          <div className="text-3xl font-semibold text-slate-900 mt-1">
            {analytics.conversations.total}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {analytics.conversations.aiHandledRatePct}% handled by AI
          </div>
        </div>
        <div>
          <div className="text-xs font-medium text-slate-500">
            Needs staff
          </div>
          <div className="text-3xl font-semibold text-slate-900 mt-1">
            {analytics.conversations.escalated + analytics.conversations.humanOwned}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {analytics.conversations.priceFlagged} asked about price
          </div>
        </div>
        <div>
          <div className="text-xs font-medium text-slate-500">
            WhatsApp messages ({analytics.monthlyUsage.monthLabel})
          </div>
          <div className="text-3xl font-semibold text-slate-900 mt-1">
            {analytics.monthlyUsage.whatsappMessages}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Sent this month
          </div>
        </div>
        <div>
          <div className="text-xs font-medium text-slate-500">
            Emails ({analytics.monthlyUsage.monthLabel})
          </div>
          <div className="text-3xl font-semibold text-slate-900 mt-1">
            {analytics.monthlyUsage.brevoEmails}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Sent this month
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-10">
        <div className="space-y-3">
          <h2 className="text-base font-semibold text-slate-900">Customers by stage</h2>
          <dl className="divide-y divide-slate-100 text-sm">
            {Object.entries(analytics.leadsByStatus).map(([status, count]) => (
              <div key={status} className="py-2 flex justify-between">
                <dt className="text-slate-700">{LEAD_STATUS_LABELS[status] ?? status}</dt>
                <dd className="font-semibold text-slate-900">{count}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="space-y-3">
          <h2 className="text-base font-semibold text-slate-900">
            Campaigns
          </h2>
          <dl className="divide-y divide-slate-100 text-sm">
            <div className="py-2 flex justify-between">
              <dt className="text-slate-700">Campaigns sent</dt>
              <dd className="font-semibold text-slate-900">
                {analytics.campaigns.totalCampaigns}
              </dd>
            </div>
            <div className="py-2 flex justify-between">
              <dt className="text-slate-700">Customers messaged</dt>
              <dd className="font-semibold text-slate-900">
                {analytics.campaigns.totalTargeted}
              </dd>
            </div>
            <div className="py-2 flex justify-between">
              <dt className="text-slate-700">Customers left out</dt>
              <dd className="font-semibold text-emerald-700">
                {analytics.campaigns.totalExcludedOptOut}
              </dd>
            </div>
            <div className="py-2 flex justify-between">
              <dt className="text-slate-700">Delivered</dt>
              <dd className="font-semibold text-slate-900">
                {analytics.campaigns.sentOrDelivered}
              </dd>
            </div>
            <div className="py-2 flex justify-between">
              <dt className="text-slate-700">Delivery failures</dt>
              <dd className="font-semibold text-red-600">
                {analytics.campaigns.failed}
              </dd>
            </div>
          </dl>
        </div>
      </section>
    </>
  );
}

export default async function AnalyticsPage() {
  const context = await requireSessionContext();
  const canRead = hasPermission(context.scope.role, "analytics:read");

  if (!canRead) {
    return (
      <p className="text-sm text-slate-600">
        Your role does not have access to reports.
      </p>
    );
  }

  return (
    <div className="space-y-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Reports</h1>
        <p className="text-sm text-slate-600 mt-1">
          Conversation, customer stage and campaign totals for{" "}
          <strong>{context.activeLab.name}</strong>.
        </p>
      </div>

      <TabNav
        activeHref="/analytics"
        items={[
          { href: "/analytics", label: "Summary" },
          { href: "/audit", label: "Activity" },
        ]}
      />

      <Suspense
        fallback={
          <div className="space-y-6 animate-pulse">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-6 border-y border-slate-200 py-6">
              <div className="h-16 rounded bg-slate-100" />
              <div className="h-16 rounded bg-slate-100" />
              <div className="h-16 rounded bg-slate-100" />
              <div className="h-16 rounded bg-slate-100" />
            </div>
          </div>
        }
      >
        <AnalyticsMetrics scope={context.scope} />
      </Suspense>
    </div>
  );
}
