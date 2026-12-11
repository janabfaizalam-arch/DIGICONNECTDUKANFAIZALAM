import type { SupabaseClient } from "@supabase/supabase-js";

import { sendAdminPush } from "@/lib/push/web-push";

export type AdminNotificationType =
  | "new_lead"
  | "new_application"
  | "payment_pending"
  | "insurance_quotation"
  | "document_uploaded"
  | "final_document_pending"
  | "digital_enquiry";

export type CreateAdminNotificationInput = {
  type: AdminNotificationType;
  title: string;
  message: string;
  relatedType?: "lead" | "application" | "insurance_quotation" | "payment" | "document" | "digital_enquiry";
  relatedId?: string | null;
};

function pushUrl(input: CreateAdminNotificationInput) {
  if ((input.relatedType === "application" || input.relatedType === "document") && input.relatedId) {
    return `/admin/applications/${input.relatedId}`;
  }
  if (input.relatedType === "insurance_quotation") return "/admin/insurance-quotations";
  if (input.relatedType === "payment") return "/admin/applications";
  return "/admin";
}

/**
 * Phone/desktop push for admin alerts. Leads are skipped: WhatsApp leads already
 * push from the inbound message itself, and the bell hides them too.
 */
async function pushAdminAlerts(inputs: CreateAdminNotificationInput[]) {
  const alerts = inputs.filter((input) => input.relatedType !== "lead");
  if (!alerts.length) return;

  const [first] = alerts;
  await sendAdminPush({
    title: alerts.length > 1 ? `${alerts.length} new alerts — ${first.title}` : first.title,
    body: first.message,
    url: pushUrl(first),
    tag: `admin-${first.type}-${first.relatedId ?? Date.now()}`,
  });
}

export async function createAdminNotification(
  supabase: SupabaseClient,
  input: CreateAdminNotificationInput,
) {
  const { error } = await supabase.from("admin_notifications").insert({
    type: input.type,
    title: input.title,
    message: input.message,
    related_type: input.relatedType ?? null,
    related_id: input.relatedId ?? null,
    is_read: false,
  });

  if (error) {
    console.warn("[admin-notifications] Insert failed", error.message);
  }

  await pushAdminAlerts([input]);
}

export async function createAdminNotifications(
  supabase: SupabaseClient,
  inputs: CreateAdminNotificationInput[],
) {
  if (!inputs.length) return;

  const { error } = await supabase.from("admin_notifications").insert(
    inputs.map((input) => ({
      type: input.type,
      title: input.title,
      message: input.message,
      related_type: input.relatedType ?? null,
      related_id: input.relatedId ?? null,
      is_read: false,
    })),
  );

  if (error) {
    console.warn("[admin-notifications] Batch insert failed", error.message);
  }

  await pushAdminAlerts(inputs);
}
