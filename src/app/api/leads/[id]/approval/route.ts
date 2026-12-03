import { NextResponse } from "next/server";
import { resolveSession } from "@/modules/identity";
import { sendStaffReply } from "@/modules/inbox";
import { applyLeadApprovalAction } from "@/modules/leads";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const body = await request.json().catch(() => ({}));

    const result = await applyLeadApprovalAction(pool, scope, id, body);

    let delivery: { status: string } | null = null;
    if (result.notify) {
      const text =
        typeof body?.message === "string" && body.message.trim()
          ? body.message.trim()
          : result.notify.body;

      try {
        const sent = await sendStaffReply(pool, scope, result.lead.conversationId, {
          body: text,
          templateName:
            typeof body?.templateName === "string" ? body.templateName : null,
        });
        delivery = { status: sent.message.deliveryStatus };
      } catch (err) {
        // The approval/status change is already committed. Surface the channel
        // failure without rolling it back, so staff can retry from the Inbox.
        delivery = { status: "failed" };
        console.error("[leads] Approval notification failed:", err);
      }
    }

    return NextResponse.json({ lead: result.lead, delivery });
  } catch (err) {
    return handleRouteError(err);
  }
}
