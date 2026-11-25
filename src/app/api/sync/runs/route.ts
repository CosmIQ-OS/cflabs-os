import { NextResponse } from "next/server";
import type { ConsentState, SyncTargetEntity } from "@/db/schema";
import { resolveSession } from "@/modules/identity";
import { listSyncRuns, runDataSync } from "@/modules/sync";
import {
  createCsvDataSourceReader,
  createExcelDataSourceReader,
} from "@/modules/sync/readers";
import { ValidationError } from "@/shared/errors";
import {
  getAppPool,
  handleRouteError,
  readSessionCookie,
} from "@/shared/http";

export async function GET() {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const runs = await listSyncRuns(pool, scope);
    return NextResponse.json({ runs });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const formData = await request.formData();

    const file = formData.get("file");
    const targetRaw = formData.get("targetEntity");
    const consentRaw = formData.get("defaultConsent");

    if (!(file instanceof File)) {
      throw new ValidationError("Please select a CSV or Excel (.xlsx) file");
    }

    const targetEntity: SyncTargetEntity =
      targetRaw === "services" ? "services" : "customers";
    const defaultConsent: ConsentState =
      consentRaw === "opted_in" ? "opted_in" : "unknown";

    const lowerName = file.name.toLowerCase();
    const buffer = Buffer.from(await file.arrayBuffer());

    let sourceKind: "csv" | "excel";
    let reader;
    if (lowerName.endsWith(".csv")) {
      sourceKind = "csv";
      reader = createCsvDataSourceReader(buffer.toString("utf8"));
    } else if (lowerName.endsWith(".xlsx")) {
      sourceKind = "excel";
      reader = createExcelDataSourceReader(buffer);
    } else {
      throw new ValidationError("Only .csv and .xlsx files are supported");
    }

    const run = await runDataSync(pool, scope, {
      sourceKind,
      targetEntity,
      reader,
      defaultConsent,
    });
    return NextResponse.json({ run }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
