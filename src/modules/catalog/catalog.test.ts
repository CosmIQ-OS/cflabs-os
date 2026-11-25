/**
 * Task 2 Feature & Isolation Verification Suite (`catalog` module)
 *
 * Verifies:
 *   1. Pure domain validation & document chunking (zero mocks, zero DB).
 *   2. Service CRUD with configurable IntakeQuestion[] + RBAC enforcement.
 *   3. Knowledge Base FAQ + document upload + strictly Lab-scoped grounding search.
 */

import "dotenv/config";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDbPool } from "@/db/client";
import {
  createFaqEntry,
  createService,
  deleteKnowledgeEntry,
  deleteService,
  listServices,
  searchLabGrounding,
  updateService,
  uploadKnowledgeDocument,
} from "@/modules/catalog";
import {
  normalizeAndChunkDocument,
  validateDocumentMeta,
} from "@/modules/catalog/domain";
import { ForbiddenError, ValidationError } from "@/shared/errors";
import type { LabScope } from "@/shared/scope";

describe("Task 2: Catalog Domain (Pure Unit Tests)", () => {
  it("validates allowed document extensions and size limits", () => {
    expect(validateDocumentMeta("SOP-2026.pdf", 1024)).toBe(".pdf");
    expect(validateDocumentMeta("faq.md", 500)).toBe(".md");
    expect(validateDocumentMeta("guide.txt", 100)).toBe(".txt");

    expect(() => validateDocumentMeta("malware.exe", 500)).toThrow(ValidationError);
    expect(() => validateDocumentMeta("empty.txt", 0)).toThrow(ValidationError);
    expect(() => validateDocumentMeta("huge.pdf", 6 * 1024 * 1024)).toThrow(
      ValidationError,
    );
  });

  it("normalizes and splits long documents into clean chunks", () => {
    const longDoc = [
      "Paragraph one about FSSAI spice testing standards.".repeat(20),
      "Paragraph two about EU aflatoxin MRL thresholds.".repeat(20),
    ].join("\n\n");

    const chunks = normalizeAndChunkDocument(longDoc, 600);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks.every((c) => c.length <= 600)).toBe(true);
  });
});

describe("Task 2: Catalog & Knowledge Base Integration (Real Neon Postgres)", () => {
  const migratorUrl = process.env.DATABASE_MIGRATOR_URL;
  const appUrl = process.env.DATABASE_URL;
  if (!migratorUrl || !appUrl) {
    throw new Error("DATABASE_MIGRATOR_URL and DATABASE_URL are required");
  }

  let migratorPool: Pool;
  let appPool: Pool;
  let labAScope: LabScope;
  let labASalesScope: LabScope;
  let labBScope: LabScope;
  const createdServiceIds: string[] = [];
  const createdKbIds: string[] = [];

  beforeAll(async () => {
    migratorPool = new Pool({ connectionString: migratorUrl });
    appPool = createDbPool(appUrl);

    const labsRes = await migratorPool.query<{ id: string; slug: string }>(
      "SELECT id, slug FROM core.labs WHERE slug IN ('malabar-spice-labs', 'kochi-marine-lab')",
    );
    const malabar = labsRes.rows.find((r) => r.slug === "malabar-spice-labs")!;
    const kochi = labsRes.rows.find((r) => r.slug === "kochi-marine-lab")!;

    const adminRes = await migratorPool.query<{ id: string }>(
      "SELECT id FROM core.users WHERE email = 'admin@malabarlabs.in' LIMIT 1",
    );
    const salesRes = await migratorPool.query<{ id: string }>(
      "SELECT id FROM core.users WHERE email = 'sales@malabarlabs.in' LIMIT 1",
    );

    labAScope = {
      labId: malabar.id,
      actorId: adminRes.rows[0]!.id,
      role: "lab_admin",
    };
    labASalesScope = {
      labId: malabar.id,
      actorId: salesRes.rows[0]!.id,
      role: "sales",
    };
    labBScope = {
      labId: kochi.id,
      actorId: adminRes.rows[0]!.id,
      role: "cosmiq_operator",
    };
  });

  afterAll(async () => {
    for (const id of createdServiceIds) {
      await deleteService(appPool, labAScope, id).catch(() => {});
    }
    for (const id of createdKbIds) {
      await deleteKnowledgeEntry(appPool, labAScope, id).catch(() => {});
    }
    await appPool.end();
    await migratorPool.end();
  });

  it("allows Lab Admin to CRUD Services with IntakeQuestions and blocks Sales writes", async () => {
    // Sales cannot write Services
    await expect(
      createService(appPool, labASalesScope, {
        name: "Unauthorized Service",
      }),
    ).rejects.toThrow(ForbiddenError);

    const created = await createService(appPool, labAScope, {
      name: "Honey Purity & NMR Testing",
      category: "Bee Products",
      description: "Detects C3/C4 sugar syrup adulteration and HMF levels.",
      acceptedSampleTypes: "Raw honey, processed honey",
      sampleQuantity: "300g glass jar",
      standards: "FSSAI Honey Standard",
      turnaroundTime: "5 working days",
      intakeQuestions: [
        {
          key: "honey_origin",
          label: "Floral source or region of origin",
          required: true,
          fieldType: "text",
        },
        {
          key: "sample_count",
          label: "Number of jars",
          required: true,
          fieldType: "number",
        },
      ],
    });
    createdServiceIds.push(created.id);

    expect(created.intakeQuestions).toHaveLength(2);

    const updated = await updateService(appPool, labAScope, created.id, {
      name: "Honey Purity & NMR Testing",
      category: "Bee Products",
      description: "Updated NMR adulteration testing.",
      acceptedSampleTypes: "Raw honey",
      sampleQuantity: "350g",
      standards: "FSSAI + Export",
      turnaroundTime: "4 working days",
      intakeQuestions: created.intakeQuestions,
      active: true,
    });
    expect(updated.turnaroundTime).toBe("4 working days");

    const labAList = await listServices(appPool, labAScope);
    expect(labAList.some((s) => s.id === created.id)).toBe(true);

    // Lab B cannot see Lab A's Service (RLS isolation)
    const labBList = await listServices(appPool, labBScope);
    expect(labBList.some((s) => s.id === created.id)).toBe(false);
  });

  it("ingests FAQs + Markdown documents and enforces strict Lab-scoped grounding search", async () => {
    const uniqueToken = `zxqmycotoxin${Date.now()}`;
    const faq = await createFaqEntry(appPool, labAScope, {
      title: `Mycotoxin Protocol ${uniqueToken}`,
      content: `Our LC-MS/MS laboratory detects ${uniqueToken} down to 0.5 ppb for EU spice exports.`,
    });
    createdKbIds.push(faq.id);

    const docEntries = await uploadKnowledgeDocument(appPool, labAScope, {
      filename: "sample-sop.md",
      title: `Sample Handling SOP ${uniqueToken}`,
      buffer: Buffer.from(
        `# Cold Chain SOP\n\nAll ${uniqueToken} reference specimens must remain sealed at 4C.`,
        "utf8",
      ),
    });
    for (const entry of docEntries) {
      createdKbIds.push(entry.id);
    }
    expect(docEntries).toHaveLength(1);

    // Lab A retrieves both FAQ and uploaded doc
    const labAResult = await searchLabGrounding(appPool, labAScope, uniqueToken);
    expect(labAResult.knowledge.length).toBeGreaterThanOrEqual(2);

    // Lab B retrieves ZERO entries for Lab A's unique token (RLS)
    const labBResult = await searchLabGrounding(appPool, labBScope, uniqueToken);
    expect(labBResult.knowledge).toHaveLength(0);
    expect(labBResult.services).toHaveLength(0);
  });
});
