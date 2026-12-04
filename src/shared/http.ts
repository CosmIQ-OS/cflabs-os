/**
 * CONTRACT: RuntimeDbSingleton & HttpErrorMapper (Interface Layer)
 *
 * GUARANTEES:
 *   - Provides a single runtime `cflabs_app_role` pool for Next.js route handlers.
 *   - Maps `DomainError` instances to structured `{ error: { code, message, details } }`
 *     JSON responses without leaking stack traces or SQL internals.
 *
 * EXPECTS:
 *   - `DATABASE_URL` configured in runtime environment.
 *
 * DOES NOT:
 *   - Contain business logic or connect with `DATABASE_MIGRATOR_URL`.
 */

import { attachDatabasePool } from "@vercel/functions";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { Pool } from "pg";
import { createDbPool } from "@/db/client";
import { DomainError } from "@/shared/errors";

export const SESSION_COOKIE_NAME = "cflabs_session";

const globalForPool = globalThis as unknown as { __cflabsPool?: Pool };

export function getAppPool(): Pool {
  if (!globalForPool.__cflabsPool) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error("DATABASE_URL is not configured");
    }
    const pool = createDbPool(url);
    attachDatabasePool(pool);
    globalForPool.__cflabsPool = pool;
  }
  return globalForPool.__cflabsPool;
}

export async function readSessionCookie(): Promise<string | undefined> {
  const store = await cookies();
  return store.get(SESSION_COOKIE_NAME)?.value;
}

export function attachSessionCookie(response: NextResponse, rawToken: string): void {
  response.cookies.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 7 * 24 * 60 * 60,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export function handleRouteError(err: unknown): NextResponse {
  if (err instanceof DomainError) {
    return NextResponse.json(
      {
        error: {
          code: err.code,
          message: err.message,
          details: err.details,
        },
      },
      { status: err.httpStatus },
    );
  }
  console.error("[api] Unexpected error:", err);
  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred",
      },
    },
    { status: 500 },
  );
}
