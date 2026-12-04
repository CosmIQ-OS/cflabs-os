/**
 * CONTRACT: SyncModule (see DESIGN.md §7.8, R23-R25, R28)
 *
 * GUARANTEES:
 *   - Ingests Customers/Contacts or Services through any `DataSourceReader`.
 *   - Reconciles updates by `(labId, sourceId)` without duplicating records.
 *   - Commits valid rows while recording invalid rows in `sync_runs.row_errors`
 *     (partial-success import, R28).
 *   - NEVER overwrites an existing Contact's `opted_out` consent flag.
 *
 * EXPECTS:
 *   - `pool` connected as `cflabs_app_role`, `LabScope` with `sync:run` permission.
 *
 * DOES NOT:
 *   - Write back to any external AWS database or S3 bucket.
 */

import { and, desc, eq } from "drizzle-orm";
import type { Pool } from "pg";
import { withLabTransaction } from "@/db/client";
import {
  auditLogs,
  contacts,
  customers,
  services,
  syncRuns,
  type ConsentState,
  type SyncRowError,
  type SyncRunStatus,
  type SyncSourceKind,
  type SyncTargetEntity,
} from "@/db/schema";
import { normalizeGstin } from "@/modules/onboarding/domain";
import { assertPermission, type LabScope } from "@/shared/scope";
import {
  reconcileCustomerRows,
  reconcileServiceRows,
  type DataSourceReader,
} from "./domain";

export interface SyncRunRecord {
  id: string;
  labId: string;
  sourceKind: SyncSourceKind;
  targetEntity: SyncTargetEntity;
  status: SyncRunStatus;
  importedCount: number;
  updatedCount: number;
  failedCount: number;
  rowErrors: SyncRowError[];
  startedAt: Date;
  finishedAt: Date | null;
}

export async function runDataSync(
  pool: Pool,
  scope: LabScope,
  input: {
    sourceKind: SyncSourceKind;
    targetEntity: SyncTargetEntity;
    reader: DataSourceReader;
    defaultConsent?: ConsentState;
  },
): Promise<SyncRunRecord> {
  assertPermission(scope, "sync:run");

  const startedAt = new Date();
  let importedCount = 0;
  let updatedCount = 0;
  let rowErrors: SyncRowError[] = [];
  let status: SyncRunStatus = "completed";

  try {
    const rawRows = await input.reader.readRows();

    if (input.targetEntity === "customers") {
      const reconciled = reconcileCustomerRows(
        rawRows,
        input.defaultConsent ?? "unknown",
      );
      rowErrors = reconciled.errors;

      for (const row of reconciled.valid) {
        try {
          const outcome = await withLabTransaction(pool, scope, async (tx) => {
            const existingCust = row.sourceId
              ? await tx
                  .select()
                  .from(customers)
                  .where(
                    and(
                      eq(customers.labId, scope.labId),
                      eq(customers.sourceId, row.sourceId),
                    ),
                  )
                  .limit(1)
              : [];

            let customerId: string;
            let wasUpdate = false;

            const normalizedGstin = row.gstinText?.trim()
              ? normalizeGstin(row.gstinText)
              : null;

            if (existingCust[0]) {
              customerId = existingCust[0].id;
              wasUpdate = true;
              await tx
                .update(customers)
                .set({
                  companyName: row.companyName,
                  gstinText: normalizedGstin ?? existingCust[0].gstinText,
                  tags: row.tags.length > 0 ? row.tags : existingCust[0].tags,
                  status: "confirmed",
                  awaitingStaffReview: false,
                  updatedAt: new Date(),
                })
                .where(
                  and(
                    eq(customers.id, customerId),
                    eq(customers.labId, scope.labId),
                  ),
                );
            } else {
              const inserted = await tx
                .insert(customers)
                .values({
                  labId: scope.labId,
                  sourceId: row.sourceId,
                  companyName: row.companyName,
                  gstinText: normalizedGstin,
                  status: "confirmed",
                  awaitingStaffReview: false,
                  tags: row.tags,
                })
                .returning({ id: customers.id });
              customerId = inserted[0]!.id;
            }

            // Upsert primary Contact while strictly preserving `opted_out` consent
            const existingContact = await tx
              .select()
              .from(contacts)
              .where(
                and(
                  eq(contacts.labId, scope.labId),
                  eq(contacts.customerId, customerId),
                ),
              )
              .limit(1);

            const now = new Date();
            if (existingContact[0]) {
              const prev = existingContact[0];
              const nextWaConsent: ConsentState =
                prev.whatsappConsent === "opted_out"
                  ? "opted_out"
                  : row.requestedConsent;
              const nextEmailConsent: ConsentState =
                prev.emailConsent === "opted_out"
                  ? "opted_out"
                  : row.requestedConsent;

              await tx
                .update(contacts)
                .set({
                  name: row.contactName,
                  phoneE164: row.phoneE164 ?? prev.phoneE164,
                  email: row.email ?? prev.email,
                  whatsappConsent: nextWaConsent,
                  whatsappConsentAt:
                    nextWaConsent !== prev.whatsappConsent
                      ? now
                      : prev.whatsappConsentAt,
                  emailConsent: nextEmailConsent,
                  emailConsentAt:
                    nextEmailConsent !== prev.emailConsent
                      ? now
                      : prev.emailConsentAt,
                  updatedAt: now,
                })
                .where(
                  and(
                    eq(contacts.id, prev.id),
                    eq(contacts.labId, scope.labId),
                  ),
                );
            } else {
              await tx.insert(contacts).values({
                labId: scope.labId,
                customerId,
                sourceId: row.sourceId ? `${row.sourceId}-primary` : null,
                name: row.contactName,
                phoneE164: row.phoneE164,
                email: row.email,
                whatsappConsent: row.requestedConsent,
                whatsappConsentAt:
                  row.requestedConsent !== "unknown" ? now : null,
                emailConsent: row.requestedConsent,
                emailConsentAt: row.requestedConsent !== "unknown" ? now : null,
              });
            }

            return wasUpdate ? "updated" : "imported";
          });

          if (outcome === "updated") updatedCount++;
          else importedCount++;
        } catch (err) {
          rowErrors.push({
            rowNumber: row.rowNumber,
            message: err instanceof Error ? err.message : "Database write failed",
          });
        }
      }
    } else {
      const reconciled = reconcileServiceRows(rawRows);
      rowErrors = reconciled.errors;

      for (const row of reconciled.valid) {
        try {
          const outcome = await withLabTransaction(pool, scope, async (tx) => {
            const existingSvc = row.sourceId
              ? await tx
                  .select()
                  .from(services)
                  .where(
                    and(
                      eq(services.labId, scope.labId),
                      eq(services.sourceId, row.sourceId),
                    ),
                  )
                  .limit(1)
              : [];

            if (existingSvc[0]) {
              await tx
                .update(services)
                .set({
                  name: row.name,
                  category: row.category,
                  description: row.description,
                  acceptedSampleTypes: row.acceptedSampleTypes,
                  sampleQuantity: row.sampleQuantity,
                  standards: row.standards,
                  turnaroundTime: row.turnaroundTime,
                  updatedAt: new Date(),
                })
                .where(
                  and(
                    eq(services.id, existingSvc[0].id),
                    eq(services.labId, scope.labId),
                  ),
                );
              return "updated";
            }

            await tx.insert(services).values({
              labId: scope.labId,
              sourceId: row.sourceId,
              name: row.name,
              category: row.category,
              description: row.description,
              acceptedSampleTypes: row.acceptedSampleTypes,
              sampleQuantity: row.sampleQuantity,
              standards: row.standards,
              turnaroundTime: row.turnaroundTime,
            });
            return "imported";
          });

          if (outcome === "updated") updatedCount++;
          else importedCount++;
        } catch (err) {
          rowErrors.push({
            rowNumber: row.rowNumber,
            message: err instanceof Error ? err.message : "Database write failed",
          });
        }
      }
    }

    status = rowErrors.length > 0 ? "completed_with_errors" : "completed";
  } catch (err) {
    status = "failed";
    rowErrors.push({
      rowNumber: 0,
      message: err instanceof Error ? err.message : "Sync source failed",
    });
  }

  const finishedAt = new Date();
  return withLabTransaction(pool, scope, async (tx) => {
    const inserted = await tx
      .insert(syncRuns)
      .values({
        labId: scope.labId,
        sourceKind: input.sourceKind,
        targetEntity: input.targetEntity,
        status,
        importedCount,
        updatedCount,
        failedCount: rowErrors.length,
        rowErrors,
        startedBy: scope.actorId,
        startedAt,
        finishedAt,
      })
      .returning();

    const run = inserted[0]!;
    await tx.insert(auditLogs).values({
      labId: scope.labId,
      actorUserId: scope.actorId,
      actorRole: scope.role,
      action: "sync.run.finished",
      entityType: "sync_run",
      entityId: run.id,
      metadata: {
        sourceKind: input.sourceKind,
        targetEntity: input.targetEntity,
        status,
        importedCount,
        updatedCount,
        failedCount: rowErrors.length,
      },
    });
    return run;
  });
}

export async function listSyncRuns(
  pool: Pool,
  scope: LabScope,
): Promise<SyncRunRecord[]> {
  assertPermission(scope, "sync:run");
  return withLabTransaction(pool, scope, async (tx) => {
    return tx
      .select()
      .from(syncRuns)
      .where(eq(syncRuns.labId, scope.labId))
      .orderBy(desc(syncRuns.startedAt))
      .limit(25);
  });
}
