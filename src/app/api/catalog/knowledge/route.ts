import { NextResponse } from "next/server";
import {
  createFaqEntry,
  listKnowledgeEntries,
  uploadKnowledgeDocument,
} from "@/modules/catalog";
import { resolveSession } from "@/modules/identity";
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
    const entries = await listKnowledgeEntries(pool, scope);
    return NextResponse.json({ entries });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const pool = getAppPool();
    const { scope } = await resolveSession(pool, await readSessionCookie());
    const contentType = request.headers.get("content-type") ?? "";

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      const title = formData.get("title");
      if (!(file instanceof File)) {
        throw new ValidationError("Please select a PDF, Markdown, or TXT file to upload");
      }
      const buffer = Buffer.from(await file.arrayBuffer());
      const entries = await uploadKnowledgeDocument(pool, scope, {
        filename: file.name,
        buffer,
        title: typeof title === "string" ? title : undefined,
      });
      return NextResponse.json({ entries }, { status: 201 });
    }

    const body = await request.json();
    const entry = await createFaqEntry(pool, scope, body);
    return NextResponse.json({ entry }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
