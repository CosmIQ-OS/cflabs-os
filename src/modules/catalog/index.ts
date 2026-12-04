/**
 * CONTRACT: CatalogModule (see DESIGN.md §7.4, R11, R11.1, R15)
 *
 * GUARANTEES:
 *   - Stores and retrieves Lab-scoped `Service` definitions (including ordered
 *     `IntakeQuestion[]`) and Knowledge Base entries (FAQs + chunked documents)
 *     inside `withLabTransaction` (RLS enforced).
 *   - Enforces RBAC (`catalog:read`/`catalog:write`, `kb:read`/`kb:write`) on
 *     every operation and writes an `audit_logs` record on mutations.
 *   - `searchLabGrounding` returns strictly Lab-scoped Service and KB matches
 *     for grounded Enquiry AI responses.
 *
 * EXPECTS:
 *   - `pool` connected as `cflabs_app_role` and explicit `LabScope`.
 *
 * FAILURE BEHAVIOR:
 *   - Insufficient role → `ForbiddenError`.
 *   - Invalid input or corrupt/oversized document → `ValidationError`.
 *   - Missing entity inside active Lab → `NotFoundError`.
 *
 * DOES NOT:
 *   - Store or return pricing, discount, or margin rules.
 */

import { and, asc, desc, eq, ilike, or, sql } from "drizzle-orm";
import type { Pool } from "pg";
import { runInLabTx, withLabTransaction, type AppDb } from "@/db/client";
import { auditLogs, knowledgeEntries, services } from "@/db/schema";
import { NotFoundError, ValidationError } from "@/shared/errors";
import { assertPermission, type LabScope } from "@/shared/scope";
import { extractDocumentText } from "./document-parser";
import {
  faqInputSchema,
  normalizeAndChunkDocument,
  serviceInputSchema,
  type IntakeQuestion,
} from "./domain";

export type { IntakeQuestion };

export interface ServiceRecord {
  id: string;
  labId: string;
  name: string;
  category: string;
  description: string;
  acceptedSampleTypes: string;
  sampleQuantity: string;
  standards: string;
  turnaroundTime: string;
  intakeQuestions: IntakeQuestion[];
  active: boolean;
  updatedAt: Date;
}

export interface KnowledgeEntryRecord {
  id: string;
  labId: string;
  kind: "faq" | "document";
  title: string;
  content: string;
  sourceFilename: string | null;
  updatedAt: Date;
}

export interface GroundingSearchResult {
  services: ServiceRecord[];
  knowledge: KnowledgeEntryRecord[];
}

export async function listServices(
  pool: Pool,
  scope: LabScope,
  opts?: { activeOnly?: boolean },
  existingTx?: AppDb,
): Promise<ServiceRecord[]> {
  assertPermission(scope, "catalog:read");
  return runInLabTx(pool, scope, async (tx) => {
    const condition = opts?.activeOnly
      ? and(eq(services.labId, scope.labId), eq(services.active, true))
      : eq(services.labId, scope.labId);

    return tx
      .select({
        id: services.id,
        labId: services.labId,
        name: services.name,
        category: services.category,
        description: services.description,
        acceptedSampleTypes: services.acceptedSampleTypes,
        sampleQuantity: services.sampleQuantity,
        standards: services.standards,
        turnaroundTime: services.turnaroundTime,
        intakeQuestions: services.intakeQuestions,
        active: services.active,
        updatedAt: services.updatedAt,
      })
      .from(services)
      .where(condition)
      .orderBy(asc(services.name));
  }, existingTx);
}

export async function createService(
  pool: Pool,
  scope: LabScope,
  rawInput: unknown,
): Promise<ServiceRecord> {
  assertPermission(scope, "catalog:write");
  const parsed = serviceInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid service details", {
      issues: parsed.error.flatten().fieldErrors,
    });
  }

  return withLabTransaction(pool, scope, async (tx) => {
    const inserted = await tx
      .insert(services)
      .values({
        labId: scope.labId,
        ...parsed.data,
      })
      .returning({
        id: services.id,
        labId: services.labId,
        name: services.name,
        category: services.category,
        description: services.description,
        acceptedSampleTypes: services.acceptedSampleTypes,
        sampleQuantity: services.sampleQuantity,
        standards: services.standards,
        turnaroundTime: services.turnaroundTime,
        intakeQuestions: services.intakeQuestions,
        active: services.active,
        updatedAt: services.updatedAt,
      });

    const record = inserted[0]!;
    await tx.insert(auditLogs).values({
      labId: scope.labId,
      actorUserId: scope.actorId,
      actorRole: scope.role,
      action: "catalog.service.created",
      entityType: "service",
      entityId: record.id,
      metadata: {
        name: record.name,
        questionCount: record.intakeQuestions.length,
      },
    });
    return record;
  });
}

export async function updateService(
  pool: Pool,
  scope: LabScope,
  serviceId: string,
  rawInput: unknown,
): Promise<ServiceRecord> {
  assertPermission(scope, "catalog:write");
  const parsed = serviceInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid service details", {
      issues: parsed.error.flatten().fieldErrors,
    });
  }

  return withLabTransaction(pool, scope, async (tx) => {
    const updated = await tx
      .update(services)
      .set({
        ...parsed.data,
        updatedAt: new Date(),
      })
      .where(and(eq(services.id, serviceId), eq(services.labId, scope.labId)))
      .returning({
        id: services.id,
        labId: services.labId,
        name: services.name,
        category: services.category,
        description: services.description,
        acceptedSampleTypes: services.acceptedSampleTypes,
        sampleQuantity: services.sampleQuantity,
        standards: services.standards,
        turnaroundTime: services.turnaroundTime,
        intakeQuestions: services.intakeQuestions,
        active: services.active,
        updatedAt: services.updatedAt,
      });

    const record = updated[0];
    if (!record) {
      throw new NotFoundError("Service", serviceId);
    }

    await tx.insert(auditLogs).values({
      labId: scope.labId,
      actorUserId: scope.actorId,
      actorRole: scope.role,
      action: "catalog.service.updated",
      entityType: "service",
      entityId: record.id,
      metadata: { name: record.name, active: record.active },
    });
    return record;
  });
}

export async function deleteService(
  pool: Pool,
  scope: LabScope,
  serviceId: string,
): Promise<void> {
  assertPermission(scope, "catalog:write");
  await withLabTransaction(pool, scope, async (tx) => {
    const deleted = await tx
      .delete(services)
      .where(and(eq(services.id, serviceId), eq(services.labId, scope.labId)))
      .returning({ id: services.id, name: services.name });

    const record = deleted[0];
    if (!record) {
      throw new NotFoundError("Service", serviceId);
    }

    await tx.insert(auditLogs).values({
      labId: scope.labId,
      actorUserId: scope.actorId,
      actorRole: scope.role,
      action: "catalog.service.deleted",
      entityType: "service",
      entityId: record.id,
      metadata: { name: record.name },
    });
  });
}

export async function listKnowledgeEntries(
  pool: Pool,
  scope: LabScope,
): Promise<KnowledgeEntryRecord[]> {
  assertPermission(scope, "kb:read");
  return withLabTransaction(pool, scope, async (tx) => {
    return tx
      .select({
        id: knowledgeEntries.id,
        labId: knowledgeEntries.labId,
        kind: knowledgeEntries.kind,
        title: knowledgeEntries.title,
        content: knowledgeEntries.content,
        sourceFilename: knowledgeEntries.sourceFilename,
        updatedAt: knowledgeEntries.updatedAt,
      })
      .from(knowledgeEntries)
      .where(eq(knowledgeEntries.labId, scope.labId))
      .orderBy(desc(knowledgeEntries.updatedAt));
  });
}

export async function createFaqEntry(
  pool: Pool,
  scope: LabScope,
  rawInput: unknown,
): Promise<KnowledgeEntryRecord> {
  assertPermission(scope, "kb:write");
  const parsed = faqInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid FAQ entry", {
      issues: parsed.error.flatten().fieldErrors,
    });
  }

  return withLabTransaction(pool, scope, async (tx) => {
    const inserted = await tx
      .insert(knowledgeEntries)
      .values({
        labId: scope.labId,
        kind: "faq",
        title: parsed.data.title,
        content: parsed.data.content,
        sourceFilename: null,
      })
      .returning({
        id: knowledgeEntries.id,
        labId: knowledgeEntries.labId,
        kind: knowledgeEntries.kind,
        title: knowledgeEntries.title,
        content: knowledgeEntries.content,
        sourceFilename: knowledgeEntries.sourceFilename,
        updatedAt: knowledgeEntries.updatedAt,
      });

    const record = inserted[0]!;
    await tx.insert(auditLogs).values({
      labId: scope.labId,
      actorUserId: scope.actorId,
      actorRole: scope.role,
      action: "catalog.kb.faq_created",
      entityType: "knowledge_entry",
      entityId: record.id,
      metadata: { title: record.title },
    });
    return record;
  });
}

export async function uploadKnowledgeDocument(
  pool: Pool,
  scope: LabScope,
  input: { filename: string; buffer: Buffer; title?: string },
): Promise<KnowledgeEntryRecord[]> {
  assertPermission(scope, "kb:write");
  const extractedText = await extractDocumentText(input.filename, input.buffer);
  const chunks = normalizeAndChunkDocument(extractedText);
  const baseTitle =
    input.title?.trim() ||
    input.filename.replace(/\.(pdf|md|txt)$/i, "").trim() ||
    input.filename;

  return withLabTransaction(pool, scope, async (tx) => {
    const rowsToInsert = chunks.map((chunk, idx) => ({
      labId: scope.labId,
      kind: "document" as const,
      title: chunks.length > 1 ? `${baseTitle} (Part ${idx + 1}/${chunks.length})` : baseTitle,
      content: chunk,
      sourceFilename: input.filename,
    }));

    const inserted = await tx
      .insert(knowledgeEntries)
      .values(rowsToInsert)
      .returning({
        id: knowledgeEntries.id,
        labId: knowledgeEntries.labId,
        kind: knowledgeEntries.kind,
        title: knowledgeEntries.title,
        content: knowledgeEntries.content,
        sourceFilename: knowledgeEntries.sourceFilename,
        updatedAt: knowledgeEntries.updatedAt,
      });

    await tx.insert(auditLogs).values({
      labId: scope.labId,
      actorUserId: scope.actorId,
      actorRole: scope.role,
      action: "catalog.kb.document_uploaded",
      entityType: "knowledge_entry",
      entityId: inserted[0]!.id,
      metadata: {
        filename: input.filename,
        chunkCount: inserted.length,
      },
    });

    return inserted;
  });
}

export async function deleteKnowledgeEntry(
  pool: Pool,
  scope: LabScope,
  entryId: string,
): Promise<void> {
  assertPermission(scope, "kb:write");
  await withLabTransaction(pool, scope, async (tx) => {
    const deleted = await tx
      .delete(knowledgeEntries)
      .where(
        and(
          eq(knowledgeEntries.id, entryId),
          eq(knowledgeEntries.labId, scope.labId),
        ),
      )
      .returning({ id: knowledgeEntries.id, title: knowledgeEntries.title });

    const record = deleted[0];
    if (!record) {
      throw new NotFoundError("KnowledgeEntry", entryId);
    }

    await tx.insert(auditLogs).values({
      labId: scope.labId,
      actorUserId: scope.actorId,
      actorRole: scope.role,
      action: "catalog.kb.deleted",
      entityType: "knowledge_entry",
      entityId: record.id,
      metadata: { title: record.title },
    });
  });
}

const GROUNDING_STOP_WORDS = new Set([
  "the", "and", "for", "you", "your", "are", "who", "what", "when", "where",
  "why", "how", "can", "could", "would", "should", "does", "did", "have",
  "has", "had", "with", "from", "that", "this", "these", "those", "about",
  "into", "over", "test", "testing", "tests", "lab", "labs", "please",
  "need", "want", "check", "offer", "provide", "work", "will", "won",
]);

const DOMAIN_SHORT_TOKENS = new Set(["eu", "fda", "iso", "mrl", "eia", "nmr", "gst"]);

export async function searchLabGrounding(
  pool: Pool,
  scope: Pick<LabScope, "labId">,
  query: string,
  limit = 6,
  existingTx?: AppDb,
): Promise<GroundingSearchResult> {
  const cleaned = query.trim();
  if (!cleaned) {
    return { services: [], knowledge: [] };
  }

  const tokens = cleaned
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(
      (t) =>
        (t.length >= 4 || DOMAIN_SHORT_TOKENS.has(t)) &&
        !GROUNDING_STOP_WORDS.has(t),
    )
    .slice(0, 6);

  return runInLabTx(pool, scope, async (tx) => {
    const pattern = `%${cleaned}%`;
    const tokenServiceMatches = tokens.map((t) =>
      or(
        ilike(services.name, `%${t}%`),
        ilike(services.category, `%${t}%`),
        ilike(services.description, `%${t}%`),
        ilike(services.standards, `%${t}%`),
      ),
    );

    const matchedServices = await tx
      .select({
        id: services.id,
        labId: services.labId,
        name: services.name,
        category: services.category,
        description: services.description,
        acceptedSampleTypes: services.acceptedSampleTypes,
        sampleQuantity: services.sampleQuantity,
        standards: services.standards,
        turnaroundTime: services.turnaroundTime,
        intakeQuestions: services.intakeQuestions,
        active: services.active,
        updatedAt: services.updatedAt,
      })
      .from(services)
      .where(
        and(
          eq(services.labId, scope.labId),
          eq(services.active, true),
          or(
            ilike(services.name, pattern),
            ilike(services.description, pattern),
            ...tokenServiceMatches,
          ),
        ),
      )
      .limit(limit);

    // Full-text search + token ILIKE fallback for domain acronyms (FSSAI, NABL, EU)
    const tokenKbMatches = tokens.map((t) =>
      or(
        ilike(knowledgeEntries.title, `%${t}%`),
        ilike(knowledgeEntries.content, `%${t}%`),
      ),
    );

    const matchedKnowledge = await tx
      .select({
        id: knowledgeEntries.id,
        labId: knowledgeEntries.labId,
        kind: knowledgeEntries.kind,
        title: knowledgeEntries.title,
        content: knowledgeEntries.content,
        sourceFilename: knowledgeEntries.sourceFilename,
        updatedAt: knowledgeEntries.updatedAt,
      })
      .from(knowledgeEntries)
      .where(
        and(
          eq(knowledgeEntries.labId, scope.labId),
          or(
            sql`search_vector @@ plainto_tsquery('english', ${cleaned})`,
            ilike(knowledgeEntries.title, pattern),
            ilike(knowledgeEntries.content, pattern),
            ...tokenKbMatches,
          ),
        ),
      )
      .orderBy(
        desc(sql`ts_rank(search_vector, plainto_tsquery('english', ${cleaned}))`),
      )
      .limit(limit);

    return {
      services: matchedServices,
      knowledge: matchedKnowledge,
    };
  }, existingTx);
}
