import "server-only";

import { getAgentServiceBySlug } from "@/lib/agent-services";
import { settleCommissionForCompletedApplication } from "@/lib/ap-commission-settlement";
import { resolveCrmNotificationDeliveryMode } from "@/lib/automation/delivery-mode";
import { emitApplicationStatusChangedFromHistory } from "@/lib/automation/producers/status-changed";
import { createWalkInApplication } from "@/lib/crm/walk-in-application";
import { isValidIndianMobile, normalizeIndianMobileDigits } from "@/lib/crm/walk-in-application-core";
import { lookupIndianPincode } from "@/lib/pincode";
import { isRemovedServiceSlug } from "@/lib/removed-services";
import {
  NOTES_COLUMN_INDEX,
  SERVICE_SHEET_HEADERS,
  SYNC_COLUMN_INDEX,
  SYSTEM_ID_COLUMN_INDEX,
  columnLetter,
  serviceSheetConfig,
  sheetColumn,
  sheetPaymentToDb,
  sheetStatusToDb,
  type ServiceSheetConfig,
} from "@/lib/sheets/service-sheet-core";
import { a1, prepareServiceSheet, sheets, writeRows } from "@/lib/sheets/service-sheet";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { sendApplicationWhatsApp } from "@/lib/whatsapp/application-notify";
import { triggerWhatsAppNotification } from "@/lib/whatsapp-automation";

/**
 * The sheet as an input, read every minute by a cron:
 *  - a row someone typed (Naam + Mobile + Pincode) becomes a real office
 *    application: customer, Ref No, Work ID, and the "application received"
 *    WhatsApp, exactly like the admin walk-in desk;
 *  - a Pincode alone fills City, District and State;
 *  - a Payment or Status a person changes on a system row is applied to the
 *    application and the customer gets the matching WhatsApp.
 * Every row it touches is rewritten from the database, so the sheet always
 * shows what the system really holds.
 */

type Cell = string;
type Row = Cell[];

const LAST = columnLetter(SERVICE_SHEET_HEADERS.length - 1);
const COL = {
  naam: sheetColumn("Naam"),
  mobile: sheetColumn("Mobile"),
  pincode: sheetColumn("Pincode"),
  city: sheetColumn("City"),
  district: sheetColumn("District"),
  state: sheetColumn("State"),
  mata: sheetColumn("Mata ka naam"),
  gaon: sheetColumn("Gaon / Mohalla"),
  fee: sheetColumn("Fee"),
  payment: sheetColumn("Payment"),
  status: sheetColumn("Status"),
};

export type IntakeSummary = {
  slug: string;
  created: number;
  filled: number;
  updated: number;
  errors: string[];
};

export async function processServiceSheets(): Promise<IntakeSummary[]> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return [];
  const { data: services } = await supabase
    .from("services")
    .select("slug, metadata")
    .not("metadata->>google_sheet_id", "is", null);
  const out: IntakeSummary[] = [];
  for (const service of services ?? []) {
    if (isRemovedServiceSlug(service.slug)) continue;
    const config = serviceSheetConfig(service.metadata);
    if (!config) continue;
    out.push(await processServiceSheet(String(service.slug), config));
  }
  return out;
}

export async function processServiceSheet(slug: string, config: ServiceSheetConfig): Promise<IntakeSummary> {
  const summary: IntakeSummary = { slug, created: 0, filled: 0, updated: 0, errors: [] };
  const supabase = getSupabaseAdmin();
  if (!supabase) return summary;

  const ready = await prepareServiceSheet(config, slug);
  if (!ready.ok) {
    summary.errors.push(ready.error);
    return summary;
  }

  const read = await sheets(
    `spreadsheets/${config.spreadsheetId}/values/${encodeURIComponent(a1(config.tab, `A2:${LAST}`))}?valueRenderOption=FORMATTED_VALUE`,
  );
  if (!read.ok) {
    summary.errors.push(read.error);
    return summary;
  }
  const rows = ((read.body as { values?: unknown[][] })?.values ?? []).map((row) =>
    SERVICE_SHEET_HEADERS.map((_, i) => String(row[i] ?? "").trim()),
  );

  const systemIds = rows.map((row) => row[SYSTEM_ID_COLUMN_INDEX]).filter(Boolean);
  const known = new Map<string, Record<string, unknown>>();
  if (systemIds.length) {
    const { data } = await supabase
      .from("applications")
      .select("id, form_data, customer_details")
      .in("id", systemIds.slice(0, 2000));
    for (const app of data ?? []) known.set(String(app.id), app as Record<string, unknown>);
  }

  const touched = new Set<string>();
  const cellWrites: Array<{ range: string; values: unknown[][] }> = [];

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const sheetRow = index + 2;
    const systemId = row[SYSTEM_ID_COLUMN_INDEX];
    try {
      if (systemId) {
        const app = known.get(systemId);
        if (!app) continue;
        const details = await saveTypedDetails(app, row);
        if ((await applyPersonEdits(systemId, row)) || details) {
          summary.updated += 1;
          touched.add(systemId);
        }
        continue;
      }
      if (!row.some(Boolean)) continue;

      // Pincode → City / District / State, as soon as it is typed.
      const filled = await fillFromPincode(row);
      if (filled) {
        summary.filled += 1;
        cellWrites.push({
          range: a1(config.tab, `${columnLetter(COL.city)}${sheetRow}:${columnLetter(COL.state)}${sheetRow}`),
          values: [[row[COL.city], row[COL.district], row[COL.state]]],
        });
      }

      const created = await createFromRow(slug, config, row, sheetRow);
      if (created.ok) {
        summary.created += 1;
        // Claim the row at once, so the next run never creates it twice.
        cellWrites.push({
          range: a1(config.tab, `${columnLetter(SYSTEM_ID_COLUMN_INDEX)}${sheetRow}`),
          values: [[created.applicationId]],
        });
        touched.add(created.applicationId);
      } else if (created.error) {
        summary.errors.push(`row ${sheetRow}: ${created.error}`);
      }
    } catch (error) {
      summary.errors.push(`row ${sheetRow}: ${error instanceof Error ? error.message : "unknown"}`);
    }
  }

  if (cellWrites.length) {
    const wrote = await sheets(`spreadsheets/${config.spreadsheetId}/values:batchUpdate`, {
      method: "POST",
      body: JSON.stringify({ valueInputOption: "RAW", data: cellWrites }),
    });
    if (!wrote.ok) summary.errors.push(wrote.error);
  }

  if (touched.size) {
    const { data: apps } = await supabase.from("applications").select("*").in("id", [...touched]);
    const written = await writeRows(config, (apps ?? []) as Array<Record<string, unknown>>, "");
    if (!written.ok) summary.errors.push(written.error);
  }

  if (summary.errors.length) console.error("[service-sheet-intake] errors", { slug, errors: summary.errors.slice(0, 5) });
  return summary;
}

async function fillFromPincode(row: Row): Promise<boolean> {
  const pincode = row[COL.pincode].replace(/\D/g, "");
  if (pincode.length !== 6) return false;
  if (row[COL.city] && row[COL.district] && row[COL.state]) return false;
  const found = await lookupIndianPincode(pincode);
  if (!found.ok) return false;
  row[COL.city] ||= found.location.city;
  row[COL.district] ||= found.location.district;
  row[COL.state] ||= found.location.state;
  return true;
}

let cachedActor: { id: string; at: number } | null = null;

/** The office account that sheet entries are recorded under. */
async function officeActorId(): Promise<string | null> {
  if (cachedActor && Date.now() - cachedActor.at < 10 * 60 * 1000) return cachedActor.id;
  const supabase = getSupabaseAdmin();
  if (!supabase) return null;
  const { data } = await supabase
    .from("profiles")
    .select("id")
    .in("role", ["super_admin", "admin"])
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!data?.id) return null;
  cachedActor = { id: String(data.id), at: Date.now() };
  return cachedActor.id;
}

async function createFromRow(
  slug: string,
  config: ServiceSheetConfig,
  row: Row,
  sheetRow: number,
): Promise<{ ok: true; applicationId: string } | { ok: false; error?: string }> {
  const name = row[COL.naam];
  const mobile = normalizeIndianMobileDigits(row[COL.mobile]);
  // Not ready yet (still being typed): wait for the next run, quietly.
  if (!name || !isValidIndianMobile(mobile) || !row[COL.city] || !row[COL.state]) return { ok: false };

  const actorId = await officeActorId();
  if (!actorId) return { ok: false, error: "no admin account to record the entry under" };

  const service = await getAgentServiceBySlug(slug);
  if (!service) return { ok: false, error: "service not found" };
  const typedFee = Number(row[COL.fee].replace(/[^\d.]/g, ""));
  const price = row[COL.fee] && Number.isFinite(typedFee) ? typedFee : service.public_price ?? service.customer_fee;

  const created = await createWalkInApplication({
    actorId,
    actorRole: "admin",
    idempotencyKey: `sheet:${config.spreadsheetId.slice(0, 10)}:${sheetRow}:${mobile}`,
    newCustomer: {
      fullName: name,
      mobile,
      address: row[COL.gaon] || row[COL.city],
      pincode: row[COL.pincode].replace(/\D/g, ""),
      city: row[COL.city],
      district: row[COL.district] || row[COL.city],
      state: row[COL.state],
      referralSource: "Google Sheet",
    },
    serviceSlug: slug,
    notes: row[NOTES_COLUMN_INDEX] || "Office entry from the Google Sheet.",
    priceOverride: price,
    overrideReason: "Office entry from the Google Sheet",
  });
  if (!created.ok) return { ok: false, error: created.error };

  // The walk-in desk has no place for the form answers; keep them.
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data: app } = await supabase
      .from("applications")
      .select("form_data, customer_details")
      .eq("id", created.applicationId)
      .maybeSingle();
    const form = { ...((app?.form_data as Record<string, unknown>) ?? {}) };
    const details = { ...((app?.customer_details as Record<string, unknown>) ?? {}) };
    if (row[COL.mata]) form.mother_name = row[COL.mata];
    Object.assign(details, {
      name,
      mobile,
      address: row[COL.gaon] || "",
      pincode: row[COL.pincode].replace(/\D/g, ""),
      city: row[COL.city],
      district: row[COL.district],
      state: row[COL.state],
    });
    await supabase.from("applications").update({ form_data: form, customer_details: details }).eq("id", created.applicationId);
  }

  // Paid at the counter already? Apply it now.
  const payment = sheetPaymentToDb(row[COL.payment]);
  if (payment?.status === "paid") await applyPayment(created.applicationId, payment.cash);

  return { ok: true, applicationId: created.applicationId };
}

/**
 * A system row: did a person change Payment or Status since the system last
 * wrote it? The Sync cell holds what the system wrote, so a change made in
 * the admin panel (sheet not yet refreshed) is never mistaken for one.
 */
async function applyPersonEdits(applicationId: string, row: Row): Promise<boolean> {
  const [lastPayment = "", lastStatus = ""] = row[SYNC_COLUMN_INDEX].split("|");
  const paymentChanged = row[COL.payment] && row[COL.payment] !== lastPayment;
  const statusChanged = row[COL.status] && row[COL.status] !== lastStatus;
  if (!paymentChanged && !statusChanged) return false;

  if (paymentChanged) {
    const payment = sheetPaymentToDb(row[COL.payment]);
    if (payment?.status === "paid") await applyPayment(applicationId, payment.cash);
    else if (payment?.status === "pending") {
      await setPaymentStatus(applicationId, "pending");
      await triggerWhatsAppNotification("payment_pending", applicationId, { actorOrigin: "admin" });
    } else if (payment?.status === "failed") await setPaymentStatus(applicationId, "failed");
  }
  if (statusChanged) {
    const next = sheetStatusToDb(row[COL.status]);
    if (next) await applyStatus(applicationId, next);
  }
  // Rewritten from the database either way: a choice that was not allowed
  // simply goes back to the real value.
  return true;
}

/** Mata ka naam and Gaon / Mohalla typed later on a system row are kept. */
async function saveTypedDetails(app: Record<string, unknown>, row: Row): Promise<boolean> {
  const form = { ...((app.form_data as Record<string, unknown>) ?? {}) };
  const details = { ...((app.customer_details as Record<string, unknown>) ?? {}) };
  const mata = row[COL.mata];
  const gaon = row[COL.gaon];
  const currentMata = String(form.mother_name ?? form["Mata ka naam"] ?? "").trim();
  const currentGaon = String(details.address ?? "").trim();
  const changes: Record<string, unknown> = {};
  if (mata && mata !== currentMata) {
    form.mother_name = mata;
    changes.form_data = form;
  }
  if (gaon && gaon !== currentGaon) {
    details.address = gaon;
    changes.customer_details = details;
  }
  if (!Object.keys(changes).length) return false;
  const supabase = getSupabaseAdmin();
  if (!supabase) return false;
  await supabase.from("applications").update(changes).eq("id", String(app.id));
  return true;
}

async function setPaymentStatus(applicationId: string, status: string) {
  const supabase = getSupabaseAdmin();
  if (!supabase) return;
  await supabase.from("applications").update({ payment_status: status }).eq("id", applicationId);
}

async function applyPayment(applicationId: string, cash: boolean) {
  const supabase = getSupabaseAdmin();
  if (!supabase) return;
  const { data: app } = await supabase
    .from("applications")
    .select("status, payment_status, metadata, total_amount, amount")
    .eq("id", applicationId)
    .maybeSingle();
  if (!app || String(app.payment_status) === "paid") return;
  const metadata = { ...((app.metadata as Record<string, unknown>) ?? {}), payment_method: cash ? "cash" : "offline", payment_marked_from: "google_sheet" };
  await supabase
    .from("applications")
    .update({ payment_status: "paid", paid_at: new Date().toISOString(), metadata })
    .eq("id", applicationId);
  if (String(app.status) === "payment_pending" || String(app.status) === "draft") {
    await applyStatus(applicationId, "submitted", { quiet: true });
  }
  await triggerWhatsAppNotification("payment_success", applicationId, { actorOrigin: "admin" });
}

const CLOSED = new Set(["completed", "delivered", "cancelled", "refunded", "rejected"]);

async function applyStatus(applicationId: string, next: string, options: { quiet?: boolean } = {}) {
  const supabase = getSupabaseAdmin();
  if (!supabase) return;
  const { data: app } = await supabase
    .from("applications")
    .select("id, status, user_id, customer_id, service_name, customer_mobile, customer_details, form_data")
    .eq("id", applicationId)
    .maybeSingle();
  if (!app) return;
  const previous = String(app.status ?? "");
  if (previous === next || CLOSED.has(previous)) return;

  const { error } = await supabase
    .from("applications")
    .update({ status: next, ...(next === "completed" ? { completed_at: new Date().toISOString() } : {}) })
    .eq("id", applicationId);
  if (error) {
    // completed_at may not exist on older databases; the status is what matters.
    const retry = await supabase.from("applications").update({ status: next }).eq("id", applicationId);
    if (retry.error) throw new Error(retry.error.message);
  }

  const actorId = await officeActorId();
  const note = "Status changed in the Google Sheet.";
  await supabase.from("status_logs").insert({ application_id: applicationId, changed_by: actorId, old_status: previous, new_status: next, note });
  const { data: history } = await supabase
    .from("application_status_logs")
    .insert({ application_id: applicationId, actor_id: actorId, actor_role: "admin", old_status: previous, new_status: next, note })
    .select("id")
    .maybeSingle();

  if (app.user_id) {
    await supabase.from("notifications").insert({
      user_id: app.user_id,
      application_id: applicationId,
      title: "Application status updated",
      message: `${app.service_name} status is now ${next.replace(/_/g, " ")}.`,
    });
  }
  if (options.quiet) return;

  const details = (app.customer_details ?? {}) as Record<string, unknown>;
  const form = (app.form_data ?? {}) as Record<string, unknown>;
  const mobile = String(app.customer_mobile ?? details.mobile ?? form.mobile ?? "").trim();
  const customerName = String(details.name ?? form.name ?? "Customer");
  const customerId = app.customer_id ? String(app.customer_id) : null;

  // Documents required, objection, in progress: the regular status messages.
  if (history?.id) {
    await emitApplicationStatusChangedFromHistory({
      applicationId,
      statusHistoryId: String(history.id),
      oldStatus: previous,
      newStatus: next,
      actorId,
      actorOrigin: "admin",
      // The history note is for the office; the customer gets the standard message.
      note: null,
      dispatchCustomerWhatsApp: Boolean(mobile),
      recipientMobile: mobile || null,
      customerName,
      serviceName: String(app.service_name ?? ""),
      customerId,
    });
  }

  if (!mobile || resolveCrmNotificationDeliveryMode() === "disabled") return;
  if (next === "submitted_to_department") {
    await sendApplicationWhatsApp({
      applicationId,
      eventType: "progress_update",
      recipientMobile: mobile,
      customerName,
      serviceName: String(app.service_name ?? ""),
      status: next,
      progressMessage: "Aapka form vibhag mein jama ho gaya hai. Aage ki jaankari WhatsApp par milegi.",
      customerId,
    });
  } else if (next === "completed") {
    // The "kaam pura" WhatsApp goes with the status change above.
    const settled = await settleCommissionForCompletedApplication({ applicationId, actorId });
    if (!settled.ok) console.error("[service-sheet-intake] commission_settlement_failed", { applicationId });
  }
}
