import { NextResponse } from "next/server";

import { a1, sheets } from "@/lib/sheets/service-sheet";

export const dynamic = "force-dynamic";

// Temporary, preview-only, read-only: lists the CM KAMAL sheet's Ref No,
// Mobile and System ID columns so they can be compared with the database
// before the portal's CM KAMAL applications are removed. Never merged.
export async function GET() {
  if (process.env.VERCEL_ENV !== "preview") return NextResponse.json({ error: "preview only" }, { status: 404 });
  const id = "1PtVgDQX-JCS0SHWI4_4bsC1mPdxcWRWLTFAz3U9CZlg";
  const tab = "CM KAMAL Yojna";
  const read = await sheets(
    `spreadsheets/${id}/values/${encodeURIComponent(a1(tab, "A1:S"))}?valueRenderOption=FORMATTED_VALUE`,
  );
  if (!read.ok) return NextResponse.json({ ok: false, error: read.error }, { status: 500 });
  const values = ((read.body as { values?: unknown[][] })?.values ?? []).map((r) => r.map((c) => String(c ?? "")));
  const header = values[0] ?? [];
  const col = (name: string) => header.indexOf(name);
  const rows = values.slice(1).map((r, i) => ({
    row: i + 2,
    ref: r[col("Ref No")] ?? "",
    mobile: r[col("Mobile")] ?? "",
    systemId: r[col("System ID")] ?? "",
    hasName: Boolean((r[col("Naam")] ?? "").trim()),
  }));
  return NextResponse.json({ ok: true, header, total: rows.length, rows });
}
