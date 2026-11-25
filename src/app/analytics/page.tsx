import { redirect } from "next/navigation";
import { listAccessibleLabs, resolveSession } from "@/modules/identity";
import { getLabAnalytics } from "@/modules/observability";
import { getAppPool, readSessionCookie } from "@/shared/http";
import { hasPermission } from "@/shared/scope";
import { DashboardShell } from "@/components/dashboard-shell";

export default async function AnalyticsPage() {
  const token = await readSessionCookie();
  if (!token) redirect("/login");

  const pool = getAppPool();
  let context;
  try {
    context = await resolveSession(pool, token);
  } catch {
    redirect("/login");
  }

  const canRead = hasPermission(context.scope.role, "analytics:read");
  const [accessibleLabs, analytics] = await Promise.all([
    listAccessibleLabs(pool, context.scope),
    canRead ? getLabAnalytics(pool, context.scope) : Promise.resolve(null),
  ]);

  return (
    <DashboardShell
      user={context.user}
      activeLab={context.activeLab}
      accessibleLabs={accessibleLabs}
    >
      {!analytics ? (
        <p className="text-sm text-slate-600">
          Your role does not have access to Analytics.
        </p>
      ) : (
        <div className="space-y-10">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              Lab Analytics
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Operational metrics, Lead funnel, Campaign performance, and monthly WhatsApp/Brevo usage for{" "}
              <strong>{context.activeLab.name}</strong>.
            </p>
          </div>

          <section className="grid grid-cols-2 md:grid-cols-4 gap-6 border-y border-slate-200 py-6">
            <div>
              <div className="text-xs uppercase tracking-wider text-slate-500">
                Total Conversations
              </div>
              <div className="text-3xl font-semibold text-slate-900 mt-1">
                {analytics.conversations.total}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {analytics.conversations.aiHandledRatePct}% AI-handled
              </div>
            </div>
            <div>
              <div className="text-xs uppercase tracking-wider text-slate-500">
                Escalated / Human
              </div>
              <div className="text-3xl font-semibold text-slate-900 mt-1">
                {analytics.conversations.escalated +
                  analytics.conversations.humanOwned}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {analytics.conversations.priceFlagged} price-flagged
              </div>
            </div>
            <div>
              <div className="text-xs uppercase tracking-wider text-slate-500">
                WhatsApp ({analytics.monthlyUsage.monthLabel})
              </div>
              <div className="text-3xl font-semibold text-slate-900 mt-1">
                {analytics.monthlyUsage.whatsappMessages}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Outbound messages this month
              </div>
            </div>
            <div>
              <div className="text-xs uppercase tracking-wider text-slate-500">
                Brevo Emails ({analytics.monthlyUsage.monthLabel})
              </div>
              <div className="text-3xl font-semibold text-slate-900 mt-1">
                {analytics.monthlyUsage.brevoEmails}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Outbound emails this month
              </div>
            </div>
          </section>

          <section className="grid grid-cols-1 md:grid-cols-2 gap-10">
            <div className="space-y-3">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">
                Leads Funnel
              </h2>
              <dl className="divide-y divide-slate-100 text-sm">
                {Object.entries(analytics.leadsByStatus).map(([status, count]) => (
                  <div key={status} className="py-2 flex justify-between">
                    <dt className="text-slate-700">{status}</dt>
                    <dd className="font-semibold text-slate-900">{count}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="space-y-3">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">
                Marketing Campaigns
              </h2>
              <dl className="divide-y divide-slate-100 text-sm">
                <div className="py-2 flex justify-between">
                  <dt className="text-slate-700">Total Campaigns</dt>
                  <dd className="font-semibold text-slate-900">
                    {analytics.campaigns.totalCampaigns}
                  </dd>
                </div>
                <div className="py-2 flex justify-between">
                  <dt className="text-slate-700">Opted-In Recipients Targeted</dt>
                  <dd className="font-semibold text-slate-900">
                    {analytics.campaigns.totalTargeted}
                  </dd>
                </div>
                <div className="py-2 flex justify-between">
                  <dt className="text-slate-700">Opted-Out Contacts Excluded</dt>
                  <dd className="font-semibold text-emerald-700">
                    {analytics.campaigns.totalExcludedOptOut}
                  </dd>
                </div>
                <div className="py-2 flex justify-between">
                  <dt className="text-slate-700">Sent / Delivered</dt>
                  <dd className="font-semibold text-slate-900">
                    {analytics.campaigns.sentOrDelivered}
                  </dd>
                </div>
                <div className="py-2 flex justify-between">
                  <dt className="text-slate-700">Failed Deliveries</dt>
                  <dd className="font-semibold text-red-600">
                    {analytics.campaigns.failed}
                  </dd>
                </div>
              </dl>
            </div>
          </section>
        </div>
      )}
    </DashboardShell>
  );
}
