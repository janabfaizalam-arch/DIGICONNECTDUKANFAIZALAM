import "server-only";

import { getInvoiceShareUrl } from "@/lib/invoices/invoice-link";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  sendApplicationWhatsApp,
  type SendApplicationWhatsAppResult,
} from "@/lib/whatsapp/application-notify";
import { normalizeWhatsAppDestination } from "@/lib/whatsapp/client";
import { createCustomerPassword } from "@/lib/whatsapp/journey-core";

export type SendInvoiceWhatsAppResult =
  | SendApplicationWhatsAppResult
  | { ok: false; code: "invoice_not_found" | "invalid_mobile" | "supabase_missing"; error: string; requestId: string };

function firstValidMobile(candidates: unknown[]): string | null {
  for (const candidate of candidates) {
    const value = String(candidate ?? "").trim();
    if (!value || /^0+$/.test(value.replace(/\D/g, ""))) continue;
    if (normalizeWhatsAppDestination(value).ok) return value;
  }
  return null;
}

/**
 * Send an invoice to the customer's WhatsApp: number, amount and a PDF link
 * that opens without a login (see invoice-link.ts).
 *
 * Goes through `sendApplicationWhatsApp`, so it obeys
 * CRM_NOTIFICATION_DELIVERY_MODE like every other application message:
 * queue → outbox, direct → sent now, disabled/unset → recorded, not sent.
 *
 * `manual` (the admin button) gets a fresh idempotency version per minute so
 * an admin can resend a delivered invoice later, while a double click still
 * collapses into one message. The automatic send after payment is version 1,
 * so a retried payment webhook never sends the invoice twice.
 */
export async function sendInvoiceWhatsApp(
  invoiceId: string,
  options: { manual?: boolean; now?: number } = {},
): Promise<SendInvoiceWhatsAppResult> {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return { ok: false, code: "supabase_missing", error: "Database unavailable.", requestId: invoiceId };
  }

  const { data: invoice } = await supabase
    .from("invoices")
    .select("id, application_id, customer_id, invoice_number, customer_name, customer_mobile, service_name, amount")
    .eq("id", invoiceId)
    .maybeSingle();
  if (!invoice?.application_id) {
    return { ok: false, code: "invoice_not_found", error: "Invoice not found.", requestId: invoiceId };
  }

  const { data: application } = await supabase
    .from("applications")
    .select("customer_mobile, customer_details, form_data, user_id, agency_partner_id")
    .eq("id", invoice.application_id)
    .maybeSingle();
  const details = (application?.customer_details ?? {}) as Record<string, unknown>;
  const formData = (application?.form_data ?? {}) as Record<string, unknown>;

  const mobile = firstValidMobile([
    invoice.customer_mobile,
    application?.customer_mobile,
    details.mobile,
    formData.mobile,
  ]);
  if (!mobile) {
    return {
      ok: false,
      code: "invalid_mobile",
      error: "No valid WhatsApp number on this invoice or its application.",
      requestId: invoiceId,
    };
  }

  const now = options.now ?? Date.now();
  const login = application?.agency_partner_id ? null : await issuePendingLogin(application?.user_id ?? null, mobile);
  const result = await sendApplicationWhatsApp({
    applicationId: invoice.application_id,
    eventType: "invoice_generated",
    recipientMobile: mobile,
    customerName: String(invoice.customer_name || details.name || "Customer"),
    serviceName: invoice.service_name,
    customerId: invoice.customer_id ?? null,
    amount: invoice.amount,
    invoiceNumber: invoice.invoice_number,
    invoiceLink: getInvoiceShareUrl(invoice.id, { now }),
    loginMobile: login?.mobile,
    loginPassword: login?.password,
    version: options.manual ? Math.floor(now / 60_000) : 1,
  });
  // The login never reached the customer: keep it pending, so the next
  // invoice send (admin resend) issues one again.
  if (login && (!result.ok || result.deduped)) await restorePendingLogin(application?.user_id ?? null);
  return result;
}

async function restorePendingLogin(userId: string | null): Promise<void> {
  const supabase = getSupabaseAdmin();
  if (!supabase || !userId) return;
  try {
    const { data } = await supabase.auth.admin.getUserById(userId);
    const appMetadata = (data?.user?.app_metadata ?? {}) as Record<string, unknown>;
    await supabase.auth.admin.updateUserById(userId, { app_metadata: { ...appMetadata, credentials_pending: true } });
  } catch {
    console.error("[invoice-whatsapp] login_restore_failed");
  }
}

/**
 * An account made on the apply page (guest-apply.ts) or by the WhatsApp bot
 * (whatsapp/journey.ts) gets its password now,
 * with the payment confirmation, so the customer receives everything in one
 * WhatsApp message. Once: the flag is cleared before the message goes.
 */
async function issuePendingLogin(userId: string | null, mobile: string): Promise<{ mobile: string; password: string } | null> {
  const supabase = getSupabaseAdmin();
  if (!supabase || !userId) return null;
  try {
    const { data } = await supabase.auth.admin.getUserById(userId);
    const appMetadata = (data?.user?.app_metadata ?? {}) as Record<string, unknown>;
    if (appMetadata.credentials_pending !== true || String(appMetadata.role ?? "customer") !== "customer") return null;
    const password = createCustomerPassword();
    const { error } = await supabase.auth.admin.updateUserById(userId, {
      password,
      app_metadata: { ...appMetadata, credentials_pending: false },
    });
    if (error) {
      console.error("[invoice-whatsapp] login_issue_failed", { code: error.code ?? null });
      return null;
    }
    return { mobile: mobile.replace(/\D/g, "").slice(-10), password };
  } catch {
    return null;
  }
}
