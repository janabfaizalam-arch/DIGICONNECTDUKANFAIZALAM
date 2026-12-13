import "server-only";

import { getGoogleAccessToken } from "@/lib/google";
import {
  SERVICE_SHEET_HEADERS,
  findApplicationRow,
  serviceSheetConfig,
  serviceSheetRow,
  type ServiceSheetConfig,
} from "@/lib/sheets/service-sheet-core";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

/**
 * Write one application into its service's own Google Sheet, if the service
 * has one (see service-sheet-core.ts). Called from the CRM sync queue, so it
 * runs on every create, payment and status change the CRM sheet already
 * follows. Best effort: it reports, never throws, and never fails the job.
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
  return encodeURIComponent(`'${tab.replace(/'/g, "''")}'!${range}`);
}

const LAST_COLUMN = String.fromCharCode(64 + SERVICE_SHEET_HEADERS.length);

/** The tab exists and row 1 carries the headers (only written when row 1 is empty). */
async function ensureTab(config: ServiceSheetConfig): Promise<SheetsResult> {
  const meta = await sheets(`spreadsheets/${config.spreadsheetId}?fields=sheets.properties.title`);
  if (!meta.ok) return meta;
  const titles = ((meta.body as { sheets?: Array<{ properties?: { title?: string } }> })?.sheets ?? []).map(
    (sheet) => sheet.properties?.title ?? "",
  );
  if (!titles.includes(config.tab)) {
    const added = await sheets(`spreadsheets/${config.spreadsheetId}:batchUpdate`, {
      method: "POST",
      body: JSON.stringify({ requests: [{ addSheet: { properties: { title: config.tab, gridProperties: { frozenRowCount: 1 } } } }] }),
    });
    if (!added.ok) return added;
  }

  const header = await sheets(`spreadsheets/${config.spreadsheetId}/values/${a1(config.tab, `A1:${LAST_COLUMN}1`)}`);
  if (!header.ok) return header;
  const existing = (header.body as { values?: string[][] })?.values?.[0] ?? [];
  if (existing.every((cell) => !String(cell ?? "").trim())) {
    return sheets(`spreadsheets/${config.spreadsheetId}/values/${a1(config.tab, `A1:${LAST_COLUMN}1`)}?valueInputOption=RAW`, {
      method: "PUT",
      body: JSON.stringify({ values: [Array.from(SERVICE_SHEET_HEADERS)] }),
    });
  }
  return header;
}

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

    const ready = await ensureTab(config);
    if (!ready.ok) return { ok: false, error: `sheet: ${ready.error}` };

    const column = await sheets(`spreadsheets/${config.spreadsheetId}/values/${a1(config.tab, "A:A")}`);
    if (!column.ok) return { ok: false, error: `sheet: ${column.error}` };
    const existingRow = findApplicationRow((column.body as { values?: string[][] })?.values ?? [], applicationId);

    const values = [serviceSheetRow(app as Record<string, unknown>)];
    const written = existingRow
      ? await sheets(
          `spreadsheets/${config.spreadsheetId}/values/${a1(config.tab, `A${existingRow}:${LAST_COLUMN}${existingRow}`)}?valueInputOption=RAW`,
          { method: "PUT", body: JSON.stringify({ values }) },
        )
      : // Appended after the last row of the table, hand-typed offline rows included.
        await sheets(
          `spreadsheets/${config.spreadsheetId}/values/${a1(config.tab, `A1:${LAST_COLUMN}1`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
          { method: "POST", body: JSON.stringify({ values }) },
        );
    if (!written.ok) return { ok: false, error: `sheet: ${written.error}` };
    return { ok: true, row: existingRow ?? undefined };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "unknown" };
  }
}
