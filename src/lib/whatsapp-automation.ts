import { scheduleCrmSync } from "@/lib/crmSync";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { dispatchApplicationNotification } from "@/lib/automation/dispatch-notification";
import type { ApplicationWhatsAppEvent } from "@/lib/whatsapp/types";

export type WhatsAppEvent =
  | "application_created"
  | "payment_pending"
  | "payment_success"
  | "documents_required"
  | "documents_received"
  | "processing_started"
  | "under_review"
  | "completed"
  | "failed"
  | "rejected";

const EVENT_MAP: Partial<Record<WhatsAppEvent, ApplicationWhatsAppEvent>> = {
  application_created: "application_submitted",
  payment_pending: "payment_pending",
  payment_success: "payment_success",
  documents_required: "documents_required",
  documents_received: "documents_received",
  processing_started: "processing_started",
  under_review: "under_review",
  completed: "completed",
};

/**
 * Server-side application WhatsApp trigger (non-OTP).
 * Routes through dispatchApplicationNotification — respects CRM_NOTIFICATION_DELIVERY_MODE.
 * Never invents browser sends. Failed/rejected events are logged but not auto-messaged.
 */
export async function triggerWhatsAppNotification(
  event: WhatsAppEvent,
  applicationId: string,
  options: {
    paymentId?: string;
    notes?: string;
    amount?: string | number | null;
    forceRetry?: boolean;
    sourceHistoryId?: string | null;
    actorOrigin?: "system" | "admin" | "agency_partner" | "customer" | "webhook" | "cron";
  } = {},
) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    console.error("Supabase admin client not initialized for WhatsApp automation.");
    return { success: false, reason: "supabase_not_initialized" };
  }

  const mapped = EVENT_MAP[event];
  if (!mapped) {
    console.info("[whatsapp-automation] skip_unmapped_event", { event, applicationId });
    return { success: false, reason: "event_not_mapped" };
  }

  try {
    const { data: application, error: appError } = await supabase
      .from("applications")
      .select(
        "id, status, payment_status, service_name, amount, total_amount, customer_mobile, customer_mobile_normalized, customer_name, customer_details, form_data, customer_id, user_id",
      )
      .eq("id", applicationId)
      .maybeSingle();

    if (appError || !application) {
      console.error(`WhatsApp Automation: Application ${applicationId} not found:`, appError);
      return { success: false, reason: "application_not_found" };
    }

    // applications.user_id points at auth.users, not profiles, so PostgREST
    // cannot embed profiles here. Read the profile separately; a missing
    // profile only means we fall back to the application's own fields.
    type CustomerProfileRow = { full_name?: string | null; mobile?: string | null };
    let customer: CustomerProfileRow | null = null;
    const applicationUserId = (application as Record<string, unknown>).user_id;
    if (typeof applicationUserId === "string" && applicationUserId) {
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("full_name, mobile")
        .eq("id", applicationUserId)
        .maybeSingle();
      if (profileError) {
        console.warn("[whatsapp-automation] profile_lookup_failed", { applicationId, code: profileError.code });
      }
      customer = (profile ?? null) as CustomerProfileRow | null;
    }
    const details = (application.customer_details ?? {}) as Record<string, unknown>;
    const formData = (application.form_data ?? {}) as Record<string, unknown>;

    const customerMobile = String(
      application.customer_mobile_normalized ||
        application.customer_mobile ||
        customer?.mobile ||
        details.mobile ||
        formData.mobile ||
        "",
    ).trim();
    const customerName =
      String(
        customer?.full_name || application.customer_name || details.name || formData.name || "Customer",
      ).trim() || "Customer";

    if (!customerMobile) {
      console.warn(`WhatsApp Automation: No mobile number found for application ${applicationId}`);
      return { success: false, reason: "mobile_number_missing" };
    }

    // A paid purchase already sent one invoice message ("submitted, paid,
    // here is your invoice"). The separate submitted / payment-received
    // messages for the same application would just repeat it.
    if (mapped === "application_submitted" || mapped === "payment_success") {
      const { data: invoiceMessages } = await supabase
        .from("whatsapp_messages")
        .select("status")
        .eq("application_id", applicationId)
        .eq("event_type", "invoice_generated")
        .limit(5);
      const covered = (invoiceMessages ?? []).some(
        (row) => !["failed", "cancelled", "suppressed", "configuration_required"].includes(String(row.status)),
      );
      if (covered) {
        console.info("[whatsapp-automation] skip_covered_by_invoice", { event, applicationId });
        return { success: true, skipped: "covered_by_invoice" as const };
      }
    }

    const notes = [
      options.notes,
      options.paymentId ? `Payment ID: ${options.paymentId}` : null,
    ]
      .filter(Boolean)
      .join(" · ");

    const result = await dispatchApplicationNotification({
      applicationId,
      eventType: mapped,
      recipientMobile: customerMobile,
      customerName,
      serviceName: application.service_name || "Service",
      notes: notes || undefined,
      amount: options.amount ?? application.total_amount ?? application.amount,
      status: application.status,
      forceRetry: options.forceRetry,
      customerId: application.customer_id ? String(application.customer_id) : null,
      sourceHistoryId: options.sourceHistoryId,
      actorOrigin: options.actorOrigin ?? "system",
      processRulesInline: true,
    });

    await supabase.from("system_events").insert({
      event_name: `whatsapp.notification.${event}`,
      entity_type: "application",
      entity_id: applicationId,
      payload: {
        to_masked: customerMobile.replace(/\d(?=\d{4})/g, "x"),
        event: mapped,
        delivery_mode: "deliveryMode" in result ? result.deliveryMode : null,
        ok: result.ok,
        code: "code" in result ? result.code : null,
      },
    });

    if (result.ok || ("queued" in result && result.queued)) {
      try {
        await scheduleCrmSync(applicationId, "whatsapp_sent");
      } catch {
        // non-blocking
      }
    }

    if (result.ok) return { success: true, result };
    if ("queued" in result && result.queued) {
      return { success: true, queued: true, result };
    }
    return { success: false, reason: "code" in result ? result.code : "send_failed", result };
  } catch {
    console.error("[whatsapp-automation] unexpected", {
      code: "unexpected",
      applicationId,
    });
    return { success: false, reason: "unexpected_error" };
  }
}
