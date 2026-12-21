import "server-only";

import { a1, sheets } from "@/lib/sheets/service-sheet";
import {
  KAMAL_SHEET_DESIGN,
  KAMAL_SHEET_HEADERS,
  KAMAL_SHEET_STATUSES,
  remapKamalRows,
} from "@/lib/whatsapp/kamal-bot-core";

/**
 * The "WhatsApp Bot" tab of the team's CM KAMAL sheet: one row per form the
 * bot collects. The first save after a design change rearranges the rows
 * already there into the current columns and applies the look (header,
 * widths, Status dropdown, colours); later saves only append.
 */

/** The team's CM KAMAL sheet; the bot writes to its own tab there. */
const DEFAULT_SHEET_ID = "1PtVgDQX-JCS0SHWI4_4bsC1mPdxcWRWLTFAz3U9CZlg";
const TAB = "WhatsApp Bot";
const DESIGN_KEY = "kamal_whatsapp_bot_design";

type Rgb = { red: number; green: number; blue: number };
function hex(value: string): Rgb {
  const n = Number.parseInt(value.replace("#", ""), 16);
  return { red: ((n >> 16) & 255) / 255, green: ((n >> 8) & 255) / 255, blue: (n & 255) / 255 };
}

type TabMeta = {
  sheetId: number;
  title: string;
  rowCount: number;
  bandedRanges: Array<{ bandedRangeId: number }>;
  conditionalFormats: unknown[];
  developerMetadata: Array<{ metadataId: number; metadataKey?: string; metadataValue?: string }>;
};

const COLS = KAMAL_SHEET_HEADERS.length;
const col = (header: (typeof KAMAL_SHEET_HEADERS)[number]) => KAMAL_SHEET_HEADERS.indexOf(header);

/** Column widths in pixels, by header. */
const WIDTHS: Record<(typeof KAMAL_SHEET_HEADERS)[number], number> = {
  Date: 120,
  "Track ID": 100,
  Status: 110,
  Naam: 160,
  "Pati ka naam": 150,
  Mobile: 110,
  Aadhaar: 120,
  EPIC: 110,
  District: 110,
  Tehsil: 120,
  "Gaon / Mohalla": 170,
  PIN: 70,
  Vaivahik: 100,
  Varg: 70,
  "EPIC check ₹5": 140,
  "DBT check ₹20": 140,
  "Team note": 220,
  WhatsApp: 110,
};

function spreadsheetId(): string {
  return process.env.KAMAL_YOJANA_SHEET_ID?.trim() || DEFAULT_SHEET_ID;
}

async function readTab(id: string): Promise<{ ok: true; tab: TabMeta | null } | { ok: false; error: string }> {
  const res = await sheets(
    `spreadsheets/${id}?fields=sheets(properties(sheetId,title,gridProperties(rowCount)),bandedRanges(bandedRangeId),conditionalFormats(ranges),developerMetadata(metadataId,metadataKey,metadataValue))`,
  );
  if (!res.ok) return { ok: false, error: res.error };
  const list = (res.body as { sheets?: Array<Record<string, unknown>> })?.sheets ?? [];
  for (const sheet of list) {
    const p = sheet.properties as { sheetId: number; title: string; gridProperties?: { rowCount?: number } };
    if (p.title !== TAB) continue;
    return {
      ok: true,
      tab: {
        sheetId: p.sheetId,
        title: p.title,
        rowCount: p.gridProperties?.rowCount ?? 1000,
        bandedRanges: (sheet.bandedRanges as TabMeta["bandedRanges"]) ?? [],
        conditionalFormats: (sheet.conditionalFormats as unknown[]) ?? [],
        developerMetadata: (sheet.developerMetadata as TabMeta["developerMetadata"]) ?? [],
      },
    };
  }
  return { ok: true, tab: null };
}

const batch = (id: string, requests: unknown[]) =>
  sheets(`spreadsheets/${id}:batchUpdate`, { method: "POST", body: JSON.stringify({ requests }) });

function designRequests(tab: TabMeta): unknown[] {
  const sheetId = tab.sheetId;
  const rows = Math.max(tab.rowCount, 1000);
  const column = (c: number) => ({ sheetId, startRowIndex: 1, endRowIndex: rows, startColumnIndex: c, endColumnIndex: c + 1 });
  const requests: unknown[] = [];

  for (const band of tab.bandedRanges) requests.push({ deleteBanding: { bandedRangeId: band.bandedRangeId } });
  for (let i = tab.conditionalFormats.length - 1; i >= 0; i -= 1) requests.push({ deleteConditionalFormatRule: { sheetId, index: i } });
  for (const item of tab.developerMetadata) {
    if (item.metadataKey !== DESIGN_KEY) continue;
    requests.push({ deleteDeveloperMetadata: { dataFilter: { developerMetadataLookup: { metadataId: item.metadataId } } } });
  }

  requests.push(
    {
      updateSheetProperties: {
        properties: { sheetId, gridProperties: { frozenRowCount: 1, frozenColumnCount: 4, rowCount: rows }, tabColorStyle: { rgbColor: hex("#16A34A") } },
        fields: "gridProperties.frozenRowCount,gridProperties.frozenColumnCount,gridProperties.rowCount,tabColorStyle",
      },
    },
    // Body: one font, centred vertically, clipped; numbers kept as typed text.
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 1, endRowIndex: rows, startColumnIndex: 0, endColumnIndex: COLS },
        cell: {
          userEnteredFormat: {
            textFormat: { fontFamily: "Roboto", fontSize: 10, foregroundColorStyle: { rgbColor: hex("#1E293B") } },
            verticalAlignment: "MIDDLE",
            wrapStrategy: "CLIP",
            numberFormat: { type: "TEXT" },
            padding: { left: 6, right: 6, top: 3, bottom: 3 },
          },
        },
        fields: "userEnteredFormat(textFormat,verticalAlignment,wrapStrategy,numberFormat,padding)",
      },
    },
    // Header: dark green, white bold.
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: COLS },
        cell: {
          userEnteredFormat: {
            backgroundColorStyle: { rgbColor: hex("#166534") },
            textFormat: { fontFamily: "Roboto", fontSize: 10, bold: true, foregroundColorStyle: { rgbColor: hex("#FFFFFF") } },
            verticalAlignment: "MIDDLE",
            horizontalAlignment: "LEFT",
            wrapStrategy: "CLIP",
            padding: { left: 6, right: 6, top: 6, bottom: 6 },
          },
        },
        fields: "userEnteredFormat(backgroundColorStyle,textFormat,verticalAlignment,horizontalAlignment,wrapStrategy,padding)",
      },
    },
    { updateDimensionProperties: { range: { sheetId, dimension: "ROWS", startIndex: 0, endIndex: 1 }, properties: { pixelSize: 36 }, fields: "pixelSize" } },
    { updateDimensionProperties: { range: { sheetId, dimension: "ROWS", startIndex: 1, endIndex: rows }, properties: { pixelSize: 28 }, fields: "pixelSize" } },
    ...KAMAL_SHEET_HEADERS.map((header, index) => ({
      updateDimensionProperties: {
        range: { sheetId, dimension: "COLUMNS", startIndex: index, endIndex: index + 1 },
        properties: { pixelSize: WIDTHS[header] },
        fields: "pixelSize",
      },
    })),
    // Name in bold; Aadhaar and EPIC in a fixed-width font, easy to read out.
    {
      repeatCell: {
        range: column(col("Naam")),
        cell: { userEnteredFormat: { textFormat: { bold: true } } },
        fields: "userEnteredFormat.textFormat.bold",
      },
    },
    ...(["Aadhaar", "EPIC", "Mobile"] as const).map((h) => ({
      repeatCell: {
        range: column(col(h)),
        cell: { userEnteredFormat: { textFormat: { fontFamily: "Roboto Mono" } } },
        fields: "userEnteredFormat.textFormat.fontFamily",
      },
    })),
    {
      repeatCell: {
        range: column(col("Team note")),
        cell: { userEnteredFormat: { wrapStrategy: "WRAP" } },
        fields: "userEnteredFormat.wrapStrategy",
      },
    },
    {
      repeatCell: {
        range: column(col("Track ID")),
        cell: { userEnteredFormat: { textFormat: { fontFamily: "Roboto Mono", bold: true, foregroundColorStyle: { rgbColor: hex("#166534") } } } },
        fields: "userEnteredFormat.textFormat(fontFamily,bold,foregroundColorStyle)",
      },
    },
    ...(["WhatsApp"] as const).map((h) => ({
      repeatCell: {
        range: column(col(h)),
        cell: { userEnteredFormat: { textFormat: { fontSize: 9, foregroundColorStyle: { rgbColor: hex("#64748B") } } } },
        fields: "userEnteredFormat.textFormat(fontSize,foregroundColorStyle)",
      },
    })),
    // Status: a dropdown the team updates as they work.
    {
      setDataValidation: {
        range: column(col("Status")),
        rule: {
          condition: { type: "ONE_OF_LIST", values: KAMAL_SHEET_STATUSES.map((v) => ({ userEnteredValue: v })) },
          showCustomUi: true,
          strict: false,
        },
      },
    },
    // Quiet zebra rows.
    {
      addBanding: {
        bandedRange: {
          range: { sheetId, startRowIndex: 0, endRowIndex: rows, startColumnIndex: 0, endColumnIndex: COLS },
          rowProperties: {
            headerColorStyle: { rgbColor: hex("#166534") },
            firstBandColorStyle: { rgbColor: hex("#FFFFFF") },
            secondBandColorStyle: { rgbColor: hex("#F8FAFC") },
          },
        },
      },
    },
    { createDeveloperMetadata: { developerMetadata: { metadataKey: DESIGN_KEY, metadataValue: KAMAL_SHEET_DESIGN, location: { sheetId }, visibility: "DOCUMENT" } } },
  );

  // Colours: status and the two fee checks.
  const tone = (c: number, text: string, bg: string, fg: string) => ({
    addConditionalFormatRule: {
      index: 0,
      rule: {
        ranges: [column(c)],
        booleanRule: {
          condition: { type: "TEXT_EQ", values: [{ userEnteredValue: text }] },
          format: { backgroundColorStyle: { rgbColor: hex(bg) }, textFormat: { foregroundColorStyle: { rgbColor: hex(fg) }, bold: true } },
        },
      },
    },
  });
  const status = col("Status");
  requests.push(
    tone(status, "New", "#DBEAFE", "#1E40AF"),
    tone(status, "Call kiya", "#FEF3C7", "#92400E"),
    tone(status, "OTP mila", "#F3E8FF", "#6B21A8"),
    tone(status, "Form bhara", "#DCFCE7", "#166534"),
    tone(status, "Reject", "#FEE2E2", "#991B1B"),
  );
  for (const fee of [col("EPIC check ₹5"), col("DBT check ₹20")]) {
    requests.push(tone(fee, "Paid", "#DCFCE7", "#166534"), tone(fee, "Link bheja, unpaid", "#FEF3C7", "#92400E"));
  }
  return requests;
}

/** Make the tab, or bring an older one up to the current columns and look. */
async function ensureTab(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  let read = await readTab(id);
  if (!read.ok) return read;
  if (!read.tab) {
    const added = await batch(id, [{ addSheet: { properties: { title: TAB } } }]);
    if (!added.ok) return { ok: false, error: added.error };
    read = await readTab(id);
    if (!read.ok) return read;
    if (!read.tab) return { ok: false, error: "tab not created" };
  }
  const tab = read.tab;
  const version = tab.developerMetadata.find((m) => m.metadataKey === DESIGN_KEY)?.metadataValue;
  if (version === KAMAL_SHEET_DESIGN) return { ok: true };

  // Carry the rows already there into the current columns.
  const range = encodeURIComponent(a1(TAB, "A1:Z"));
  const current = await sheets(`spreadsheets/${id}/values/${range}`);
  if (!current.ok) return { ok: false, error: current.error };
  const values = ((current.body as { values?: string[][] })?.values ?? []).map((r) => r.map((c) => String(c ?? "")));
  const [oldHeader = [], ...oldRows] = values;
  const rows = remapKamalRows(oldHeader, oldRows);

  const cleared = await sheets(`spreadsheets/${id}/values/${range}:clear`, { method: "POST", body: "{}" });
  if (!cleared.ok) return { ok: false, error: cleared.error };
  const written = await sheets(`spreadsheets/${id}/values/${encodeURIComponent(a1(TAB, "A1"))}?valueInputOption=RAW`, {
    method: "PUT",
    body: JSON.stringify({ values: [[...KAMAL_SHEET_HEADERS], ...rows] }),
  });
  if (!written.ok) return { ok: false, error: written.error };

  const designed = await batch(id, designRequests(tab));
  // The rows are in place even if the look failed; say so and carry on.
  if (!designed.ok) console.warn("[kamal-sheet] design_failed", { error: designed.error });
  return { ok: true };
}

/** Add one form to the team's sheet. */
export async function appendKamalRow(row: string[]): Promise<{ ok: true } | { ok: false; error: string }> {
  const id = spreadsheetId();
  const ready = await ensureTab(id);
  if (!ready.ok) return ready;
  const appended = await sheets(
    `spreadsheets/${id}/values/${encodeURIComponent(a1(TAB, "A1"))}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    { method: "POST", body: JSON.stringify({ values: [row] }) },
  );
  return appended.ok ? { ok: true } : { ok: false, error: appended.error };
}
