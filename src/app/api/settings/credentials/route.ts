import { NextResponse } from "next/server";
import { resolveSession } from "@/modules/identity";
import {
  getMaskedCredentialStatus,
  saveLabCredentials,
} from "@/modules/identity/credentials";
import { ValidationError } from "@/shared/errors";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";

export async function GET() {
  try {
    const pool = getAppPool();
    const { scope, activeLab } = await resolveSession(
      pool,
      await readSessionCookie(),
    );
    const status = await getMaskedCredentialStatus(pool, scope);
    return NextResponse.json({
      status,
      labSlug: activeLab.slug,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PUT(request: Request) {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const body = await request.json();
    const provider = body?.provider;
    if (provider !== "meta_whatsapp" && provider !== "brevo") {
      throw new ValidationError("Provider must be 'meta_whatsapp' or 'brevo'");
    }
    const result = await saveLabCredentials(pool, scope, provider, body.config);
    return NextResponse.json(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
