/**
 * A service's own Google Sheet — the pure part.
 *
 * Some services (CM KAMAL Yojana first) keep a sheet the team works from:
 * every application the system knows about, online or entered offline in
 * admin, lands there as one row keyed by its Application ID, and the team adds
 * paper-form entries by hand in the same tab. The system only ever writes rows
 * whose first cell is one of its own Application IDs, so hand-typed rows are
 * never touched.
 *
 * Configured per service in `services.metadata`:
 *   google_sheet_id   the spreadsheet id (from its URL)
 *   google_sheet_tab  the tab name, default "Applications"
 */

export const SERVICE_SHEET_DEFAULT_TAB = "Applications";

export const SERVICE_SHEET_HEADERS = [
  "Application ID",
  "Source",
  "Date",
  "Naam",
  "Mobile",
  "Mata ka naam",
  "Gaon / Mohalla",
  "Pincode",
  "City",
  "District",
  "State",
  "Fee (₹)",
  "Payment",
  "Status",
  "Work ID",
  "Last updated",
] as const;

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
  if (text(app.agency_partner_id)) return "Offline (DC Partner)";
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
  pending: "Pending",
  created: "Pending",
  failed: "Failed",
  refunded: "Refunded",
};

const STATUS_LABELS: Record<string, string> = {
  payment_pending: "Payment pending",
  payment_failed: "Payment failed",
  submitted: "Submitted",
  pending: "Pending",
  in_progress: "In progress",
  processing: "In progress",
  under_review: "Under review",
  documents_required: "Documents required",
  completed: "Completed",
  rejected: "Rejected",
  cancelled: "Cancelled",
};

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

/** The sheet row for one application, in SERVICE_SHEET_HEADERS order. */
export function serviceSheetRow(app: AnyRecord, now: Date = new Date()): string[] {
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

  return [
    text(app.id),
    applicationSourceLabel(app),
    date,
    pick("name", "full_name") || text(app.customer_name),
    pick("mobile") || text(app.customer_mobile),
    answer(form, "Mata ka naam", "mother_name", "mother name", "Mother's name"),
    pick("address", "full_address"),
    pick("pincode"),
    pick("city"),
    pick("district"),
    pick("state"),
    text(app.total_amount ?? app.amount),
    humanize(text(app.payment_status), PAYMENT_LABELS),
    humanize(text(app.status), STATUS_LABELS),
    text(app.work_id),
    now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
  ];
}

/** 1-based sheet row holding this Application ID in column A, or null. */
export function findApplicationRow(columnA: string[][], applicationId: string): number | null {
  const index = columnA.findIndex((row) => text(row?.[0]) === applicationId);
  return index >= 0 ? index + 1 : null;
}
