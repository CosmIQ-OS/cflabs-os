import { NextResponse } from "next/server";
import { z } from "zod";
import { updateAndConfirmCustomer } from "@/modules/crm";
import { resolveSession } from "@/modules/identity";
import { ValidationError } from "@/shared/errors";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";

const patchCustomerSchema = z.object({
  companyName: z.string().trim().max(160).optional(),
  gstinText: z.string().trim().max(32).nullable().optional(),
  contactId: z.string().uuid().optional(),
  contactName: z.string().trim().max(160).optional(),
  phoneE164: z.string().trim().max(32).nullable().optional(),
  email: z.string().trim().max(160).nullable().optional(),
  confirm: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const { id } = await context.params;

    const raw = await request.json();
    const parsed = patchCustomerSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ValidationError("Invalid customer update payload");
    }

    const customer = await updateAndConfirmCustomer(
      pool,
      scope,
      id,
      parsed.data,
    );

    return NextResponse.json({
      customer: {
        ...customer,
        updatedAt: customer.updatedAt.toISOString(),
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
