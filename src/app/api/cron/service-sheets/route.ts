import { NextResponse } from "next/server";

import { isGoogleSheetsConfigured } from "@/lib/google";
import { processServiceSheets } from "@/lib/sheets/service-sheet-intake";
import { ensureCleanStatusTemplate } from "@/lib/whatsapp/clean-status-template";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Every minute: turn rows typed in a service's Google Sheet into applications. */
export async function GET(request: Request) {
  const expected = process.env.CRON_SECRET;
  if (!expected) {
    return NextResponse.json({ message: "CRON_SECRET is not configured." }, { status: 500 });
  }
  if (request.headers.get("authorization") !== `Bearer ${expected}`) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }
  const template = await ensureCleanStatusTemplate().catch((error: unknown) => ({
    checked: true,
    status: "ERROR",
    error: error instanceof Error ? error.message : "unknown",
  }));
  if (template.checked) console.info("[cron/service-sheets] status_template", template);
  if (!isGoogleSheetsConfigured()) {
    return NextResponse.json({ ok: true, skipped: "not_configured" });
  }
  const sheets = await processServiceSheets();
  return NextResponse.json({ ok: true, sheets });
}
