/**
 * CONTRACT: DemoLabSeeder (see Plan Task 1)
 *
 * GUARANTEES:
 *   - Idempotently seeds two Kerala food-testing Labs and demo users for all
 *     four RBAC roles (`cosmiq_operator`, `lab_admin`, `sales`, `marketing`).
 *   - Seeds rich, realistic demo Services, KB FAQs, Customers/Contacts,
 *     Conversations, Leads, Marketing Campaigns, Sync Runs, and Audit Logs for
 *     `malabar-spice-labs`, plus isolated Services/FAQs/Customers for
 *     `kochi-marine-lab` to demonstrate strict multi-Lab RLS isolation.
 *   - Re-running `npm run db:seed` never duplicates records.
 *
 * EXPECTS:
 *   - Migrations have been applied and `DATABASE_MIGRATOR_URL` is configured.
 *
 * DOES NOT:
 *   - Delete existing production records or overwrite existing user passwords.
 */

import "dotenv/config";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
import { hashPassword } from "@/shared/crypto";
import {
  STANDARD_ESCALATION_REPLY,
  STANDARD_NO_PRICE_REPLY,
} from "@/modules/enquiry/domain";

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
    const kochiId = labBySlug.get("kochi-marine-lab")!;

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

    const allUsers = await db
      .select({ id: schema.users.id, email: schema.users.email })
      .from(schema.users);
    const userIdByEmail = new Map(allUsers.map((u) => [u.email, u.id]));
    const adminId = userIdByEmail.get("admin@malabarlabs.in") ?? null;
    const salesId = userIdByEmail.get("sales@malabarlabs.in") ?? null;
    const marketingId = userIdByEmail.get("marketing@malabarlabs.in") ?? null;

    // ------------------------------------------------------------------
    // 1. Services (Malabar: 5 services | Kochi Marine: 2 services)
    // ------------------------------------------------------------------
    const existingMalabarServices = await db
      .select({ id: schema.services.id, name: schema.services.name, sourceId: schema.services.sourceId })
      .from(schema.services)
      .where(eq(schema.services.labId, malabarId));
    const malabarServiceNames = new Set(existingMalabarServices.map((s) => s.name));
    const serviceIdBySourceId = new Map<string, string>();
    for (const s of existingMalabarServices) {
      if (s.sourceId) serviceIdBySourceId.set(s.sourceId, s.id);
    }

    const malabarServices = [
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
      {
        labId: malabarId,
        sourceId: "svc-dairy-adulteration",
        name: "Dairy & Milk Adulteration Testing",
        category: "Dairy & Beverages",
        description:
          "Rapid adulterant screening (urea, detergent, starch, melamine), antibiotic residues, fat/SNF profiling, and coliform microbiology for raw and processed dairy.",
        acceptedSampleTypes: "Raw milk, pasteurized milk, ghee, paneer, curd, milk powder",
        sampleQuantity: "Minimum 500ml chilled (2-6°C) for liquid milk; 250g for solids",
        standards: "FSSAI Dairy Standards, ISO 17025, AGMARK",
        turnaroundTime: "2 to 3 working days",
        intakeQuestions: [
          {
            key: "dairy_product",
            label: "Dairy product type (raw milk, ghee, paneer, etc.)",
            required: true,
            fieldType: "text" as const,
          },
          {
            key: "tests_required",
            label: "Tests needed (adulteration panel, antibiotics, aflatoxin M1, microbiology)",
            required: true,
            fieldType: "text" as const,
          },
          {
            key: "sample_count",
            label: "Number of samples",
            required: true,
            fieldType: "number" as const,
          },
        ],
        active: true,
      },
      {
        labId: malabarId,
        sourceId: "svc-water-potability",
        name: "Drinking Water Potability (IS 10500)",
        category: "Water & Environment",
        description:
          "Full physicochemical, heavy metal (ICP-MS), and microbiological potability analysis for packaged drinking water, food-processing plant water, and borewell sources.",
        acceptedSampleTypes: "Packaged drinking water, RO plant water, food-factory process water",
        sampleQuantity: "2 Litres in clean HDPE bottle + 250ml in sterile glass bottle for microbiology",
        standards: "BIS IS 10500:2012, FSSAI Packaged Water, WHO",
        turnaroundTime: "3 to 4 working days",
        intakeQuestions: [
          {
            key: "water_source",
            label: "Water source (packaged, RO plant, borewell, municipal)",
            required: true,
            fieldType: "text" as const,
          },
          {
            key: "panel_scope",
            label: "Required scope (basic potability, full IS 10500, or microbiology only)",
            required: true,
            fieldType: "text" as const,
          },
          {
            key: "sample_count",
            label: "Number of sampling points",
            required: true,
            fieldType: "number" as const,
          },
        ],
        active: true,
      },
      {
        labId: malabarId,
        sourceId: "svc-honey-purity",
        name: "Honey Purity & Antibiotic Residue Testing",
        category: "Natural Products & Export",
        description:
          "Authenticity and purity profiling including C4/C3 sugar adulteration, HMF, diastase activity, moisture, pollen count, and LC-MS/MS antibiotic residues.",
        acceptedSampleTypes: "Raw forest honey, multiflora honey, processed export honey",
        sampleQuantity: "Minimum 300g per batch in clean glass or food-grade PET jar",
        standards: "FSSAI Honey Regulations, AGMARK, EU Honey Directive, US FDA",
        turnaroundTime: "4 to 5 working days",
        intakeQuestions: [
          {
            key: "honey_variety",
            label: "Honey variety and harvest origin",
            required: true,
            fieldType: "text" as const,
          },
          {
            key: "tests_required",
            label: "Required tests (sugar adulteration, HMF, antibiotics, heavy metals)",
            required: true,
            fieldType: "text" as const,
          },
          {
            key: "sample_count",
            label: "Number of honey batches",
            required: true,
            fieldType: "number" as const,
          },
        ],
        active: true,
      },
    ];

    for (const svc of malabarServices) {
      if (!malabarServiceNames.has(svc.name)) {
        const inserted = await db
          .insert(schema.services)
          .values(svc)
          .returning({ id: schema.services.id });
        if (svc.sourceId) serviceIdBySourceId.set(svc.sourceId, inserted[0]!.id);
      }
    }

    // Kochi Marine Lab isolated services (demonstrates multi-Lab RLS)
    const existingKochiServices = await db
      .select({ name: schema.services.name })
      .from(schema.services)
      .where(eq(schema.services.labId, kochiId));
    const kochiServiceNames = new Set(existingKochiServices.map((s) => s.name));

    const kochiServices = [
      {
        labId: kochiId,
        sourceId: "kochi-svc-shrimp-micro",
        name: "Frozen Shrimp & Cephalopod Export Microbiology",
        category: "Marine Exports",
        description:
          "MPEDA and EU-border pre-shipment microbiology screening for Salmonella, Vibrio cholerae, Listeria monocytogenes, and TPC in frozen vannamei shrimp and squid.",
        acceptedSampleTypes: "IQF shrimp, block-frozen prawn, cleaned squid tubes, cuttlefish",
        sampleQuantity: "Minimum 500g frozen at -18°C in sealed sterile bags",
        standards: "MPEDA, EIA, EU 2073/2005, US FDA",
        turnaroundTime: "3 to 5 working days",
        intakeQuestions: [
          {
            key: "species",
            label: "Marine species and freezing format (IQF / block)",
            required: true,
            fieldType: "text" as const,
          },
          {
            key: "sample_count",
            label: "Number of export lots",
            required: true,
            fieldType: "number" as const,
          },
        ],
        active: true,
      },
      {
        labId: kochiId,
        sourceId: "kochi-svc-marine-metals",
        name: "Heavy Metals & Histamine in Marine Fish",
        category: "Marine Contaminants",
        description:
          "ICP-MS heavy metal analysis (Mercury, Cadmium, Lead, Arsenic) and HPLC histamine quantification for tuna, mackerel, and pelagic export consignments.",
        acceptedSampleTypes: "Tuna loins, chilled mackerel, canned sardines, dried fish",
        sampleQuantity: "Minimum 400g chilled or frozen edible muscle tissue",
        standards: "EU Commission Reg 2023/915, US FDA, FSSAI",
        turnaroundTime: "3 working days",
        intakeQuestions: [
          {
            key: "fish_species",
            label: "Fish species and catch/lot reference",
            required: true,
            fieldType: "text" as const,
          },
          {
            key: "destination_market",
            label: "Export destination market (EU, Japan, US, Middle East)",
            required: true,
            fieldType: "text" as const,
          },
        ],
        active: true,
      },
    ];

    for (const svc of kochiServices) {
      if (!kochiServiceNames.has(svc.name)) {
        await db.insert(schema.services).values(svc);
      }
    }

    // ------------------------------------------------------------------
    // 2. Knowledge Base FAQs (Malabar: 7 FAQs | Kochi Marine: 2 FAQs)
    // ------------------------------------------------------------------
    const existingMalabarKb = await db
      .select({ title: schema.knowledgeEntries.title })
      .from(schema.knowledgeEntries)
      .where(eq(schema.knowledgeEntries.labId, malabarId));
    const malabarKbTitles = new Set(existingMalabarKb.map((k) => k.title));

    const malabarFaqs = [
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
      {
        labId: malabarId,
        kind: "faq" as const,
        title: "Dairy & Cold-Chain Sample Handling",
        content:
          "Liquid milk and chilled dairy samples must be transported at 2°C to 6°C in leak-proof insulated ice boxes and received within 12 hours of collection to preserve microbiological integrity. Do not freeze raw milk samples intended for somatic cell or fat/SNF analysis.",
      },
      {
        labId: malabarId,
        kind: "faq" as const,
        title: "Drinking Water Collection Bottles & Sterility",
        content:
          "For BIS IS 10500 potability testing, submit 2 Litres in a rinsed HDPE bottle for chemical/heavy-metal parameters plus 250ml in a sterile sodium-thiosulfate glass bottle for coliform and E. coli testing. Sterile bottles can be collected free of charge from our Kochi reception desk.",
      },
      {
        labId: malabarId,
        kind: "faq" as const,
        title: "Honey Adulteration & Export Antibiotic Screening",
        content:
          "Our honey panel covers FSSAI mandatory parameters including HMF, diastase, F/G ratio, C4/C3 sugar adulteration, and LC-MS/MS screening for nitrofurans, chloramphenicol, and tetracyclines required for EU and US shipments.",
      },
    ];

    for (const faq of malabarFaqs) {
      if (!malabarKbTitles.has(faq.title)) {
        await db.insert(schema.knowledgeEntries).values(faq);
      }
    }

    const existingKochiKb = await db
      .select({ title: schema.knowledgeEntries.title })
      .from(schema.knowledgeEntries)
      .where(eq(schema.knowledgeEntries.labId, kochiId));
    const kochiKbTitles = new Set(existingKochiKb.map((k) => k.title));

    const kochiFaqs = [
      {
        labId: kochiId,
        kind: "faq" as const,
        title: "MPEDA & EIA Pre-Shipment Inspection Protocol",
        content:
          "Kochi Marine Food Testing Lab is an EIA-approved laboratory supporting MPEDA export health certification for frozen shrimp, cephalopods, and finfish shipments to EU, Japan, and US markets.",
      },
      {
        labId: kochiId,
        kind: "faq" as const,
        title: "Kochi Harbour Cold-Chain Sample Drop-Off",
        content:
          "Marine samples are accepted daily from 7:30 AM to 5:30 PM IST at our Willingdon Island harbour reception. Ensure frozen samples remain below -18°C during transit.",
      },
    ];

    for (const faq of kochiFaqs) {
      if (!kochiKbTitles.has(faq.title)) {
        await db.insert(schema.knowledgeEntries).values(faq);
      }
    }

    // ------------------------------------------------------------------
    // 3. Customers & Contacts (Malabar: 9 | Kochi Marine: 2)
    // ------------------------------------------------------------------
    const existingMalabarCustomers = await db
      .select({ id: schema.customers.id, sourceId: schema.customers.sourceId })
      .from(schema.customers)
      .where(eq(schema.customers.labId, malabarId));
    const malabarCustBySource = new Map<string, string>();
    for (const c of existingMalabarCustomers) {
      if (c.sourceId) malabarCustBySource.set(c.sourceId, c.id);
    }

    const malabarClients = [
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
      {
        sourceId: "cust-idukki-cardamom",
        companyName: "Idukki Cardamom Growers Syndicate",
        gstinText: "32AAACI4421K1Z8",
        tags: ["spice_export", "us_fda"],
        contact: {
          name: "Thomas Varghese",
          phoneE164: "+919847112233",
          email: "thomas@idukkicardamom.in",
          whatsappConsent: "opted_in" as const,
          emailConsent: "opted_in" as const,
        },
      },
      {
        sourceId: "cust-malabar-dairy",
        companyName: "Malabar Valley Dairy Co-op",
        gstinText: "32AAACM7765D1Z1",
        tags: ["dairy_domestic"],
        contact: {
          name: "Lakshmi Priya",
          phoneE164: "+919847223344",
          email: "lakshmi@malabardairy.in",
          whatsappConsent: "opted_in" as const,
          emailConsent: "opted_in" as const,
        },
      },
      {
        sourceId: "cust-thrissur-honey",
        companyName: "Thrissur Forest Honey & Naturals",
        gstinText: "32AAACT8812P1Z4",
        tags: ["spice_export", "eu_client"],
        contact: {
          name: "Nitin Joseph",
          phoneE164: "+919847334455",
          email: "nitin@thrissurhoney.in",
          whatsappConsent: "opted_in" as const,
          emailConsent: "opted_in" as const,
        },
      },
      {
        sourceId: "cust-kozhikode-oleoresins",
        companyName: "Kozhikode Spice Oleoresins Ltd",
        gstinText: "32AAACK3309L1Z6",
        tags: ["spice_export"],
        contact: {
          name: "Faisal Rahman",
          phoneE164: "+919847445566",
          email: "faisal@kozhikodeoleo.in",
          whatsappConsent: "unknown" as const,
          emailConsent: "opted_in" as const,
        },
      },
      {
        sourceId: "cust-kollam-seafood",
        companyName: "Kollam Coastal Seafood Processors",
        gstinText: "32AAACK6510M1Z3",
        tags: ["seafood_export"],
        contact: {
          name: "Bindu Mathew",
          phoneE164: "+919847556677",
          email: "bindu@kollamcoastal.in",
          whatsappConsent: "unknown" as const,
          emailConsent: "unknown" as const,
        },
      },
      {
        sourceId: "cust-ernakulam-dairy",
        companyName: "Ernakulam Artisanal Dairy Foods",
        gstinText: "32AAACE1920R1Z7",
        tags: ["dairy_domestic"],
        contact: {
          name: "Harish Kumar",
          phoneE164: "+919847667788",
          email: "harish@ernakulamdairy.in",
          whatsappConsent: "opted_out" as const,
          emailConsent: "opted_in" as const,
        },
      },
    ];

    for (const item of malabarClients) {
      if (!malabarCustBySource.has(item.sourceId)) {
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

        malabarCustBySource.set(item.sourceId, insertedCust[0]!.id);

        await db.insert(schema.contacts).values({
          labId: malabarId,
          customerId: insertedCust[0]!.id,
          sourceId: `${item.sourceId}-primary`,
          name: item.contact.name,
          phoneE164: item.contact.phoneE164,
          email: item.contact.email,
          whatsappConsent: item.contact.whatsappConsent,
          whatsappConsentAt:
            item.contact.whatsappConsent !== "unknown" ? new Date() : null,
          emailConsent: item.contact.emailConsent,
          emailConsentAt:
            item.contact.emailConsent !== "unknown" ? new Date() : null,
        });
      }
    }

    const malabarContacts = await db
      .select({
        id: schema.contacts.id,
        sourceId: schema.contacts.sourceId,
        customerId: schema.contacts.customerId,
      })
      .from(schema.contacts)
      .where(eq(schema.contacts.labId, malabarId));
    const contactIdBySource = new Map<string, string>();
    for (const c of malabarContacts) {
      if (c.sourceId) contactIdBySource.set(c.sourceId, c.id);
    }

    // Kochi Marine Lab isolated customers
    const existingKochiCusts = await db
      .select({ sourceId: schema.customers.sourceId })
      .from(schema.customers)
      .where(eq(schema.customers.labId, kochiId));
    const kochiCustSources = new Set(existingKochiCusts.map((c) => c.sourceId));

    const kochiClients = [
      {
        sourceId: "kochi-cust-vypin-fisheries",
        companyName: "Vypin Deep Sea Fisheries Pvt Ltd",
        gstinText: "32AAACV4410E1Z2",
        tags: ["seafood_export", "eu_client"],
        contact: {
          name: "Jose Sebastian",
          phoneE164: "+919895100200",
          email: "jose@vypinfisheries.in",
          whatsappConsent: "opted_in" as const,
          emailConsent: "opted_in" as const,
        },
      },
      {
        sourceId: "kochi-cust-munambam-seafoods",
        companyName: "Munambam Harbour Frozen Foods",
        gstinText: "32AAACM5511Q1Z9",
        tags: ["seafood_export"],
        contact: {
          name: "Shaji Antony",
          phoneE164: "+919895200300",
          email: "shaji@munambamfoods.in",
          whatsappConsent: "opted_in" as const,
          emailConsent: "unknown" as const,
        },
      },
    ];

    for (const item of kochiClients) {
      if (!kochiCustSources.has(item.sourceId)) {
        const insertedCust = await db
          .insert(schema.customers)
          .values({
            labId: kochiId,
            sourceId: item.sourceId,
            companyName: item.companyName,
            gstinText: item.gstinText,
            status: "confirmed",
            tags: item.tags,
          })
          .returning({ id: schema.customers.id });

        await db.insert(schema.contacts).values({
          labId: kochiId,
          customerId: insertedCust[0]!.id,
          sourceId: `${item.sourceId}-primary`,
          name: item.contact.name,
          phoneE164: item.contact.phoneE164,
          email: item.contact.email,
          whatsappConsent: item.contact.whatsappConsent,
          whatsappConsentAt: new Date(),
          emailConsent: item.contact.emailConsent,
          emailConsentAt:
            item.contact.emailConsent !== "unknown" ? new Date() : null,
        });
      }
    }

    // ------------------------------------------------------------------
    // 4. Marketing Templates (Malabar)
    // ------------------------------------------------------------------
    const existingTpls = await db
      .select({ id: schema.templates.id, name: schema.templates.name })
      .from(schema.templates)
      .where(eq(schema.templates.labId, malabarId));
    const tplIdByName = new Map(existingTpls.map((t) => [t.name, t.id]));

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
      if (!tplIdByName.has(tpl.name)) {
        const inserted = await db
          .insert(schema.templates)
          .values(tpl)
          .returning({ id: schema.templates.id });
        tplIdByName.set(tpl.name, inserted[0]!.id);
      }
    }

    // ------------------------------------------------------------------
    // 5. Realistic Conversations & Message Histories (4 Conversations)
    // ------------------------------------------------------------------
    const now = Date.now();
    const hoursAgo = (h: number) => new Date(now - h * 60 * 60 * 1000);
    const minsAgo = (m: number) => new Date(now - m * 60 * 1000);

    async function ensureDemoConversation(spec: {
      contactSourceId: string;
      channel: schema.ChannelKind;
      owner: schema.ConversationOwner;
      escalationReason?: string | null;
      priceFlagged?: boolean;
      takenOverAt?: Date | null;
      takenOverBy?: string | null;
      lastCustomerMessageAt: Date;
      messages: Array<{
        direction: "inbound" | "outbound";
        authorType: "contact" | "ai" | "staff" | "campaign";
        authorUserId?: string | null;
        body: string;
        deliveryStatus?: "queued" | "sent" | "delivered" | "read" | "failed";
        createdAt: Date;
      }>;
    }): Promise<string> {
      const contactId = contactIdBySource.get(spec.contactSourceId)!;
      const existing = await db
        .select({ id: schema.conversations.id })
        .from(schema.conversations)
        .where(
          and(
            eq(schema.conversations.labId, malabarId),
            eq(schema.conversations.contactId, contactId),
            eq(schema.conversations.channel, spec.channel),
          ),
        )
        .limit(1);

      if (existing[0]) {
        return existing[0].id;
      }

      const insertedConv = await db
        .insert(schema.conversations)
        .values({
          labId: malabarId,
          contactId,
          channel: spec.channel,
          owner: spec.owner,
          escalationReason: spec.escalationReason ?? null,
          priceFlagged: spec.priceFlagged ?? false,
          takenOverAt: spec.takenOverAt ?? null,
          takenOverBy: spec.takenOverBy ?? null,
          lastCustomerMessageAt: spec.lastCustomerMessageAt,
          updatedAt: spec.messages[spec.messages.length - 1]?.createdAt ?? new Date(),
        })
        .returning({ id: schema.conversations.id });

      const convId = insertedConv[0]!.id;
      for (const msg of spec.messages) {
        await db.insert(schema.messages).values({
          labId: malabarId,
          conversationId: convId,
          direction: msg.direction,
          authorType: msg.authorType,
          authorUserId: msg.authorUserId ?? null,
          body: msg.body,
          deliveryStatus: msg.deliveryStatus ?? "delivered",
          createdAt: msg.createdAt,
        });
      }
      return convId;
    }

    // Conv 1: Active AI-handled WhatsApp Spice Testing intake
    const convSpiceIntakeId = await ensureDemoConversation({
      contactSourceId: "cust-kerala-spices-primary",
      channel: "whatsapp",
      owner: "ai",
      lastCustomerMessageAt: minsAgo(25),
      messages: [
        {
          direction: "inbound",
          authorType: "contact",
          body: "Hi, we are exporting 4 batches of Malabar black pepper to Germany and need EU MRL pesticide and aflatoxin testing.",
          createdAt: minsAgo(40),
        },
        {
          direction: "outbound",
          authorType: "ai",
          body: "Hello Ramesh! Malabar Spice Analytical Labs is NABL accredited for EU MRL pesticide and aflatoxin testing in black pepper. Could you confirm the sample quantity available per batch (minimum 250g in sealed pouches) and your preferred sample submission date?",
          createdAt: minsAgo(39),
        },
        {
          direction: "inbound",
          authorType: "contact",
          body: "We have 300g sealed pouches for each of the 4 batches and can courier them tomorrow morning for standard 3-5 day turnaround.",
          createdAt: minsAgo(25),
        },
        {
          direction: "outbound",
          authorType: "ai",
          body: "Thank you, Ramesh! I have recorded all intake details for your 4 black pepper batches (300g each, EU MRL pesticide & aflatoxin panel). Our sales coordinator will confirm receipt and scheduling shortly.",
          createdAt: minsAgo(24),
        },
      ],
    });

    // Conv 2: Price-flagged conversation showing deterministic pricing refusal
    const convPriceFlaggedId = await ensureDemoConversation({
      contactSourceId: "cust-wayanad-organic-primary",
      channel: "whatsapp",
      owner: "ai",
      priceFlagged: true,
      lastCustomerMessageAt: hoursAgo(2),
      messages: [
        {
          direction: "inbound",
          authorType: "contact",
          body: "Hello, we have 10 organic turmeric powder samples for curcumin and lead testing. What is the exact price per sample and can you offer a 15% bulk discount?",
          createdAt: hoursAgo(2),
        },
        {
          direction: "outbound",
          authorType: "ai",
          body: STANDARD_NO_PRICE_REPLY,
          createdAt: new Date(hoursAgo(2).getTime() + 5_000),
        },
      ],
    });

    // Conv 3: Escalated conversation on an ungrounded question
    const convEscalatedId = await ensureDemoConversation({
      contactSourceId: "cust-idukki-cardamom-primary",
      channel: "email",
      owner: "escalated",
      escalationReason: "Ungrounded regulatory audit query outside Lab Knowledge Base",
      lastCustomerMessageAt: hoursAgo(4),
      messages: [
        {
          direction: "inbound",
          authorType: "contact",
          body: "Hi team, do you also conduct on-site US FDA FSMA third-party facility certification audits at cardamom estates in Idukki?",
          createdAt: hoursAgo(4),
        },
        {
          direction: "outbound",
          authorType: "ai",
          body: STANDARD_ESCALATION_REPLY,
          createdAt: new Date(hoursAgo(4).getTime() + 8_000),
        },
      ],
    });

    // Conv 4: Human Takeover conversation with a staff reply
    const convHumanId = await ensureDemoConversation({
      contactSourceId: "cust-malabar-dairy-primary",
      channel: "whatsapp",
      owner: "human",
      takenOverAt: hoursAgo(1),
      takenOverBy: salesId,
      lastCustomerMessageAt: hoursAgo(1.5),
      messages: [
        {
          direction: "inbound",
          authorType: "contact",
          body: "We need urgent milk adulteration and antibiotic screening for 6 chilled tanker samples from Kozhikode today. Can I speak directly with your lab coordinator?",
          createdAt: hoursAgo(1.5),
        },
        {
          direction: "outbound",
          authorType: "ai",
          body: "Certainly — I am handing this conversation over to our lab sales coordinator right away.",
          createdAt: new Date(hoursAgo(1.5).getTime() + 4_000),
        },
        {
          direction: "outbound",
          authorType: "staff",
          authorUserId: salesId,
          body: "Hi Lakshmi, Arjun here from Malabar Labs. We can prioritize your 6 chilled milk samples today if they arrive at 2-6°C in insulated ice boxes before 4:00 PM IST. Please share the courier AWB once dispatched.",
          createdAt: hoursAgo(1),
        },
      ],
    });

    // Conv 5 (completed historical email thread backing the Won lead)
    const convHoneyWonId = await ensureDemoConversation({
      contactSourceId: "cust-thrissur-honey-primary",
      channel: "email",
      owner: "ai",
      lastCustomerMessageAt: hoursAgo(72),
      messages: [
        {
          direction: "inbound",
          authorType: "contact",
          body: "We need Honey Purity & Antibiotic Residue Testing for 3 batches of Wayanad wild forest honey bound for EU export.",
          createdAt: hoursAgo(72),
        },
        {
          direction: "outbound",
          authorType: "ai",
          body: "Thank you, Nitin! Your Honey Purity & Antibiotic Residue Testing intake for 3 batches has been logged. Please send 300g per batch in clean glass or PET jars.",
          createdAt: new Date(hoursAgo(72).getTime() + 6_000),
        },
      ],
    });

    // ------------------------------------------------------------------
    // 6. Leads across all 5 pipeline stages (Partial, New, Follow-up, Won, Unsupported)
    // ------------------------------------------------------------------
    const existingLeads = await db
      .select({
        conversationId: schema.leads.conversationId,
      })
      .from(schema.leads)
      .where(eq(schema.leads.labId, malabarId));
    const existingLeadConvIds = new Set(
      existingLeads.map((l) => l.conversationId),
    );

    const demoLeads: Array<{
      conversationId: string;
      customerSourceId: string;
      contactSourceId: string;
      serviceSourceId: string | null;
      requestedServiceText: string;
      status: schema.LeadStatus;
      intakeAnswers: Record<string, string>;
      assignedUserId: string | null;
      notes: string;
      sourceChannel: schema.ChannelKind;
      approvalGate?: schema.LeadApprovalGate | null;
      approvalStatus?: schema.LeadApprovalStatus;
      approvalRequestedAt?: Date | null;
      approvalDecidedAt?: Date | null;
      approvalDecidedBy?: string | null;
      paymentStatus?: schema.LeadPaymentStatus;
      paymentAmount?: number | null;
      paymentReference?: string | null;
      followUpAt?: Date | null;
      followUpCount?: number;
      lastFollowUpAt?: Date | null;
    }> = [
      {
        conversationId: convSpiceIntakeId,
        customerSourceId: "cust-kerala-spices",
        contactSourceId: "cust-kerala-spices-primary",
        serviceSourceId: "svc-spice-testing",
        requestedServiceText: "Spice Testing",
        status: "New" as const,
        intakeAnswers: {
          product_type: "Malabar Black Pepper (4 export batches)",
          tests_required: "EU MRL pesticide residue & aflatoxin",
          sample_count: "4",
          sample_quantity: "300g sealed pouches per batch",
          target_standard: "EU MRL (Germany)",
          urgency: "Standard 3-5 working days; courier tomorrow morning",
        },
        assignedUserId: salesId,
        notes: "Complete AI intake captured over WhatsApp. Ready for formal quotation.",
        sourceChannel: "whatsapp" as const,
        approvalGate: "H3" as const,
        approvalStatus: "pending" as const,
        approvalRequestedAt: hoursAgo(1),
        paymentStatus: "pending" as const,
        paymentAmount: 3832,
      },
      {
        conversationId: convPriceFlaggedId,
        customerSourceId: "cust-wayanad-organic",
        contactSourceId: "cust-wayanad-organic-primary",
        serviceSourceId: "svc-spice-testing",
        requestedServiceText: "Spice Testing",
        status: "Partial" as const,
        intakeAnswers: {
          product_type: "Organic Turmeric Powder",
          tests_required: "Curcumin & Lead",
          sample_count: "10",
        },
        assignedUserId: salesId,
        notes: "Flagged for commercial pricing follow-up; awaiting target standard & sample quantity.",
        sourceChannel: "whatsapp" as const,
      },
      {
        conversationId: convHumanId,
        customerSourceId: "cust-malabar-dairy",
        contactSourceId: "cust-malabar-dairy-primary",
        serviceSourceId: "svc-dairy-adulteration",
        requestedServiceText: "Dairy & Milk Adulteration Testing",
        status: "Follow-up" as const,
        intakeAnswers: {
          dairy_product: "Raw Chilled Tanker Milk",
          tests_required: "Adulteration panel & antibiotics",
          sample_count: "6",
        },
        assignedUserId: salesId,
        notes: "Human takeover active. Awaiting chilled sample courier AWB before 4:00 PM IST.",
        sourceChannel: "whatsapp" as const,
        approvalGate: "H5" as const,
        approvalStatus: "pending" as const,
        approvalRequestedAt: hoursAgo(2),
        paymentStatus: "pending" as const,
        paymentAmount: 6490,
        paymentReference: "plink_demo_dairy_001",
        followUpAt: new Date(now + 24 * 60 * 60 * 1000),
        followUpCount: 1,
        lastFollowUpAt: hoursAgo(24),
      },
      {
        conversationId: convEscalatedId,
        customerSourceId: "cust-idukki-cardamom",
        contactSourceId: "cust-idukki-cardamom-primary",
        serviceSourceId: null,
        requestedServiceText: "On-site US FDA FSMA third-party facility audit",
        status: "Unsupported" as const,
        intakeAnswers: {},
        assignedUserId: adminId,
        notes: "Requested on-site FSMA audit is outside laboratory testing scope; escalated to Lab Admin.",
        sourceChannel: "email" as const,
        approvalGate: "H2" as const,
        approvalStatus: "pending" as const,
        approvalRequestedAt: hoursAgo(4),
      },
      {
        conversationId: convHoneyWonId,
        customerSourceId: "cust-thrissur-honey",
        contactSourceId: "cust-thrissur-honey-primary",
        serviceSourceId: "svc-honey-purity",
        requestedServiceText: "Honey Purity & Antibiotic Residue Testing",
        status: "Won" as const,
        intakeAnswers: {
          honey_variety: "Wayanad Wild Forest Honey",
          tests_required: "C4 sugar adulteration, HMF, LC-MS/MS antibiotics",
          sample_count: "3",
        },
        assignedUserId: salesId,
        notes: "Samples tested and NABL report #MSAL-2026-0842 issued. Repeat export customer.",
        sourceChannel: "email" as const,
        approvalGate: "H3" as const,
        approvalStatus: "approved" as const,
        approvalRequestedAt: hoursAgo(80),
        approvalDecidedAt: hoursAgo(72),
        approvalDecidedBy: salesId,
        paymentStatus: "paid" as const,
        paymentAmount: 4130,
        paymentReference: "pay_demo_honey_0842",
      },
    ];

    for (const lead of demoLeads) {
      const contactId = contactIdBySource.get(lead.contactSourceId)!;
      const customerId = malabarCustBySource.get(lead.customerSourceId)!;
      const trackingValues = {
        approvalGate: lead.approvalGate ?? null,
        approvalStatus: lead.approvalStatus ?? "none",
        approvalRequestedAt: lead.approvalRequestedAt ?? null,
        approvalDecidedAt: lead.approvalDecidedAt ?? null,
        approvalDecidedBy: lead.approvalDecidedBy ?? null,
        paymentStatus: lead.paymentStatus ?? "not_requested",
        paymentAmount: lead.paymentAmount ?? null,
        paymentReference: lead.paymentReference ?? null,
        followUpAt: lead.followUpAt ?? null,
        followUpCount: lead.followUpCount ?? 0,
        lastFollowUpAt: lead.lastFollowUpAt ?? null,
      };

      if (!existingLeadConvIds.has(lead.conversationId)) {
        await db.insert(schema.leads).values({
          labId: malabarId,
          conversationId: lead.conversationId,
          customerId,
          contactId,
          serviceId: lead.serviceSourceId
            ? (serviceIdBySourceId.get(lead.serviceSourceId) ?? null)
            : null,
          requestedServiceText: lead.requestedServiceText,
          status: lead.status,
          intakeAnswers: lead.intakeAnswers,
          assignedUserId: lead.assignedUserId,
          notes: lead.notes,
          sourceChannel: lead.sourceChannel,
          ...trackingValues,
        });
      } else if (lead.approvalStatus || lead.paymentStatus) {
        // Only backfill demo tracking data when staff have not already used it.
        await db
          .update(schema.leads)
          .set(trackingValues)
          .where(
            and(
              eq(schema.leads.labId, malabarId),
              eq(schema.leads.conversationId, lead.conversationId),
              eq(schema.leads.approvalStatus, "none"),
              eq(schema.leads.paymentStatus, "not_requested"),
            ),
          );
      }
    }

    // ------------------------------------------------------------------
    // 7. Marketing Campaigns (1 completed + 1 partially_failed with Retryable recipient)
    // ------------------------------------------------------------------
    const existingCampaigns = await db
      .select({ id: schema.campaigns.id, idempotencyKey: schema.campaigns.idempotencyKey })
      .from(schema.campaigns)
      .where(eq(schema.campaigns.labId, malabarId));
    const existingCampaignKeys = new Set(
      existingCampaigns.map((c) => c.idempotencyKey),
    );

    const waTemplateId = tplIdByName.get("EU MRL Spice Harvest Alert")!;
    const emailTemplateId = tplIdByName.get("Quarterly Export Testing Update")!;

    if (!existingCampaignKeys.has("demo-camp-eu-mrl-completed")) {
      const inserted = await db
        .insert(schema.campaigns)
        .values({
          labId: malabarId,
          templateId: waTemplateId,
          name: "EU MRL Spice Harvest Window — Nov Dispatch",
          channel: "whatsapp",
          customContent: {
            custom_note: "Priority 3-day turnaround available for EU-bound black pepper and cardamom lots.",
          },
          audienceFilter: { tag: "spice_export" },
          idempotencyKey: "demo-camp-eu-mrl-completed",
          status: "completed",
          optedInCount: 3,
          excludedOptOutCount: 1,
          createdBy: marketingId,
          createdAt: hoursAgo(48),
          updatedAt: hoursAgo(47),
        })
        .returning({ id: schema.campaigns.id });

      const campId = inserted[0]!.id;
      await db.insert(schema.campaignRecipients).values([
        {
          labId: malabarId,
          campaignId: campId,
          contactId: contactIdBySource.get("cust-kerala-spices-primary")!,
          deliveryStatus: "replied",
          externalMessageId: "wamid.demo.camp1.001",
        },
        {
          labId: malabarId,
          campaignId: campId,
          contactId: contactIdBySource.get("cust-wayanad-organic-primary")!,
          deliveryStatus: "opened",
          externalMessageId: "wamid.demo.camp1.002",
        },
        {
          labId: malabarId,
          campaignId: campId,
          contactId: contactIdBySource.get("cust-idukki-cardamom-primary")!,
          deliveryStatus: "delivered",
          externalMessageId: "wamid.demo.camp1.003",
        },
        {
          labId: malabarId,
          campaignId: campId,
          contactId: contactIdBySource.get("cust-alappuzha-marine-primary")!,
          deliveryStatus: "skipped_opt_out",
          errorMessage: "Contact opted out of WhatsApp marketing",
        },
      ]);
    }

    if (!existingCampaignKeys.has("demo-camp-q4-export-partial")) {
      const inserted = await db
        .insert(schema.campaigns)
        .values({
          labId: malabarId,
          templateId: emailTemplateId,
          name: "Q4 FSSAI & Export Compliance Panel Update",
          channel: "email",
          customContent: {
            custom_note: "New LC-MS/MS honey antibiotic and BIS IS 10500 water panels are now live.",
          },
          audienceFilter: {},
          idempotencyKey: "demo-camp-q4-export-partial",
          status: "partially_failed",
          optedInCount: 3,
          excludedOptOutCount: 1,
          createdBy: marketingId,
          createdAt: hoursAgo(12),
          updatedAt: hoursAgo(11),
        })
        .returning({ id: schema.campaigns.id });

      const campId = inserted[0]!.id;
      await db.insert(schema.campaignRecipients).values([
        {
          labId: malabarId,
          campaignId: campId,
          contactId: contactIdBySource.get("cust-malabar-dairy-primary")!,
          deliveryStatus: "delivered",
          externalMessageId: "<demo-brevo-001@malabarlabs.in>",
        },
        {
          labId: malabarId,
          campaignId: campId,
          contactId: contactIdBySource.get("cust-thrissur-honey-primary")!,
          deliveryStatus: "opened",
          externalMessageId: "<demo-brevo-002@malabarlabs.in>",
        },
        {
          labId: malabarId,
          campaignId: campId,
          contactId: contactIdBySource.get("cust-kozhikode-oleoresins-primary")!,
          deliveryStatus: "failed",
          errorMessage: "Brevo temporary 421 rate limit — click Retry to re-dispatch",
        },
        {
          labId: malabarId,
          campaignId: campId,
          contactId: contactIdBySource.get("cust-alappuzha-marine-primary")!,
          deliveryStatus: "skipped_opt_out",
          errorMessage: "Contact opted out of email marketing",
        },
      ]);
    }

    // ------------------------------------------------------------------
    // 8. Historical Sync Run & Sample Audit Logs (Malabar)
    // ------------------------------------------------------------------
    const existingSyncRuns = await db
      .select({ id: schema.syncRuns.id })
      .from(schema.syncRuns)
      .where(eq(schema.syncRuns.labId, malabarId))
      .limit(1);

    if (existingSyncRuns.length === 0) {
      await db.insert(schema.syncRuns).values({
        labId: malabarId,
        sourceKind: "csv",
        targetEntity: "customers",
        status: "completed_with_errors",
        importedCount: 6,
        updatedCount: 2,
        failedCount: 1,
        rowErrors: [
          {
            rowNumber: 8,
            field: "email",
            message: "Invalid email address 'exports@@spices-kerala'",
          },
        ],
        startedBy: adminId,
        startedAt: hoursAgo(36),
        finishedAt: new Date(hoursAgo(36).getTime() + 4_200),
      });
    }

    const existingDemoAudit = await db
      .select({ id: schema.auditLogs.id })
      .from(schema.auditLogs)
      .where(
        and(
          eq(schema.auditLogs.labId, malabarId),
          eq(schema.auditLogs.entityId, "demo-seed-v1"),
        ),
      )
      .limit(1);

    if (existingDemoAudit.length === 0) {
      await db.insert(schema.auditLogs).values([
        {
          labId: malabarId,
          actorUserId: adminId,
          actorRole: "lab_admin",
          action: "catalog.service.created",
          entityType: "service",
          entityId: "demo-seed-v1",
          metadata: { serviceName: "Honey Purity & Antibiotic Residue Testing" },
          createdAt: hoursAgo(50),
        },
        {
          labId: malabarId,
          actorUserId: marketingId,
          actorRole: "marketing",
          action: "marketing.campaign.launched",
          entityType: "campaign",
          entityId: "demo-camp-q4-export-partial",
          metadata: { channel: "email", optedInCount: 3, excludedOptOutCount: 1 },
          createdAt: hoursAgo(12),
        },
        {
          labId: malabarId,
          actorUserId: salesId,
          actorRole: "sales",
          action: "inbox.conversation.taken_over",
          entityType: "conversation",
          entityId: convHumanId,
          metadata: { contactName: "Lakshmi Priya" },
          createdAt: hoursAgo(1),
        },
        {
          labId: malabarId,
          actorUserId: adminId,
          actorRole: "lab_admin",
          action: "sync.run.finished",
          entityType: "sync_run",
          entityId: "demo-sync-001",
          metadata: { sourceKind: "csv", importedCount: 6, failedCount: 1 },
          createdAt: hoursAgo(36),
        },
      ]);
    }

    console.log(
      "[seed] Seeded demo Labs, users (password: demo12345), Services, KB FAQs, Customers, Conversations, Leads, Campaigns, Sync Runs, and Audit Logs",
    );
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
