/**
 * CONTRACT: DemoLabSeeder (see Plan Task 1)
 *
 * GUARANTEES:
 *   - Idempotently seeds two Kerala food-testing Labs and demo users for all
 *     four RBAC roles (`cosmiq_operator`, `lab_admin`, `sales`, `marketing`).
 *
 * EXPECTS:
 *   - Migrations have been applied and `DATABASE_MIGRATOR_URL` is configured.
 *
 * DOES NOT:
 *   - Delete existing production records or overwrite existing user passwords.
 */

import "dotenv/config";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
import { hashPassword } from "@/shared/crypto";

async function seed(): Promise<void> {
  const url = process.env.DATABASE_MIGRATOR_URL;
  if (!url) {
    throw new Error("DATABASE_MIGRATOR_URL is required for seeding");
  }

  const pool = new Pool({ connectionString: url });
  const db = drizzle(pool, { schema });

  try {
    const demoLabs = [
      {
        name: "Malabar Spice Analytical Labs",
        slug: "malabar-spice-labs",
        timezone: "Asia/Kolkata",
      },
      {
        name: "Kochi Marine Food Testing Lab",
        slug: "kochi-marine-lab",
        timezone: "Asia/Kolkata",
      },
    ] as const;

    const labBySlug = new Map<string, string>();
    for (const item of demoLabs) {
      const existing = await db
        .select()
        .from(schema.labs)
        .where(eq(schema.labs.slug, item.slug))
        .limit(1);

      if (existing[0]) {
        labBySlug.set(item.slug, existing[0].id);
      } else {
        const inserted = await db
          .insert(schema.labs)
          .values(item)
          .returning({ id: schema.labs.id });
        labBySlug.set(item.slug, inserted[0]!.id);
      }
    }

    const malabarId = labBySlug.get("malabar-spice-labs")!;
    const demoUsers = [
      {
        email: "operator@cosmiq.os",
        name: "CosmIQ Operator",
        role: "cosmiq_operator" as const,
        labId: null,
      },
      {
        email: "admin@malabarlabs.in",
        name: "Ananya Nair (Lab Admin)",
        role: "lab_admin" as const,
        labId: malabarId,
      },
      {
        email: "sales@malabarlabs.in",
        name: "Arjun Menon (Sales)",
        role: "sales" as const,
        labId: malabarId,
      },
      {
        email: "marketing@malabarlabs.in",
        name: "Meera Thomas (Marketing)",
        role: "marketing" as const,
        labId: malabarId,
      },
    ];

    const defaultPasswordHash = hashPassword("demo12345");
    for (const user of demoUsers) {
      await db
        .insert(schema.users)
        .values({
          ...user,
          passwordHash: defaultPasswordHash,
        })
        .onConflictDoNothing({ target: schema.users.email });
    }

    // Seed realistic Malabar Spice Analytical Labs Services & Knowledge Base
    const existingServices = await db
      .select({ name: schema.services.name })
      .from(schema.services)
      .where(eq(schema.services.labId, malabarId));
    const existingServiceNames = new Set(existingServices.map((s) => s.name));

    const demoServices = [
      {
        labId: malabarId,
        sourceId: "svc-spice-testing",
        name: "Spice Testing",
        category: "Spices & Condiments",
        description:
          "Comprehensive chemical, contaminant, and microbiology analysis for whole and ground spices including pepper, cardamom, turmeric, and chilli.",
        acceptedSampleTypes: "Whole spices, ground spice powders, oleoresins, spice blends",
        sampleQuantity: "Minimum 250g per sample in sealed food-grade pouches",
        standards: "FSSAI, Spices Board India, EU MRL, US FDA, ASTA",
        turnaroundTime: "3 to 5 working days (standard)",
        intakeQuestions: [
          {
            key: "product_type",
            label: "Spice or product type and brand/batch details",
            required: true,
            fieldType: "text" as const,
          },
          {
            key: "tests_required",
            label: "Tests required (e.g., pesticide residue, aflatoxin, heavy metals, microbiology, adulteration)",
            required: true,
            fieldType: "text" as const,
          },
          {
            key: "sample_count",
            label: "Number of samples",
            required: true,
            fieldType: "number" as const,
          },
          {
            key: "sample_quantity",
            label: "Quantity available per sample",
            required: true,
            fieldType: "text" as const,
          },
          {
            key: "target_standard",
            label: "Target regulatory standard or export market (FSSAI, EU, US FDA, etc.)",
            required: true,
            fieldType: "text" as const,
          },
          {
            key: "urgency",
            label: "Required turnaround and preferred sample submission date",
            required: false,
            fieldType: "text" as const,
          },
        ],
        active: true,
      },
      {
        labId: malabarId,
        sourceId: "svc-marine-microbiology",
        name: "Seafood & Marine Microbiology Testing",
        category: "Seafood & Export",
        description:
          "Export-grade microbiology, antibiotic residue, and heavy metal testing for frozen shrimp, fish fillets, and processed marine products.",
        acceptedSampleTypes: "Frozen shrimp, chilled fish, dried seafood, breaded marine products",
        sampleQuantity: "Minimum 500g kept frozen or chilled in insulated boxes",
        standards: "MPEDA, EIA, EU Export, US FDA, FSSAI",
        turnaroundTime: "4 to 6 working days",
        intakeQuestions: [
          {
            key: "seafood_type",
            label: "Seafood species and processing form (raw, cooked, frozen)",
            required: true,
            fieldType: "text" as const,
          },
          {
            key: "tests_required",
            label: "Parameters needed (Salmonella, Vibrio, Listeria, antibiotics, heavy metals)",
            required: true,
            fieldType: "text" as const,
          },
          {
            key: "sample_count",
            label: "Number of batches/samples",
            required: true,
            fieldType: "number" as const,
          },
          {
            key: "destination_country",
            label: "Destination country / export compliance requirement",
            required: true,
            fieldType: "text" as const,
          },
        ],
        active: true,
      },
    ];

    for (const svc of demoServices) {
      if (!existingServiceNames.has(svc.name)) {
        await db.insert(schema.services).values(svc);
      }
    }

    const existingKb = await db
      .select({ title: schema.knowledgeEntries.title })
      .from(schema.knowledgeEntries)
      .where(eq(schema.knowledgeEntries.labId, malabarId));
    const existingKbTitles = new Set(existingKb.map((k) => k.title));

    const demoFaqs = [
      {
        labId: malabarId,
        kind: "faq" as const,
        title: "NABL Accreditation & FSSAI Recognition",
        content:
          "Malabar Spice Analytical Labs is ISO/IEC 17025:2017 accredited by NABL and notified by FSSAI and Spices Board India for chemical and microbiological food testing.",
      },
      {
        labId: malabarId,
        kind: "faq" as const,
        title: "Sample Submission & Packaging Guidelines",
        content:
          "Dry spice samples must be at least 250g in airtight, tamper-evident pouches labeled with batch code and product name. Frozen seafood samples must arrive below -18°C in insulated gel-pack boxes. We accept walk-in and courier deliveries Monday through Saturday, 9:00 AM to 6:00 PM IST at our Kochi laboratory.",
      },
      {
        labId: malabarId,
        kind: "faq" as const,
        title: "Standard Turnaround Time & Report Format",
        content:
          "Standard testing turnaround is 3 to 5 working days for spices and 4 to 6 working days for marine microbiology from sample receipt. Signed NABL-accredited digital PDF reports are issued upon completion.",
      },
      {
        labId: malabarId,
        kind: "faq" as const,
        title: "Export Compliance Certificates (EU / US FDA / FSSAI)",
        content:
          "We test against EU MRL pesticide and aflatoxin limits, US FDA ASTA cleanliness and microbiology limits, and FSSAI domestic standards. Please specify your destination country during intake so the right testing panel is selected.",
      },
    ];

    for (const faq of demoFaqs) {
      if (!existingKbTitles.has(faq.title)) {
        await db.insert(schema.knowledgeEntries).values(faq);
      }
    }

    // Seed demo Customers/Contacts (opted-in & opted-out) + Marketing Templates for Malabar
    const existingCustomers = await db
      .select({ sourceId: schema.customers.sourceId })
      .from(schema.customers)
      .where(eq(schema.customers.labId, malabarId));
    const existingSourceIds = new Set(existingCustomers.map((c) => c.sourceId));

    const demoClients = [
      {
        sourceId: "cust-kerala-spices",
        companyName: "Cochin Heritage Spices Pvt Ltd",
        gstinText: "32AABCC1234F1Z5",
        tags: ["spice_export", "eu_client"],
        contact: {
          name: "Ramesh Menon",
          phoneE164: "+919847001122",
          email: "ramesh@cochinheritage.in",
          whatsappConsent: "opted_in" as const,
          emailConsent: "opted_in" as const,
        },
      },
      {
        sourceId: "cust-wayanad-organic",
        companyName: "Wayanad Organic Pepper Co-op",
        gstinText: "32AAACW5678G1Z2",
        tags: ["spice_export"],
        contact: {
          name: "Deepa Krishnan",
          phoneE164: "+919847003344",
          email: "deepa@wayanadorganic.in",
          whatsappConsent: "opted_in" as const,
          emailConsent: "opted_in" as const,
        },
      },
      {
        sourceId: "cust-alappuzha-marine",
        companyName: "Alappuzha Marine Exports",
        gstinText: "32AAACA9988H1Z9",
        tags: ["seafood_export"],
        contact: {
          name: "Suresh Babu",
          phoneE164: "+919847005566",
          email: "suresh@alappuzhamarine.in",
          whatsappConsent: "opted_out" as const,
          emailConsent: "opted_out" as const,
        },
      },
    ];

    for (const item of demoClients) {
      if (!existingSourceIds.has(item.sourceId)) {
        const insertedCust = await db
          .insert(schema.customers)
          .values({
            labId: malabarId,
            sourceId: item.sourceId,
            companyName: item.companyName,
            gstinText: item.gstinText,
            status: "confirmed",
            tags: item.tags,
          })
          .returning({ id: schema.customers.id });

        await db.insert(schema.contacts).values({
          labId: malabarId,
          customerId: insertedCust[0]!.id,
          sourceId: `${item.sourceId}-primary`,
          name: item.contact.name,
          phoneE164: item.contact.phoneE164,
          email: item.contact.email,
          whatsappConsent: item.contact.whatsappConsent,
          whatsappConsentAt: new Date(),
          emailConsent: item.contact.emailConsent,
          emailConsentAt: new Date(),
        });
      }
    }

    const existingTpls = await db
      .select({ name: schema.templates.name })
      .from(schema.templates)
      .where(eq(schema.templates.labId, malabarId));
    const existingTplNames = new Set(existingTpls.map((t) => t.name));

    const demoTemplates = [
      {
        labId: malabarId,
        channel: "whatsapp" as const,
        externalTemplateId: "eu_mrl_season_alert_v1",
        name: "EU MRL Spice Harvest Alert",
        subject: null,
        body: "Hello {{contact_name}} ({{customer_name}}), new EU MRL pesticide & aflatoxin testing slots are open at Malabar Spice Analytical Labs. {{custom_note}} Reply here to schedule your samples. Reply STOP to opt out.",
        variables: ["contact_name", "customer_name", "custom_note"],
        approvalStatus: "approved" as const,
      },
      {
        labId: malabarId,
        channel: "email" as const,
        externalTemplateId: null,
        name: "Quarterly Export Testing Update",
        subject: "Malabar Labs — New Export Testing Panels & Turnaround Update",
        body: "Dear {{contact_name}},\n\nSharing our latest FSSAI, EU MRL, and US FDA testing updates for {{customer_name}}.\n\n{{custom_note}}\n\nReply directly to this email to request a testing intake.\n\nRegards,\nMalabar Spice Analytical Labs",
        variables: ["contact_name", "customer_name", "custom_note"],
        approvalStatus: "approved" as const,
      },
    ];

    for (const tpl of demoTemplates) {
      if (!existingTplNames.has(tpl.name)) {
        await db.insert(schema.templates).values(tpl);
      }
    }

    console.log("[seed] Seeded demo Labs, users (password: demo12345), Services, KB FAQs, Customers, and Marketing Templates");
  } finally {
    await pool.end();
  }
}

seed()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[seed] Failed:", err);
    process.exit(1);
  });
