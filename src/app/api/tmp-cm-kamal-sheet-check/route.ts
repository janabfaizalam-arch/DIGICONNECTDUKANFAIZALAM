import { createHash } from "node:crypto";

import { NextRequest, NextResponse } from "next/server";

import { a1, sheets } from "@/lib/sheets/service-sheet";

export const dynamic = "force-dynamic";

const ID = "1PtVgDQX-JCS0SHWI4_4bsC1mPdxcWRWLTFAz3U9CZlg";
const MAIN = "CM KAMAL Yojna";
const TABS: Record<string, string[]> = {
  "CM KAMAL Payments": ["Ref No", "Naam", "Amount", "Status", "Method", "Razorpay Order ID", "Razorpay Payment ID", "Razorpay Status", "UTR", "Wallet Used", "Real Paid", "Paid At", "Created At", "Application System ID", "Payment System ID"],
  "CM KAMAL Invoices": ["Invoice No", "Ref No", "Naam", "Mobile", "Email", "Service", "Amount", "Payment Status", "Wallet Used", "Real Paid", "Created At", "Application System ID", "Invoice System ID"],
  "CM KAMAL Portal Backup": ["Ref No", "Date", "Source", "Naam", "Mobile", "Pincode", "City", "District", "State", "Mata ka naam", "Gaon / Mohalla", "Fee", "Payment", "Status", "Work ID", "Copied At", "Application System ID"],
  "CM KAMAL Partner Commission": ["Ref No", "Naam", "Partner Code", "Partner", "Sale Amount", "Type", "Rate", "Commission", "Status", "Paid At", "Created At", "Application System ID", "Commission System ID"],
};

async function read(tab: string, range = "A1:Z") {
  const r = await sheets(`spreadsheets/${ID}/values/${encodeURIComponent(a1(tab, range))}?valueRenderOption=FORMATTED_VALUE`);
  if (!r.ok) return { ok: false as const, error: r.error };
  return { ok: true as const, values: ((r.body as { values?: unknown[][] })?.values ?? []).map((x) => x.map((c) => String(c ?? ""))) };
}

// Temporary, preview-only, never merged. Copies CM KAMAL payment, invoice and
// partner-commission rows into new tabs of the CM KAMAL sheet (append only,
// skipping ids already there), and reports counts. Existing tabs are untouched
// except the one row fix the caller names in the main tab.
export async function GET(request: NextRequest) {
  if (process.env.VERCEL_ENV !== "preview") return NextResponse.json({ error: "preview only" }, { status: 404 });
  const q = request.nextUrl.searchParams;
  const mode = q.get("mode") ?? "count";

  if (mode === "count") {
    const out: Record<string, unknown> = {};
    for (const tab of [MAIN, ...Object.keys(TABS)]) {
      const r = await read(tab);
      if (!r.ok) { out[tab] = { error: r.error }; continue; }
      const header = r.values[0] ?? [];
      const idCol = tab === MAIN ? header.indexOf("System ID") : header.length - 1;
      const ids = r.values.slice(1).map((x) => (x[idCol] ?? "").trim()).filter(Boolean);
      out[tab] = { rows: r.values.length - 1, ids: new Set(ids).size, idList: ids, header: tab === MAIN ? header : undefined };
    }
    return NextResponse.json({ ok: true, tabs: out });
  }

  if (mode === "append") {
    const tab = q.get("tab") ?? "";
    const header = TABS[tab];
    if (!header) return NextResponse.json({ ok: false, error: "unknown tab" }, { status: 400 });
    const text = Buffer.from(q.get("rows") ?? "", "base64url").toString("utf8");
    const md5 = createHash("md5").update(text).digest("hex");
    if (md5 !== q.get("md5")) return NextResponse.json({ ok: false, error: "checksum mismatch", md5 }, { status: 400 });
    const incoming = JSON.parse(text) as string[][];
    if (!incoming.every((r) => Array.isArray(r) && r.length === header.length)) return NextResponse.json({ ok: false, error: "row width" }, { status: 400 });

    let existing = await read(tab);
    if (!existing.ok) {
      const add = await sheets(`spreadsheets/${ID}:batchUpdate`, { method: "POST", body: JSON.stringify({ requests: [{ addSheet: { properties: { title: tab } } }] }) });
      if (!add.ok) return NextResponse.json({ ok: false, error: `addSheet: ${add.error}` }, { status: 500 });
      existing = { ok: true, values: [] };
    }
    if (!existing.values.length) {
      const put = await sheets(`spreadsheets/${ID}/values/${encodeURIComponent(a1(tab, "A1"))}?valueInputOption=RAW`, { method: "PUT", body: JSON.stringify({ values: [header] }) });
      if (!put.ok) return NextResponse.json({ ok: false, error: `header: ${put.error}` }, { status: 500 });
      existing = { ok: true, values: [header] };
    }
    const have = new Set(existing.values.slice(1).map((r) => (r[header.length - 1] ?? "").trim()));
    const toAdd = incoming.filter((r) => !have.has(r[header.length - 1]));
    if (toAdd.length) {
      const ap = await sheets(`spreadsheets/${ID}/values/${encodeURIComponent(a1(tab, "A1"))}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: "POST", body: JSON.stringify({ values: toAdd }) });
      if (!ap.ok) return NextResponse.json({ ok: false, error: ap.error }, { status: 500 });
    }
    return NextResponse.json({ ok: true, tab, received: incoming.length, appended: toAdd.length });
  }

  if (mode === "fix") {
    // Update Payment, Status and Sync of the main-tab row with this System ID.
    const id = q.get("id") ?? "";
    const pay = q.get("pay") ?? "";
    const status = q.get("status") ?? "";
    const r = await read(MAIN, "A1:S");
    if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: 500 });
    const header = r.values[0] ?? [];
    const col = (n: string) => header.findIndex((h) => h.trim().toLowerCase() === n.toLowerCase());
    const L = (i: number) => String.fromCharCode(65 + i);
    const ci = { id: col("System ID"), pay: col("Payment"), st: col("Status"), sync: col("Sync") };
    const idx = r.values.findIndex((x, i) => i > 0 && (x[ci.id] ?? "").trim() === id);
    if (idx < 1 || ci.pay < 0 || ci.st < 0) return NextResponse.json({ ok: false, error: "row not found", idx, header }, { status: 404 });
    const row = idx + 1;
    const data = [
      { range: a1(MAIN, `${L(ci.pay)}${row}`), values: [[pay]] },
      { range: a1(MAIN, `${L(ci.st)}${row}`), values: [[status]] },
    ];
    if (ci.sync >= 0) data.push({ range: a1(MAIN, `${L(ci.sync)}${row}`), values: [[`${pay}|${status}`]] });
    const up = await sheets(`spreadsheets/${ID}/values:batchUpdate`, {
      method: "POST",
      body: JSON.stringify({ valueInputOption: "RAW", data }),
    });
    if (!up.ok) return NextResponse.json({ ok: false, error: up.error }, { status: 500 });
    return NextResponse.json({ ok: true, row, before: [r.values[idx][ci.pay], r.values[idx][ci.st]] });
  }
  return NextResponse.json({ ok: false, error: "mode" }, { status: 400 });
}
