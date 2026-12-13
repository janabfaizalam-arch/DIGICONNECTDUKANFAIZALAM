import "server-only";

import { getGoogleAccessToken } from "@/lib/google";
import {
  NOTES_COLUMN_INDEX,
  carryOverV1Rows,
  SERVICE_SHEET_COLUMNS,
  SERVICE_SHEET_HEADERS,
  SERVICE_SHEET_SUMMARY_TAB,
  SYSTEM_ID_COLUMN_INDEX,
  columnLetter,
  findApplicationRow,
  hasCurrentHeaders,
  isV1Layout,
  serviceSheetConfig,
  serviceSheetRow,
  summaryRows,
  type ServiceSheetConfig,
} from "@/lib/sheets/service-sheet-core";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

/**
 * Write one application into its service's own Google Sheet, if the service
 * has one (see service-sheet-core.ts). Called from the CRM sync queue, so it
 * runs on every create, payment and status change. Best effort: it reports,
 * never throws, and never fails the job.
 *
 * The first time it meets a tab (or an older layout) it lays the tab out:
 * headers, frozen header and Ref No, widths, banding, dropdowns for rows typed
 * by hand, colours for payment and status, a filter, and a Summary tab.
 */

type SheetsResult = { ok: true; body: unknown } | { ok: false; status: number; error: string };

async function sheets(path: string, init?: RequestInit): Promise<SheetsResult> {
  const token = await getGoogleAccessToken();
  if (!token.ok) return { ok: false, status: 0, error: token.error };
  const response = await fetch(`https://sheets.googleapis.com/v4/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token.accessToken}`, "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const raw = await response.text();
  let body: unknown = null;
  try {
    body = raw ? JSON.parse(raw) : null;
  } catch {
    body = raw;
  }
  if (!response.ok) {
    const message = (body as { error?: { message?: string } })?.error?.message ?? `HTTP ${response.status}`;
    return { ok: false, status: response.status, error: message };
  }
  return { ok: true, body };
}

function a1(tab: string, range: string): string {
  return `'${tab.replace(/'/g, "''")}'!${range}`;
}

const COLS = SERVICE_SHEET_HEADERS.length;
const LAST = columnLetter(COLS - 1);
const SYSTEM = columnLetter(SYSTEM_ID_COLUMN_INDEX);

/* ── Design ─────────────────────────────────────────────────────────────── */

type Rgb = { red: number; green: number; blue: number };
function hex(value: string): Rgb {
  const n = Number.parseInt(value.replace("#", ""), 16);
  return { red: ((n >> 16) & 255) / 255, green: ((n >> 8) & 255) / 255, blue: (n & 255) / 255 };
}

const INK = hex("#0F172A");
const HEADER_TEXT = hex("#FFFFFF");
const NOTES_HEADER = hex("#B45309");
const BAND = hex("#F8FAFC");
const WHITE = hex("#FFFFFF");

type Tone = { bg: string; fg: string };
const GREEN: Tone = { bg: "#DCFCE7", fg: "#166534" };
const AMBER: Tone = { bg: "#FEF3C7", fg: "#92400E" };
const RED: Tone = { bg: "#FEE2E2", fg: "#991B1B" };
const BLUE: Tone = { bg: "#DBEAFE", fg: "#1E40AF" };
const VIOLET: Tone = { bg: "#F3E8FF", fg: "#6B21A8" };
const INDIGO: Tone = { bg: "#E0E7FF", fg: "#3730A3" };

const TONES: Record<string, Array<[string, Tone]>> = {
  Payment: [
    ["Paid", GREEN],
    ["Cash", GREEN],
    ["Pending", AMBER],
    ["Failed", RED],
    ["Refunded", INDIGO],
  ],
  Status: [
    ["Completed", GREEN],
    ["Form jama", VIOLET],
    ["In progress", BLUE],
    ["Submitted", BLUE],
    ["Documents required", AMBER],
    ["Payment pending", AMBER],
    ["Payment failed", RED],
    ["Rejected", RED],
    ["Cancelled", RED],
  ],
};

type SheetMeta = {
  sheetId: number;
  title: string;
  gridProperties?: { rowCount?: number };
  bandedRanges?: Array<{ bandedRangeId: number }>;
  conditionalFormats?: unknown[];
};

function designRequests(meta: SheetMeta): unknown[] {
  const sheetId = meta.sheetId;
  const col = (header: string) => SERVICE_SHEET_HEADERS.indexOf(header);
  const range = (c0: number, c1: number, r0 = 1) => ({
    sheetId,
    startRowIndex: r0,
    startColumnIndex: c0,
    endColumnIndex: c1,
  });
  const requests: unknown[] = [];

  // Start clean: earlier banding and colour rules on this tab.
  for (const band of meta.bandedRanges ?? []) requests.push({ deleteBanding: { bandedRangeId: band.bandedRangeId } });
  for (let i = (meta.conditionalFormats ?? []).length - 1; i >= 0; i -= 1) {
    requests.push({ deleteConditionalFormatRule: { sheetId, index: i } });
  }

  requests.push(
    {
      updateSheetProperties: {
        properties: {
          sheetId,
          gridProperties: { frozenRowCount: 1, frozenColumnCount: 1, hideGridlines: true },
          tabColorStyle: { rgbColor: hex("#E8590C") },
        },
        fields: "gridProperties.frozenRowCount,gridProperties.frozenColumnCount,gridProperties.hideGridlines,tabColorStyle",
      },
    },
    // Body type: one family, one size, vertically centred, clipped not wrapped.
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 1, startColumnIndex: 0, endColumnIndex: COLS },
        cell: {
          userEnteredFormat: {
            textFormat: { fontFamily: "Roboto", fontSize: 10, foregroundColorStyle: { rgbColor: hex("#1E293B") } },
            verticalAlignment: "MIDDLE",
            wrapStrategy: "CLIP",
            padding: { left: 8, right: 8, top: 4, bottom: 4 },
          },
        },
        fields:
          "userEnteredFormat(textFormat.fontFamily,textFormat.fontSize,textFormat.foregroundColorStyle,verticalAlignment,wrapStrategy,padding)",
      },
    },
    // Header.
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: COLS },
        cell: {
          userEnteredFormat: {
            backgroundColorStyle: { rgbColor: INK },
            textFormat: { fontFamily: "Roboto", fontSize: 10, bold: true, foregroundColorStyle: { rgbColor: HEADER_TEXT } },
            verticalAlignment: "MIDDLE",
            horizontalAlignment: "LEFT",
            wrapStrategy: "CLIP",
            padding: { left: 8, right: 8, top: 6, bottom: 6 },
          },
        },
        fields: "userEnteredFormat(backgroundColorStyle,textFormat,verticalAlignment,horizontalAlignment,wrapStrategy,padding)",
      },
    },
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: NOTES_COLUMN_INDEX, endColumnIndex: NOTES_COLUMN_INDEX + 1 },
        cell: { userEnteredFormat: { backgroundColorStyle: { rgbColor: NOTES_HEADER } } },
        fields: "userEnteredFormat.backgroundColorStyle",
      },
    },
    { updateDimensionProperties: { range: { sheetId, dimension: "ROWS", startIndex: 0, endIndex: 1 }, properties: { pixelSize: 40 }, fields: "pixelSize" } },
    {
      updateDimensionProperties: {
        range: { sheetId, dimension: "ROWS", startIndex: 1, endIndex: Math.max(2, meta.gridProperties?.rowCount ?? 1000) },
        properties: { pixelSize: 30 },
        fields: "pixelSize",
      },
    },
    ...SERVICE_SHEET_COLUMNS.map((column, index) => ({
      updateDimensionProperties: {
        range: { sheetId, dimension: "COLUMNS", startIndex: index, endIndex: index + 1 },
        properties: { pixelSize: column.width, hiddenByUser: column.kind === "system" },
        fields: "pixelSize,hiddenByUser",
      },
    })),
    // Ref No reads like a code; the Fee is money; numbers stay as typed.
    {
      repeatCell: {
        range: range(col("Ref No"), col("Ref No") + 1),
        cell: { userEnteredFormat: { textFormat: { fontFamily: "Roboto Mono", fontSize: 10, bold: true, foregroundColorStyle: { rgbColor: INK } } } },
        fields: "userEnteredFormat.textFormat",
      },
    },
    {
      repeatCell: {
        range: range(col("Fee"), col("Fee") + 1),
        cell: { userEnteredFormat: { numberFormat: { type: "CURRENCY", pattern: "\"₹\"#,##0" }, horizontalAlignment: "RIGHT" } },
        fields: "userEnteredFormat(numberFormat,horizontalAlignment)",
      },
    },
    ...["Mobile", "Pincode"].map((header) => ({
      repeatCell: {
        range: range(col(header), col(header) + 1),
        cell: { userEnteredFormat: { numberFormat: { type: "TEXT" } } },
        fields: "userEnteredFormat.numberFormat",
      },
    })),
    {
      repeatCell: {
        range: range(col("Last updated"), col("Last updated") + 1),
        cell: { userEnteredFormat: { textFormat: { fontSize: 9, foregroundColorStyle: { rgbColor: hex("#64748B") } } } },
        fields: "userEnteredFormat.textFormat(fontSize,foregroundColorStyle)",
      },
    },
    {
      repeatCell: {
        range: range(NOTES_COLUMN_INDEX, NOTES_COLUMN_INDEX + 1),
        cell: { userEnteredFormat: { wrapStrategy: "WRAP" } },
        fields: "userEnteredFormat.wrapStrategy",
      },
    },
    // Quiet zebra rows, so a wide row is easy to follow.
    {
      addBanding: {
        bandedRange: {
          range: { sheetId, startRowIndex: 0, startColumnIndex: 0, endColumnIndex: COLS },
          rowProperties: {
            headerColorStyle: { rgbColor: INK },
            firstBandColorStyle: { rgbColor: WHITE },
            secondBandColorStyle: { rgbColor: BAND },
          },
        },
      },
    },
    // A thin rule under the header.
    {
      updateBorders: {
        range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: COLS },
        bottom: { style: "SOLID_MEDIUM", colorStyle: { rgbColor: hex("#E8590C") } },
      },
    },
    // Dropdowns for rows typed by hand; anything else is still accepted.
    ...SERVICE_SHEET_COLUMNS.flatMap((column, index) =>
      column.choices
        ? [
            {
              setDataValidation: {
                range: range(index, index + 1),
                rule: {
                  condition: { type: "ONE_OF_LIST", values: column.choices.map((value) => ({ userEnteredValue: value })) },
                  strict: false,
                  showCustomUi: true,
                },
              },
            },
          ]
        : [],
    ),
    // Payment and status read at a glance.
    ...Object.entries(TONES).flatMap(([header, tones]) =>
      tones.map(([value, tone], index) => ({
        addConditionalFormatRule: {
          index,
          rule: {
            ranges: [range(col(header), col(header) + 1)],
            booleanRule: {
              condition: { type: "TEXT_EQ", values: [{ userEnteredValue: value }] },
              format: {
                backgroundColorStyle: { rgbColor: hex(tone.bg) },
                textFormat: { bold: true, foregroundColorStyle: { rgbColor: hex(tone.fg) } },
              },
            },
          },
        },
      })),
    ),
    {
      addConditionalFormatRule: {
        index: 0,
        rule: {
          ranges: [range(col("Source"), col("Source") + 1)],
          booleanRule: {
            condition: { type: "TEXT_STARTS_WITH", values: [{ userEnteredValue: "Offline" }] },
            format: { textFormat: { foregroundColorStyle: { rgbColor: hex("#9A3412") } } },
          },
        },
      },
    },
    {
      addConditionalFormatRule: {
        index: 0,
        rule: {
          ranges: [range(col("Source"), col("Source") + 1)],
          booleanRule: {
            condition: { type: "TEXT_EQ", values: [{ userEnteredValue: "Online" }] },
            format: { textFormat: { foregroundColorStyle: { rgbColor: hex("#1D4ED8") } } },
          },
        },
      },
    },
    { setBasicFilter: { filter: { range: { sheetId, startRowIndex: 0, startColumnIndex: 0, endColumnIndex: COLS } } } },
  );
  return requests;
}

function summaryDesignRequests(sheetId: number, rowCount: number): unknown[] {
  return [
    {
      updateSheetProperties: {
        properties: { sheetId, gridProperties: { hideGridlines: true }, tabColorStyle: { rgbColor: INK } },
        fields: "gridProperties.hideGridlines,tabColorStyle",
      },
    },
    { updateDimensionProperties: { range: { sheetId, dimension: "COLUMNS", startIndex: 0, endIndex: 1 }, properties: { pixelSize: 24 }, fields: "pixelSize" } },
    { updateDimensionProperties: { range: { sheetId, dimension: "COLUMNS", startIndex: 1, endIndex: 2 }, properties: { pixelSize: 220 }, fields: "pixelSize" } },
    { updateDimensionProperties: { range: { sheetId, dimension: "COLUMNS", startIndex: 2, endIndex: 3 }, properties: { pixelSize: 150 }, fields: "pixelSize" } },
    { updateDimensionProperties: { range: { sheetId, dimension: "ROWS", startIndex: 0, endIndex: 3 + rowCount }, properties: { pixelSize: 34 }, fields: "pixelSize" } },
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 1, endColumnIndex: 3 },
        cell: { userEnteredFormat: { textFormat: { fontFamily: "Roboto", fontSize: 16, bold: true, foregroundColorStyle: { rgbColor: INK } } } },
        fields: "userEnteredFormat.textFormat",
      },
    },
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 3, endRowIndex: 3 + rowCount, startColumnIndex: 1, endColumnIndex: 2 },
        cell: { userEnteredFormat: { textFormat: { fontFamily: "Roboto", fontSize: 11, foregroundColorStyle: { rgbColor: hex("#475569") } }, verticalAlignment: "MIDDLE" } },
        fields: "userEnteredFormat(textFormat,verticalAlignment)",
      },
    },
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 3, endRowIndex: 3 + rowCount, startColumnIndex: 2, endColumnIndex: 3 },
        cell: {
          userEnteredFormat: {
            textFormat: { fontFamily: "Roboto", fontSize: 14, bold: true, foregroundColorStyle: { rgbColor: INK } },
            horizontalAlignment: "RIGHT",
            verticalAlignment: "MIDDLE",
          },
        },
        fields: "userEnteredFormat(textFormat,horizontalAlignment,verticalAlignment)",
      },
    },
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 2 + rowCount, endRowIndex: 3 + rowCount, startColumnIndex: 2, endColumnIndex: 3 },
        cell: { userEnteredFormat: { numberFormat: { type: "CURRENCY", pattern: "\"₹\"#,##0" }, textFormat: { foregroundColorStyle: { rgbColor: hex("#166534") }, bold: true, fontSize: 14 } } },
        fields: "userEnteredFormat(numberFormat,textFormat)",
      },
    },
    {
      addBanding: {
        bandedRange: {
          range: { sheetId, startRowIndex: 3, endRowIndex: 3 + rowCount, startColumnIndex: 1, endColumnIndex: 3 },
          rowProperties: { firstBandColorStyle: { rgbColor: WHITE }, secondBandColorStyle: { rgbColor: BAND } },
        },
      },
    },
    {
      updateBorders: {
        range: { sheetId, startRowIndex: 3, endRowIndex: 3 + rowCount, startColumnIndex: 1, endColumnIndex: 3 },
        top: { style: "SOLID", colorStyle: { rgbColor: hex("#E2E8F0") } },
        bottom: { style: "SOLID", colorStyle: { rgbColor: hex("#E2E8F0") } },
        left: { style: "SOLID", colorStyle: { rgbColor: hex("#E2E8F0") } },
        right: { style: "SOLID", colorStyle: { rgbColor: hex("#E2E8F0") } },
        innerHorizontal: { style: "SOLID", colorStyle: { rgbColor: hex("#F1F5F9") } },
      },
    },
  ];
}

/* ── Layout ─────────────────────────────────────────────────────────────── */

/** Tabs already checked this instance, so a busy queue does not re-read them. */
const readyTabs = new Map<string, number>();
const READY_TTL_MS = 10 * 60 * 1000;

async function readMeta(spreadsheetId: string): Promise<{ ok: true; sheets: SheetMeta[] } | { ok: false; error: string }> {
  const meta = await sheets(
    `spreadsheets/${spreadsheetId}?fields=sheets(properties(sheetId,title,gridProperties(rowCount)),bandedRanges(bandedRangeId),conditionalFormats(ranges))`,
  );
  if (!meta.ok) return { ok: false, error: meta.error };
  const list = ((meta.body as { sheets?: Array<{ properties: { sheetId: number; title: string; gridProperties?: { rowCount?: number } }; bandedRanges?: Array<{ bandedRangeId: number }>; conditionalFormats?: unknown[] }> })?.sheets ?? []).map(
    (sheet) => ({ ...sheet.properties, bandedRanges: sheet.bandedRanges, conditionalFormats: sheet.conditionalFormats }),
  );
  return { ok: true, sheets: list };
}

async function batchUpdate(spreadsheetId: string, requests: unknown[]): Promise<SheetsResult> {
  return sheets(`spreadsheets/${spreadsheetId}:batchUpdate`, { method: "POST", body: JSON.stringify({ requests }) });
}

async function ensureLayout(
  config: ServiceSheetConfig,
): Promise<{ ok: true; rebuilt: boolean; carried: string[][] } | { ok: false; error: string }> {
  const key = `${config.spreadsheetId}:${config.tab}`;
  const checked = readyTabs.get(key);
  if (checked && Date.now() - checked < READY_TTL_MS) return { ok: true, rebuilt: false, carried: [] };

  let meta = await readMeta(config.spreadsheetId);
  if (!meta.ok) return meta;
  if (!meta.sheets.some((sheet) => sheet.title === config.tab)) {
    const added = await batchUpdate(config.spreadsheetId, [{ addSheet: { properties: { title: config.tab } } }]);
    if (!added.ok) return { ok: false, error: added.error };
    meta = await readMeta(config.spreadsheetId);
    if (!meta.ok) return meta;
  }
  const tab = meta.sheets.find((sheet) => sheet.title === config.tab);
  if (!tab) return { ok: false, error: "tab not found" };

  const header = await sheets(`spreadsheets/${config.spreadsheetId}/values/${encodeURIComponent(a1(config.tab, `A1:${LAST}1`))}`);
  if (!header.ok) return { ok: false, error: header.error };
  const headerRow = (header.body as { values?: unknown[][] })?.values?.[0] ?? [];

  let rebuilt = false;
  let carried: string[][] = [];
  if (!hasCurrentHeaders(headerRow)) {
    rebuilt = true;
    const empty = headerRow.every((cell) => !String(cell ?? "").trim());
    if (isV1Layout(headerRow)) {
      // The system's own v1 rows are rewritten by the backfill; rows typed by
      // hand are kept and moved under the new headings.
      const old = await sheets(`spreadsheets/${config.spreadsheetId}/values/${encodeURIComponent(a1(config.tab, "A1:P"))}`);
      if (!old.ok) return { ok: false, error: old.error };
      carried = carryOverV1Rows((old.body as { values?: unknown[][] })?.values ?? []);
      const cleared = await sheets(
        `spreadsheets/${config.spreadsheetId}/values/${encodeURIComponent(a1(config.tab, "A1:Z"))}:clear`,
        { method: "POST", body: "{}" },
      );
      if (!cleared.ok) return { ok: false, error: cleared.error };
    } else if (!empty) {
      return { ok: false, error: `Tab "${config.tab}" row 1 has other headings; not overwriting it.` };
    }

    const wrote = await sheets(
      `spreadsheets/${config.spreadsheetId}/values/${encodeURIComponent(a1(config.tab, `A1:${LAST}1`))}?valueInputOption=RAW`,
      { method: "PUT", body: JSON.stringify({ values: [SERVICE_SHEET_HEADERS] }) },
    );
    if (!wrote.ok) return { ok: false, error: wrote.error };

    const designed = await batchUpdate(config.spreadsheetId, designRequests(tab));
    // Looks only: a design error must never stop the data from syncing.
    if (!designed.ok) console.error("[service-sheet] design_failed", { error: designed.error });

    await ensureSummary(config, meta.sheets);
  }

  readyTabs.set(key, Date.now());
  return { ok: true, rebuilt, carried };
}

/** A small dashboard next to the data: counts and fees, live formulas. */
async function ensureSummary(config: ServiceSheetConfig, existing: SheetMeta[]): Promise<void> {
  const title = `${config.tab} ${SERVICE_SHEET_SUMMARY_TAB}`.slice(0, 90);
  if (existing.some((sheet) => sheet.title === title)) return;
  const added = await batchUpdate(config.spreadsheetId, [{ addSheet: { properties: { title } } }]);
  if (!added.ok) {
    console.error("[service-sheet] summary_add_failed", { error: added.error });
    return;
  }
  const sheetId = (added.body as { replies?: Array<{ addSheet?: { properties?: { sheetId?: number } } }> })?.replies?.[0]?.addSheet?.properties
    ?.sheetId;
  if (sheetId == null) return;

  const rows = summaryRows(config.tab);
  const values = [
    ["", ""],
    [`${config.tab} — Summary`, ""],
    ["", ""],
    ...rows.map(([label, formula]) => [label, formula]),
  ];
  const wrote = await sheets(
    `spreadsheets/${config.spreadsheetId}/values/${encodeURIComponent(a1(title, `B1:C${values.length}`))}?valueInputOption=USER_ENTERED`,
    { method: "PUT", body: JSON.stringify({ values }) },
  );
  if (!wrote.ok) {
    console.error("[service-sheet] summary_write_failed", { error: wrote.error });
    return;
  }
  const designed = await batchUpdate(config.spreadsheetId, summaryDesignRequests(sheetId, rows.length));
  if (!designed.ok) console.error("[service-sheet] summary_design_failed", { error: designed.error });
}

/* ── Sync ───────────────────────────────────────────────────────────────── */

export async function syncApplicationToServiceSheet(
  applicationId: string,
): Promise<{ ok: true; skipped?: boolean; row?: number } | { ok: false; error: string }> {
  try {
    const supabase = getSupabaseAdmin();
    if (!supabase) return { ok: false, error: "Supabase admin unavailable" };

    const { data: app, error } = await supabase.from("applications").select("*").eq("id", applicationId).maybeSingle();
    if (error || !app) return { ok: false, error: error?.message ?? "Application not found" };
    const slug = String(app.service_slug ?? "");
    if (!slug) return { ok: true, skipped: true };

    const { data: service } = await supabase.from("services").select("metadata").eq("slug", slug).maybeSingle();
    const config = serviceSheetConfig(service?.metadata);
    if (!config) return { ok: true, skipped: true };

    const ready = await ensureLayout(config);
    if (!ready.ok) return { ok: false, error: `sheet: ${ready.error}` };

    // A tab laid out just now starts empty: fill it with every application of
    // this service, oldest first, in one write.
    if (ready.rebuilt) {
      const { data: all, error: listError } = await supabase
        .from("applications")
        .select("*")
        .eq("service_slug", slug)
        .order("created_at", { ascending: true })
        .limit(2000);
      if (listError) return { ok: false, error: listError.message };
      const rows: Array<Array<string | number>> = [
        ...(all ?? []).map((item) => serviceSheetRow(item as Record<string, unknown>).map((cell) => cell ?? "")),
        ...ready.carried,
      ];
      if (!rows.length) return { ok: true };
      const filled = await sheets(
        `spreadsheets/${config.spreadsheetId}/values/${encodeURIComponent(a1(config.tab, `A2:${LAST}${rows.length + 1}`))}?valueInputOption=RAW`,
        { method: "PUT", body: JSON.stringify({ values: rows }) },
      );
      return filled.ok ? { ok: true } : { ok: false, error: `sheet: ${filled.error}` };
    }

    const ids = await sheets(`spreadsheets/${config.spreadsheetId}/values/${encodeURIComponent(a1(config.tab, `${SYSTEM}:${SYSTEM}`))}`);
    if (!ids.ok) return { ok: false, error: `sheet: ${ids.error}` };
    const existingRow = findApplicationRow((ids.body as { values?: string[][] })?.values ?? [], applicationId);

    const row = serviceSheetRow(app as Record<string, unknown>);
    const beforeNotes = row.slice(0, NOTES_COLUMN_INDEX);
    const afterNotes = row.slice(NOTES_COLUMN_INDEX + 1);

    const written = existingRow
      ? // Two ranges, so the team's notes in between are never overwritten.
        await sheets(`spreadsheets/${config.spreadsheetId}/values:batchUpdate`, {
          method: "POST",
          body: JSON.stringify({
            valueInputOption: "RAW",
            data: [
              { range: a1(config.tab, `A${existingRow}:${columnLetter(NOTES_COLUMN_INDEX - 1)}${existingRow}`), values: [beforeNotes] },
              { range: a1(config.tab, `${columnLetter(NOTES_COLUMN_INDEX + 1)}${existingRow}:${LAST}${existingRow}`), values: [afterNotes] },
            ],
          }),
        })
      : // Below the last row of the table, hand-typed offline rows included.
        await sheets(
          `spreadsheets/${config.spreadsheetId}/values/${encodeURIComponent(a1(config.tab, `A1:${LAST}1`))}:append?valueInputOption=RAW&insertDataOption=OVERWRITE`,
          { method: "POST", body: JSON.stringify({ values: [row.map((cell) => cell ?? "")] }) },
        );
    if (!written.ok) return { ok: false, error: `sheet: ${written.error}` };
    return { ok: true, row: existingRow ?? undefined };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "unknown" };
  }
}

