/**
 * CONTRACT: LabCredentialsStore (see DESIGN.md §7.1, R7)
 *
 * GUARANTEES:
 *   - Encrypts per-Lab Meta WhatsApp and Brevo credentials using AES-256-GCM
 *     (`APP_SECRET`) before storing in `core.lab_credentials` (RLS enforced).
 *   - `getMaskedCredentialStatus` NEVER returns plaintext tokens or API keys.
 *   - `getDecryptedLabCredentials` is server-only and scoped to a single Lab.
 *
 * EXPECTS:
 *   - `APP_SECRET` configured as a 64-char hex string in environment.
 *   - `settings:manage` permission for writes.
 *
 * FAILURE BEHAVIOR:
 *   - Invalid credential schema → `ValidationError`.
 *   - Insufficient role → `ForbiddenError`.
 *
 * DOES NOT:
 *   - Expose plaintext secrets to client UIs or log credentials.
 */

import { and, eq } from "drizzle-orm";
import type { Pool } from "pg";
import { z } from "zod";
import { withLabTransaction } from "@/db/client";
import { auditLogs, labCredentials } from "@/db/schema";
import { decryptSecret, encryptSecret } from "@/shared/crypto";
import { ValidationError } from "@/shared/errors";
import { assertPermission, type LabScope } from "@/shared/scope";

export const metaWhatsappConfigSchema = z.object({
  phoneNumberId: z.string().trim().min(3),
  wabaId: z.string().trim().optional().default(""),
  accessToken: z.string().trim().min(10),
  appSecret: z.string().trim().min(6),
  verifyToken: z.string().trim().min(4),
});

export type MetaWhatsappConfig = z.infer<typeof metaWhatsappConfigSchema>;

export const brevoConfigSchema = z.object({
  apiKey: z.string().trim().min(10),
  senderEmail: z.string().trim().email(),
  senderName: z.string().trim().min(2).max(120),
  inboundWebhookSecret: z.string().trim().min(6),
});

export type BrevoConfig = z.infer<typeof brevoConfigSchema>;

function getAppSecret(): string {
  const secret = process.env.APP_SECRET?.trim();
  if (!secret || secret.length !== 64) {
    throw new Error("APP_SECRET must be a 64-character hex string");
  }
  return secret;
}

export async function saveLabCredentials(
  pool: Pool,
  scope: LabScope,
  provider: "meta_whatsapp" | "brevo",
  rawConfig: unknown,
): Promise<{ provider: "meta_whatsapp" | "brevo"; configured: true }> {
  assertPermission(scope, "settings:manage");

  const schema =
    provider === "meta_whatsapp" ? metaWhatsappConfigSchema : brevoConfigSchema;
  const parsed = schema.safeParse(rawConfig);
  if (!parsed.success) {
    throw new ValidationError(`Invalid ${provider} credentials`, {
      issues: parsed.error.flatten().fieldErrors,
    });
  }

  const encryptedConfig = encryptSecret(
    JSON.stringify(parsed.data),
    getAppSecret(),
  );

  await withLabTransaction(pool, scope, async (tx) => {
    const existing = await tx
      .select({ id: labCredentials.id })
      .from(labCredentials)
      .where(
        and(
          eq(labCredentials.labId, scope.labId),
          eq(labCredentials.provider, provider),
        ),
      )
      .limit(1);

    if (existing[0]) {
      await tx
        .update(labCredentials)
        .set({ encryptedConfig, updatedAt: new Date() })
        .where(
          and(
            eq(labCredentials.id, existing[0].id),
            eq(labCredentials.labId, scope.labId),
          ),
        );
    } else {
      await tx.insert(labCredentials).values({
        labId: scope.labId,
        provider,
        encryptedConfig,
      });
    }

    await tx.insert(auditLogs).values({
      labId: scope.labId,
      actorUserId: scope.actorId,
      actorRole: scope.role,
      action: "identity.credentials.updated",
      entityType: "lab_credential",
      entityId: provider,
      metadata: { provider },
    });
  });

  return { provider, configured: true };
}

export async function getDecryptedLabCredentials<
  T extends "meta_whatsapp" | "brevo",
>(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  provider: T,
): Promise<
  (T extends "meta_whatsapp" ? MetaWhatsappConfig : BrevoConfig) | null
> {
  const row = await withLabTransaction(pool, scope, async (tx) => {
    const found = await tx
      .select({ encryptedConfig: labCredentials.encryptedConfig })
      .from(labCredentials)
      .where(
        and(
          eq(labCredentials.labId, scope.labId),
          eq(labCredentials.provider, provider),
        ),
      )
      .limit(1);
    return found[0] ?? null;
  });

  if (!row) return null;
  const json = decryptSecret(row.encryptedConfig, getAppSecret());
  return JSON.parse(json) as T extends "meta_whatsapp"
    ? MetaWhatsappConfig
    : BrevoConfig;
}

export interface MaskedCredentialStatus {
  metaWhatsapp: {
    configured: boolean;
    phoneNumberId: string | null;
    wabaId: string | null;
  };
  brevo: {
    configured: boolean;
    senderEmail: string | null;
    senderName: string | null;
  };
}

export async function getMaskedCredentialStatus(
  pool: Pool,
  scope: LabScope,
): Promise<MaskedCredentialStatus> {
  assertPermission(scope, "settings:manage");
  const [wa, brevo] = await Promise.all([
    getDecryptedLabCredentials(pool, scope, "meta_whatsapp"),
    getDecryptedLabCredentials(pool, scope, "brevo"),
  ]);

  return {
    metaWhatsapp: {
      configured: Boolean(wa),
      phoneNumberId: wa?.phoneNumberId ?? null,
      wabaId: wa?.wabaId ?? null,
    },
    brevo: {
      configured: Boolean(brevo),
      senderEmail: brevo?.senderEmail ?? null,
      senderName: brevo?.senderName ?? null,
    },
  };
}
