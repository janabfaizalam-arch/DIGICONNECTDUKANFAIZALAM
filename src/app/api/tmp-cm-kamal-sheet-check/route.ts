import { NextRequest, NextResponse } from "next/server";

import { a1, sheets } from "@/lib/sheets/service-sheet";

export const dynamic = "force-dynamic";

const ID = "1PtVgDQX-JCS0SHWI4_4bsC1mPdxcWRWLTFAz3U9CZlg";
const TAB = "CM KAMAL Yojna";

async function readSheet() {
  const read = await sheets(
    `spreadsheets/${ID}/values/${encodeURIComponent(a1(TAB, "A1:S"))}?valueRenderOption=FORMATTED_VALUE`,
  );
  if (!read.ok) return { ok: false as const, error: read.error };
  const values = ((read.body as { values?: unknown[][] })?.values ?? []).map((r) => r.map((c) => String(c ?? "")));
  return { ok: true as const, values };
}

// Temporary, preview-only. Without ?rows it lists the CM KAMAL sheet's Ref No,
// Mobile and System ID columns. With ?rows (base64url JSON of full rows) it
// appends, at the bottom only, the rows whose System ID is not already in the
// sheet; existing rows are never changed. Never merged.
export async function GET(request: NextRequest) {
  if (process.env.VERCEL_ENV !== "preview") return NextResponse.json({ error: "preview only" }, { status: 404 });
  const before = await readSheet();
  if (!before.ok) return NextResponse.json({ ok: false, error: before.error }, { status: 500 });
  const header = before.values[0] ?? [];
  const sys = header.indexOf("System ID");
  const col = (name: string) => header.indexOf(name);
  const encoded = request.nextUrl.searchParams.get("rows");
  if (!encoded) {
    const rows = before.values.slice(1).map((r, i) => ({
      row: i + 2,
      ref: r[col("Ref No")] ?? "",
      mobile: r[col("Mobile")] ?? "",
      systemId: r[sys] ?? "",
      hasName: Boolean((r[col("Naam")] ?? "").trim()),
    }));
    return NextResponse.json({ ok: true, header, total: rows.length, rows });
  }
  if (sys !== 17 || header.length < 19) return NextResponse.json({ ok: false, error: "unexpected header", header }, { status: 409 });
  const incoming = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as unknown[][];
  const present = new Set(before.values.slice(1).map((r) => (r[sys] ?? "").trim()).filter(Boolean));
  const toAdd = incoming.filter((r) => Array.isArray(r) && r.length === 19 && !present.has(String(r[17])));
  if (toAdd.length) {
    const appended = await sheets(
      `spreadsheets/${ID}/values/${encodeURIComponent(a1(TAB, "A1:S1"))}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      { method: "POST", body: JSON.stringify({ values: toAdd }) },
    );
    if (!appended.ok) return NextResponse.json({ ok: false, error: appended.error }, { status: 500 });
  }
  const after = await readSheet();
  const afterIds = after.ok ? after.values.slice(1).map((r) => (r[sys] ?? "").trim()) : [];
  return NextResponse.json({
    ok: true,
    rowsBefore: before.values.length - 1,
    idsBefore: present.size,
    received: incoming.length,
    appended: toAdd.length,
    rowsAfter: after.ok ? after.values.length - 1 : null,
    idsAfter: new Set(afterIds.filter(Boolean)).size,
    lastRows: after.ok ? after.values.slice(-20).map((r) => [r[0], r[3], r[17]]) : null,
  });
}
