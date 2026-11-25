/**
 * CONTRACT: IdentityModule (see DESIGN.md §7.1, R5-R6)
 *
 * GUARANTEES:
 *   - Authenticates users via timing-safe scrypt verification and issues
 *     7-day HTTP-only session tokens stored only as SHA-256 hashes.
 *   - Resolves every valid token into an explicit `LabScope { labId, actorId, role }`.
 *   - Enforces RBAC via `assertPermission` on Lab switching and Lab provisioning.
 *
 * EXPECTS:
 *   - `pool` connected as `cflabs_app_role`.
 *
 * FAILURE BEHAVIOR:
 *   - Wrong email/password or expired session → throws `UnauthorizedError`.
 *   - Insufficient role → throws `ForbiddenError`.
 *   - Missing target Lab → throws `NotFoundError`.
 *
 * DOES NOT:
 *   - Read or write HTTP cookies directly (handled by `src/shared/http.ts`).
 *   - Expose password hashes or plaintext Lab credentials.
 */

import { and, asc, eq, gt } from "drizzle-orm";
import type { Pool } from "pg";
import { z } from "zod";
import { withLabTransaction, withSystemTransaction } from "@/db/client";
import { auditLogs, labs, sessions, users } from "@/db/schema";
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "@/shared/errors";
import {
  generateSessionToken,
  hashSessionToken,
  verifyPassword,
} from "@/shared/crypto";
import { assertPermission, type LabScope, type UserRole } from "@/shared/scope";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const loginInputSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(6),
});

export const provisionLabInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, "Slug must use lowercase letters, numbers, and hyphens"),
  timezone: z.string().trim().min(2).default("Asia/Kolkata"),
});

export interface AuthenticatedContext {
  readonly scope: LabScope;
  readonly user: {
    readonly id: string;
    readonly email: string;
    readonly name: string;
    readonly role: UserRole;
  };
  readonly activeLab: {
    readonly id: string;
    readonly name: string;
    readonly slug: string;
    readonly timezone: string;
  };
}

export async function loginUser(
  pool: Pool,
  rawInput: unknown,
): Promise<{ rawToken: string; context: AuthenticatedContext }> {
  const parsed = loginInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Please enter a valid email and password");
  }

  const email = parsed.data.email.toLowerCase();

  return withSystemTransaction(pool, async (tx) => {
    const found = await tx
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    const user = found[0];
    if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
      throw new UnauthorizedError("Invalid email or password");
    }

    let activeLab;
    if (user.labId) {
      const labRows = await tx
        .select()
        .from(labs)
        .where(eq(labs.id, user.labId))
        .limit(1);
      activeLab = labRows[0];
    } else {
      // cosmiq_operator starts in the first active Lab
      const labRows = await tx
        .select()
        .from(labs)
        .where(eq(labs.status, "active"))
        .orderBy(asc(labs.createdAt))
        .limit(1);
      activeLab = labRows[0];
    }

    if (!activeLab) {
      throw new NotFoundError("Active Lab");
    }

    const { rawToken, tokenHash } = generateSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    await tx.insert(sessions).values({
      userId: user.id,
      activeLabId: activeLab.id,
      tokenHash,
      expiresAt,
    });

    return {
      rawToken,
      context: {
        scope: {
          labId: activeLab.id,
          actorId: user.id,
          role: user.role,
        },
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
        },
        activeLab: {
          id: activeLab.id,
          name: activeLab.name,
          slug: activeLab.slug,
          timezone: activeLab.timezone,
        },
      },
    };
  });
}

export async function resolveSession(
  pool: Pool,
  rawToken: string | undefined,
): Promise<AuthenticatedContext> {
  if (!rawToken) {
    throw new UnauthorizedError();
  }
  const tokenHash = hashSessionToken(rawToken);

  return withSystemTransaction(pool, async (tx) => {
    const rows = await tx
      .select({
        sessionId: sessions.id,
        userId: users.id,
        email: users.email,
        userName: users.name,
        role: users.role,
        labId: labs.id,
        labName: labs.name,
        labSlug: labs.slug,
        labTimezone: labs.timezone,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .innerJoin(labs, eq(sessions.activeLabId, labs.id))
      .where(
        and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())),
      )
      .limit(1);

    const row = rows[0];
    if (!row) {
      throw new UnauthorizedError("Session expired or invalid");
    }

    return {
      scope: {
        labId: row.labId,
        actorId: row.userId,
        role: row.role,
      },
      user: {
        id: row.userId,
        email: row.email,
        name: row.userName,
        role: row.role,
      },
      activeLab: {
        id: row.labId,
        name: row.labName,
        slug: row.labSlug,
        timezone: row.labTimezone,
      },
    };
  });
}

export async function logoutSession(
  pool: Pool,
  rawToken: string | undefined,
): Promise<void> {
  if (!rawToken) return;
  const tokenHash = hashSessionToken(rawToken);
  await withSystemTransaction(pool, async (tx) => {
    await tx.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
  });
}

export async function listAccessibleLabs(
  pool: Pool,
  scope: LabScope,
): Promise<Array<{ id: string; name: string; slug: string; timezone: string }>> {
  return withSystemTransaction(pool, async (tx) => {
    if (scope.role === "cosmiq_operator") {
      return tx
        .select({
          id: labs.id,
          name: labs.name,
          slug: labs.slug,
          timezone: labs.timezone,
        })
        .from(labs)
        .orderBy(asc(labs.createdAt));
    }
    return tx
      .select({
        id: labs.id,
        name: labs.name,
        slug: labs.slug,
        timezone: labs.timezone,
      })
      .from(labs)
      .where(eq(labs.id, scope.labId));
  });
}

export async function switchActiveLab(
  pool: Pool,
  scope: LabScope,
  rawToken: string,
  targetLabId: string,
): Promise<{ id: string; name: string; slug: string; timezone: string }> {
  assertPermission(scope, "labs:switch");
  const tokenHash = hashSessionToken(rawToken);

  return withSystemTransaction(pool, async (tx) => {
    const found = await tx
      .select({
        id: labs.id,
        name: labs.name,
        slug: labs.slug,
        timezone: labs.timezone,
      })
      .from(labs)
      .where(eq(labs.id, targetLabId))
      .limit(1);

    const lab = found[0];
    if (!lab) {
      throw new NotFoundError("Lab", targetLabId);
    }

    await tx
      .update(sessions)
      .set({ activeLabId: lab.id })
      .where(eq(sessions.tokenHash, tokenHash));

    return lab;
  });
}

export async function provisionLab(
  pool: Pool,
  scope: LabScope,
  rawInput: unknown,
): Promise<{ id: string; name: string; slug: string; timezone: string }> {
  assertPermission(scope, "labs:provision");
  const parsed = provisionLabInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid Lab details", {
      issues: parsed.error.flatten().fieldErrors,
    });
  }

  const created = await withSystemTransaction(pool, async (tx) => {
    const existing = await tx
      .select({ id: labs.id })
      .from(labs)
      .where(eq(labs.slug, parsed.data.slug))
      .limit(1);
    if (existing[0]) {
      throw new ConflictError(`Lab slug '${parsed.data.slug}' already exists`);
    }

    const inserted = await tx
      .insert(labs)
      .values(parsed.data)
      .returning({
        id: labs.id,
        name: labs.name,
        slug: labs.slug,
        timezone: labs.timezone,
      });

    return inserted[0]!;
  });

  await withLabTransaction(pool, { labId: created.id }, async (tx) => {
    await tx.insert(auditLogs).values({
      labId: created.id,
      actorUserId: scope.actorId,
      actorRole: scope.role,
      action: "lab.provisioned",
      entityType: "lab",
      entityId: created.id,
      metadata: { name: created.name, slug: created.slug },
    });
  });

  return created;
}

export async function findLabBySlug(
  pool: Pool,
  slug: string,
): Promise<{ id: string; name: string; slug: string; timezone: string } | null> {
  return withSystemTransaction(pool, async (tx) => {
    const rows = await tx
      .select({
        id: labs.id,
        name: labs.name,
        slug: labs.slug,
        timezone: labs.timezone,
      })
      .from(labs)
      .where(and(eq(labs.slug, slug), eq(labs.status, "active")))
      .limit(1);
    return rows[0] ?? null;
  });
}
