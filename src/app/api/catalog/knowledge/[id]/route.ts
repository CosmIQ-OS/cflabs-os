import { NextResponse } from "next/server";
import { deleteKnowledgeEntry } from "@/modules/catalog";
import { resolveSession } from "@/modules/identity";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    await deleteKnowledgeEntry(pool, scope, id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
