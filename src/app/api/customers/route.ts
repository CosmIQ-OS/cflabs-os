import { NextResponse } from "next/server";
import { listCustomersWithContacts } from "@/modules/crm";
import { resolveSession } from "@/modules/identity";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";

export async function GET() {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const customers = await listCustomersWithContacts(pool, scope);
    return NextResponse.json({ customers });
  } catch (err) {
    return handleRouteError(err);
  }
}
