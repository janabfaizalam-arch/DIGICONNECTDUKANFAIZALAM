/**
 * A service's own Google Sheet — the pure part.
 *
 * Some services (CM KAMAL Yojana first) keep a sheet the team works from:
 * every application the system knows about, online or entered offline in
 * admin, lands there as one row, and the team adds paper-form entries by hand
 * in the same tab.
 *
 * Each system row carries the application's database id in the hidden last
 * column ("System ID"); that is the only key the system matches on. A row
 * typed by hand has no System ID, so it is never matched and never rewritten.
 * "Team Notes" is never written by the system either, on any row.
 *
 * Configured per service in `services.metadata`:
 *   google_sheet_id   the spreadsheet id (or its URL)
 *   google_sheet_tab  the tab name, default "Applications"
 */

import { applicationReference } from "@/lib/applications/reference";

export const SERVICE_SHEET_DEFAULT_TAB = "Applications";
export const SERVICE_SHEET_SUMMARY_TAB = "Summary";

/** Bumped when the layout changes, so an older tab is rebuilt once. */
export const SERVICE_SHEET_LAYOUT_VERSION = 2;
/** Bump to re-apply the look (and refresh every system row) on the next sync. */
export const SERVICE_SHEET_DESIGN_VERSION = "4";
export const SERVICE_SHEET_DESIGN_KEY = "dc_service_sheet_design";

export type SheetColumn = {
  header: string;
  /** Pixel width. */
  width: number;
  kind?: "text" | "money" | "date" | "phone" | "notes" | "system";
  /** Dropdown choices offered when a row is typed by hand. */
  choices?: string[];
};

export const SOURCE_CHOICES = ["Online", "Online (DC Partner)", "Offline (Office)", "Offline (Agent)", "Offline (Camp)"];
export const PAYMENT_CHOICES = ["Unpaid", "Paid", "Cash", "Failed"];
export const STATUS_CHOICES = [
  "Payment pending",
  "Submitted",
  "Documents required",
  "In progress",
  "Form jama",
  "Objection",
  "Completed",
  "Cancelled",
];

export const SERVICE_SHEET_COLUMNS: SheetColumn[] = [
  { header: "Ref No", width: 150 },
  { header: "Date", width: 92, kind: "date" },
  { header: "Source", width: 140, choices: SOURCE_CHOICES },
  { header: "Naam", width: 170 },
  { header: "Mobile", width: 112, kind: "phone" },
  { header: "Pincode", width: 82, kind: "phone" },
  { header: "City", width: 130 },
  { header: "District", width: 120 },
  { header: "State", width: 120 },
  { header: "Mata ka naam", width: 150 },
  { header: "Gaon / Mohalla", width: 180 },
  { header: "Fee", width: 72, kind: "money" },
  { header: "Payment", width: 96, choices: PAYMENT_CHOICES },
  { header: "Status", width: 150, choices: STATUS_CHOICES },
  { header: "Work ID", width: 160 },
  { header: "Last updated", width: 150 },
  { header: "Team Notes", width: 260, kind: "notes" },
  { header: "System ID", width: 120, kind: "system" },
  // What the system last wrote in Payment|Status, so a person's change is
  // told apart from a change made in the admin panel.
  { header: "Sync", width: 120, kind: "system" },
];

export const SERVICE_SHEET_HEADERS = SERVICE_SHEET_COLUMNS.map((column) => column.header);
export const NOTES_COLUMN_INDEX = SERVICE_SHEET_HEADERS.indexOf("Team Notes");
export const SYSTEM_ID_COLUMN_INDEX = SERVICE_SHEET_HEADERS.indexOf("System ID");
export const SYNC_COLUMN_INDEX = SERVICE_SHEET_HEADERS.indexOf("Sync");
export const sheetColumn = (header: string) => SERVICE_SHEET_HEADERS.indexOf(header);

export function columnLetter(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export type ServiceSheetConfig = { spreadsheetId: string; tab: string };

/** A spreadsheet id, or the full URL someone pasted. */
export function parseSpreadsheetId(value: unknown): string | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const fromUrl = raw.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/);
  const id = fromUrl ? fromUrl[1] : raw;
  return /^[A-Za-z0-9_-]{20,}$/.test(id) ? id : null;
}

export function serviceSheetConfig(metadata: unknown): ServiceSheetConfig | null {
  if (!metadata || typeof metadata !== "object") return null;
  const meta = metadata as Record<string, unknown>;
  const spreadsheetId = parseSpreadsheetId(meta.google_sheet_id);
  if (!spreadsheetId) return null;
  const tab = String(meta.google_sheet_tab ?? "").trim() || SERVICE_SHEET_DEFAULT_TAB;
  return { spreadsheetId, tab };
}

type AnyRecord = Record<string, unknown>;

function record(value: unknown): AnyRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as AnyRecord) : {};
}

function text(value: unknown): string {
  return value == null ? "" : String(value).trim();
}

/** Online when the customer applied themselves; who entered it otherwise. */
export function applicationSourceLabel(app: AnyRecord): string {
  // DC partners apply through their online portal.
  if (text(app.agency_partner_id)) return "Online (DC Partner)";
  const role = text(app.submitted_by_role).toLowerCase();
  const source = [app.application_source, app.source, app.source_channel].map((v) => text(v).toLowerCase()).join(" ");
  if (role === "customer" || source.includes("customer_self") || source.includes("online")) return "Online";
  if (role === "admin" || role === "staff" || source.includes("walk")) return "Offline (Office)";
  if (role === "agent" || text(app.agent_id) || text(app.created_by_agent_id)) return "Offline (Agent)";
  return "Online";
}

const PAYMENT_LABELS: Record<string, string> = {
  paid: "Paid",
  captured: "Paid",
  success: "Paid",
  verified: "Paid",
  pending: "Unpaid",
  unpaid: "Unpaid",
  created: "Unpaid",
  submitted: "Unpaid",
  rejected: "Failed",
  failed: "Failed",
  refunded: "Refunded",
};

const STATUS_LABELS: Record<string, string> = {
  payment_pending: "Payment pending",
  payment_failed: "Payment failed",
  submitted: "Submitted",
  pending: "Submitted",
  in_progress: "In progress",
  processing: "In progress",
  under_review: "In progress",
  documents_required: "Documents required",
  document_pending: "Documents required",
  documents_pending: "Documents required",
  payment_success: "Submitted",
  submitted_to_department: "Form jama",
  under_government_review: "Form jama",
  objection: "Objection",
  completed: "Completed",
  delivered: "Completed",
  rejected: "Rejected",
  cancelled: "Cancelled",
};

export function paymentLabel(app: AnyRecord): string {
  const label = humanize(text(app.payment_status), PAYMENT_LABELS);
  if (label === "Paid" && text(record(app.metadata).payment_method).toLowerCase() === "cash") return "Cash";
  return label;
}

export function statusLabel(app: AnyRecord): string {
  return humanize(text(app.status), STATUS_LABELS);
}

/** A Status the team picked in the sheet, as the application status it means. */
export function sheetStatusToDb(label: string): string | null {
  const map: Record<string, string> = {
    "payment pending": "payment_pending",
    submitted: "submitted",
    "documents required": "documents_required",
    "in progress": "in_progress",
    "form jama": "submitted_to_department",
    objection: "objection",
    completed: "completed",
    cancelled: "cancelled",
  };
  return map[label.trim().toLowerCase()] ?? null;
}

/** A Payment the team picked in the sheet. */
export function sheetPaymentToDb(label: string): { status: string; cash: boolean } | null {
  const key = label.trim().toLowerCase();
  if (key === "paid") return { status: "paid", cash: false };
  if (key === "cash") return { status: "paid", cash: true };
  if (key === "unpaid" || key === "pending") return { status: "pending", cash: false };
  if (key === "failed") return { status: "failed", cash: false };
  return null;
}

function humanize(value: string, labels: Record<string, string>): string {
  const key = value.toLowerCase();
  if (labels[key]) return labels[key];
  return value ? value.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : "";
}

/** An answer the apply form stored under its question, matched loosely. */
function answer(form: AnyRecord, ...labels: string[]): string {
  const wanted = labels.map((l) => l.toLowerCase());
  for (const [key, value] of Object.entries(form)) {
    if (wanted.includes(key.toLowerCase().trim())) return text(value);
  }
  return "";
}

function titleCase(value: string): string {
  if (!value || value !== value.toUpperCase()) return value;
  return value.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * The sheet row for one application, in SERVICE_SHEET_COLUMNS order.
 * The Team Notes cell is `null`: the writer skips it, so notes survive.
 */
export function serviceSheetRow(app: AnyRecord, now: Date = new Date()): Array<string | number | null> {
  const form = record(app.form_data);
  const details = record(app.customer_details);
  const pick = (...keys: string[]) => {
    for (const key of keys) {
      const value = text(details[key]) || text(form[key]);
      if (value) return value;
    }
    return "";
  };

  const created = text(app.created_at);
  const date = created
    ? new Date(created).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "2-digit", year: "numeric" })
    : "";
  const fee = Number(app.total_amount ?? app.amount);

  const row: Array<string | number | null> = [
    applicationReference({ id: text(app.id), service_name: text(app.service_name), created_at: created || null }),
    date,
    applicationSourceLabel(app),
    pick("name", "full_name") || text(app.customer_name),
    pick("mobile") || text(app.customer_mobile),
    pick("pincode"),
    titleCase(pick("city")),
    titleCase(pick("district")),
    titleCase(pick("state")),
    answer(form, "Mata ka naam", "mother_name", "mother name", "Mother's name"),
    pick("address", "full_address"),
    Number.isFinite(fee) ? fee : "",
    paymentLabel(app),
    statusLabel(app),
    text(app.work_id),
    now.toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }),
    null,
    text(app.id),
    `${paymentLabel(app)}|${statusLabel(app)}`,
  ];
  return row;
}

/** 1-based sheet row whose System ID cell holds this application, or null. */
export function findApplicationRow(systemIdColumn: string[][], applicationId: string): number | null {
  const index = systemIdColumn.findIndex((row) => text(row?.[0]) === applicationId);
  return index >= 0 ? index + 1 : null;
}

/** Does row 1 already carry this layout's headers? */
export function hasCurrentHeaders(headerRow: unknown[]): boolean {
  return SERVICE_SHEET_HEADERS.every((header, index) => text(headerRow[index]) === header);
}

/** Row 1 of a layout this system wrote earlier (any version). */
export function isOwnLayout(headerRow: unknown[]): boolean {
  const first = text(headerRow[0]);
  return first === "Application ID" || first === "Ref No";
}

/** @deprecated kept for callers of the first layout check. */
export function isV1Layout(headerRow: unknown[]): boolean {
  return text(headerRow[0]) === "Application ID" && text(headerRow[1]) === "Source";
}

/** Formulas for the Summary tab, reading the applications tab. */
export function summaryRows(tab: string): Array<[string, string]> {
  const t = `'${tab.replace(/'/g, "''")}'`;
  const col = (header: string) => {
    const letter = columnLetter(SERVICE_SHEET_HEADERS.indexOf(header));
    return `${t}!${letter}2:${letter}`;
  };
  const source = col("Source");
  const payment = col("Payment");
  const status = col("Status");
  const fee = col("Fee");
  const naam = col("Naam");
  const date = col("Date");
  return [
    ["Kul aavedan", `=COUNTA(${naam})`],
    ["Online", `=COUNTIF(${source},"Online*")`],
    ["DC Partner se", `=COUNTIF(${source},"*DC Partner*")`],
    ["Offline", `=COUNTIF(${source},"Offline*")`],
    ["Aaj ke aavedan", `=COUNTIF(${date},TEXT(TODAY(),"dd/mm/yyyy"))`],
    ["Paid", `=COUNTIF(${payment},"Paid")+COUNTIF(${payment},"Cash")`],
    ["Unpaid", `=COUNTIF(${payment},"Unpaid")`],
    ["Payment failed", `=COUNTIF(${payment},"Failed")`],
    ["Completed", `=COUNTIF(${status},"Completed")`],
    ["Form jama", `=COUNTIF(${status},"Form jama")`],
    ["Kul fees (Paid)", `=SUMIF(${payment},"Paid",${fee})+SUMIF(${payment},"Cash",${fee})`],
  ];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * An older tab of ours, read under the new headings. The system's own rows
 * (an application uuid as key) are rewritten from the database, so only their
 * Team Notes are kept; rows a person typed are moved over as they are.
 */
export function carryOverRows(oldRows: unknown[][]): { handRows: string[][]; notesById: Map<string, string> } {
  const oldHeaders = (oldRows[0] ?? []).map((cell) => String(cell ?? "").trim());
  const rename: Record<string, string> = { "Fee (₹)": "Fee", "Application ID": "Team Notes" };
  const keyIndex = [oldHeaders.indexOf("System ID"), oldHeaders.indexOf("Application ID")].filter((i) => i >= 0);
  const notesIndex = oldHeaders.indexOf("Team Notes");
  const notesById = new Map<string, string>();
  const handRows: string[][] = [];
  for (const row of oldRows.slice(1)) {
    if (!row.some((cell) => String(cell ?? "").trim())) continue;
    const id = keyIndex.map((i) => String(row[i] ?? "").trim()).find((value) => UUID.test(value));
    if (id) {
      const notes = notesIndex >= 0 ? String(row[notesIndex] ?? "").trim() : "";
      if (notes) notesById.set(id, notes);
      continue;
    }
    const out = SERVICE_SHEET_HEADERS.map(() => "");
    oldHeaders.forEach((header, index) => {
      const target = SERVICE_SHEET_HEADERS.indexOf(rename[header] ?? header);
      const value = String(row[index] ?? "").trim();
      if (target >= 0 && target !== SYSTEM_ID_COLUMN_INDEX && target !== SYNC_COLUMN_INDEX && value) out[target] = value;
    });
    handRows.push(out);
  }
  return { handRows, notesById };
}

/** @deprecated use carryOverRows. */
export function carryOverV1Rows(v1Rows: unknown[][]): Array<Array<string>> {
  return carryOverRows(v1Rows).handRows;
}
