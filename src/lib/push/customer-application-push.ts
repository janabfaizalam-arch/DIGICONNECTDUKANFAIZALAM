import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getVapidConfig, sendUserPush } from "@/lib/push/web-push";
import type { ApplicationWhatsAppEvent } from "@/lib/whatsapp/types";

type CustomerApplicationPushInput = {
  applicationId: string;
  eventType: ApplicationWhatsAppEvent;
  serviceName: string;
  progressMessage?: string;
  customMessage?: string;
  objectionMessage?: string;
  requiredDocuments?: string;
  amount?: string | number | null;
};

const TITLES: Record<ApplicationWhatsAppEvent, string> = {
  application_submitted: "Aapki application mil gayi ✅",
  payment_pending: "Payment baaki hai",
  payment_reminder: "Payment reminder",
  payment_success: "Payment mil gaya ✅",
  documents_required: "Documents chahiye 📄",
  documents_received: "Documents mil gaye ✅",
  under_review: "Application check ho rahi hai",
  processing_started: "Aapka kaam shuru ho gaya",
  progress_update: "Application update",
  objection: "Application mein objection ⚠️",
  objection_resolved: "Objection solve ho gaya ✅",
  completed: "Application complete ✅",
  final_document: "Aapka document taiyar hai 📄",
  invoice_generated: "Invoice ban gaya",
  renewal_reminder: "Renewal ka samay aa gaya",
  custom_message: "DigiConnect update",
};

/** The short message under the title: the event's own detail when there is one. */
export function customerPushText(input: CustomerApplicationPushInput) {
  const detail =
    (input.eventType === "progress_update" && input.progressMessage) ||
    (input.eventType === "custom_message" && input.customMessage) ||
    (input.eventType === "objection" && input.objectionMessage) ||
    (input.eventType === "documents_required" && input.requiredDocuments) ||
    ((input.eventType === "payment_pending" || input.eventType === "payment_reminder") &&
      input.amount != null &&
      String(input.amount).trim() &&
      `Amount: ₹${String(input.amount).replace(/^₹/, "")}`) ||
    "Details dekhne ke liye yahan tap karein.";

  return {
    title: TITLES[input.eventType] ?? "DigiConnect update",
    body: `${input.serviceName || "Aapki application"} — ${String(detail).trim()}`.slice(0, 180),
  };
}

/**
 * Phone/desktop notification to the customer who owns the application, alongside
 * the WhatsApp message. Never throws; a no-op without VAPID keys or devices.
 */
export async function sendCustomerApplicationPush(input: CustomerApplicationPushInput): Promise<void> {
  if (!getVapidConfig()) return;

  try {
    const supabase = getSupabaseAdmin();
    if (!supabase) return;

    const { data } = await supabase.from("applications").select("user_id").eq("id", input.applicationId).maybeSingle();
    const userId = (data as { user_id?: string | null } | null)?.user_id;
    if (!userId) return;

    const { title, body } = customerPushText(input);
    await sendUserPush(userId, {
      title,
      body,
      url: `/customer/applications/${input.applicationId}`,
      tag: `app-${input.applicationId}-${input.eventType}`,
    });
  } catch (err) {
    console.warn("[web-push] customer application push failed", err instanceof Error ? err.message : String(err));
  }
}
