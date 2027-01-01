import { randomUUID } from "crypto";

import { normalizeWhatsAppDestination } from "@/lib/whatsapp/client";
import {
  buildApplicationTemplateParams,
  getApplicationTemplateName,
} from "@/lib/whatsapp/templates";
import type { ApplicationWhatsAppEvent } from "@/lib/whatsapp/types";
import { applicationReference } from "@/lib/applications/reference";
import { sendCustomerApplicationPush } from "@/lib/push/customer-application-push";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  FINAL_DOCUMENT_BUCKET,
  WHATSAPP_FINAL_SIGNED_URL_TTL_SECONDS,
} from "@/lib/documents/final-document-storage";
import { WHATSAPP_PROVIDER, createWhatsAppAdapter } from "@/lib/communications/provider-adapter";
import { purposeClassification } from "@/lib/communications/comms-core";
import { resolveCrmNotificationDeliveryMode } from "@/lib/automation/delivery-mode";
import { buildLegacyApplicationOutboxKey } from "@/lib/automation/outbox-key";
import { enqueueCommunication } from "@/lib/communications/enqueue";

export type { ApplicationWhatsAppEvent } from "@/lib/whatsapp/types";

export type SendApplicationWhatsAppInput = {
  applicationId: string;
  /** Customer-facing reference (e.g. PAN-260927-AB12); looked up from the application when omitted. */
  applicationNumber?: string;
  eventType: ApplicationWhatsAppEvent;
  recipientMobile: string;
  customerName: string;
  serviceName: string;
  notes?: string;
  amount?: string | number | null;
  status?: string;
  requiredDocuments?: string;
  objectionMessage?: string;
  progressMessage?: string;
  customMessage?: string;
  actionLink?: string;
  invoiceNumber?: string;
  invoiceLink?: string;
  /** Direct sends only: never kept in the outbox, redacted from the log row. */
  loginMobile?: string;
  loginPassword?: string;
  renewalDue?: string;
  renewalReference?: string;
  documentUrl?: string;
  documentName?: string;
  documentId?: string;
  /** @deprecated prefer documentId — never logged */
  storagePath?: string;
  forceRetry?: boolean;
  version?: number;
  customerId?: string | null;
  correlationId?: string | null;
};

export type SendApplicationWhatsAppResult =
  | {
      ok: true;
      requestId: string;
      messageId: string | null;
      templateName?: string;
      deduped?: boolean;
      providerMessageId?: string | null;
      error?: string;
    }
  | {
      ok: false;
      code:
        | "invalid_mobile"
        | "supabase_missing"
        | "database_upgrade_required"
        | "configuration_required"
        | "queued"
        | "failed"
        | "retry_limit"
        | "send_failed"
        | "send_error"
        | "timeout";
      error: string;
      requestId: string;
      messageId?: string | null;
      queued?: boolean;
      upgradeRequired?: boolean;
      providerMessageId?: string | null;
    };

const MAX_WHATSAPP_ATTEMPTS = 5;
/** @deprecated use WHATSAPP_FINAL_SIGNED_URL_TTL_SECONDS */
const SIGNED_URL_TTL_SECONDS = WHATSAPP_FINAL_SIGNED_URL_TTL_SECONDS;

function safeLogPayload(payload: Record<string, unknown>) {
  const copy = { ...payload };
  for (const key of Object.keys(copy)) {
    const value = copy[key];
    if (typeof value === "string" && /https?:\/\/\S+/i.test(value)) {
      copy[key] = "[redacted_url]";
    }
  }
  if ("document_url" in copy) copy.document_url = "[redacted_signed_url]";
  if ("signed_url" in copy) copy.signed_url = "[redacted_signed_url]";
  if ("provider_response" in copy) delete copy.provider_response;
  return copy;
}

/**
 * The reference the customer sees in {{3}} — the same code the admin panel
 * and receipts show (PAN-260927-AB12), never the raw uuid.
 */
async function resolveApplicationReference(input: SendApplicationWhatsAppInput): Promise<string> {
  if (input.applicationNumber?.trim()) return input.applicationNumber.trim();
  const supabase = getSupabaseAdmin();
  const { data } = supabase
    ? await supabase.from("applications").select("id, service_name, created_at").eq("id", input.applicationId).maybeSingle()
    : { data: null };
  return applicationReference({
    id: input.applicationId,
    service_name: (data as { service_name?: string | null } | null)?.service_name ?? input.serviceName,
    created_at: (data as { created_at?: string | null } | null)?.created_at ?? null,
  });
}

/**
 * Application WhatsApp — respects CRM_NOTIFICATION_DELIVERY_MODE.
 * queue: enqueue only (no WhatsApp API call). direct: sync adapter send. disabled: skip.
 * OTP must not call this. Idempotency key remains `${applicationId}:${eventType}:${version}`.
 */
/**
 * A DC partner's customer pays the partner, not us, and at the partner's own
 * price. So the customer never sees our partner rate or our invoice: no
 * amount in any message, and the invoice message becomes a plain "form mil
 * gaya" message.
 */
export function customerSafeApplicationInput(
  input: SendApplicationWhatsAppInput,
  viaPartner: boolean,
): SendApplicationWhatsAppInput {
  if (!viaPartner) return input;
  const safe: SendApplicationWhatsAppInput = { ...input, amount: undefined };
  if (input.eventType === "invoice_generated") {
    return { ...safe, eventType: "application_submitted", invoiceNumber: undefined, invoiceLink: undefined, notes: undefined };
  }
  return safe;
}

async function isPartnerApplication(applicationId: string): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  if (!supabase || !applicationId) return false;
  const { data } = await supabase
    .from("applications")
    .select("agency_partner_id")
    .eq("id", applicationId)
    .maybeSingle();
  return Boolean((data as { agency_partner_id?: string | null } | null)?.agency_partner_id);
}

export async function sendApplicationWhatsApp(
  rawInput: SendApplicationWhatsAppInput,
): Promise<SendApplicationWhatsAppResult> {
  const input = customerSafeApplicationInput(rawInput, await isPartnerApplication(rawInput.applicationId));
  // Same update as a phone notification, whatever happens to the WhatsApp send.
  await sendCustomerApplicationPush(input);

  const mode = resolveCrmNotificationDeliveryMode();
  if (mode === "disabled") {
    return recordDisabledApplicationWhatsApp(input);
  }
  if (mode === "queue") {
    return enqueueApplicationWhatsAppOnly(input);
  }
  return sendApplicationWhatsAppDirect(input);
}

/**
 * Disabled / fail-closed: never call the WhatsApp API; never create a claimable queued row.
 * Idempotent configuration_required audit row (processor claim ignores this status).
 */
async function recordDisabledApplicationWhatsApp(
  input: SendApplicationWhatsAppInput,
): Promise<SendApplicationWhatsAppResult> {
  const requestId = input.correlationId || randomUUID();
  const version = input.version ?? 1;
  const destination = normalizeWhatsAppDestination(input.recipientMobile);
  const mobile = destination.ok ? destination.destination : "disabled";

  const enqueued = await enqueueCommunication({
    purpose: input.eventType,
    recipientMobile: mobile === "disabled" ? "0000000000" : mobile,
    customerId: input.customerId,
    applicationId: input.applicationId,
    eventKeyParts: [input.applicationId, input.eventType, String(version), "disabled"],
    idempotencyKey: `${buildLegacyApplicationOutboxKey({
      applicationId: input.applicationId,
      eventType: input.eventType,
      version,
    })}:disabled`,
    templateParams: [],
    userName: input.customerName || "Customer",
    templateName: getApplicationTemplateName(input.eventType),
    classification: purposeClassification(input.eventType),
    consentBasis: "transactional_ops",
    correlationId: requestId,
    forceStatus: "configuration_required",
    safePayload: { reason: "crm_notification_delivery_mode_disabled" },
  });

  if (!enqueued.ok) {
    return {
      ok: false,
      code: "configuration_required",
      error: "CRM notifications are disabled.",
      requestId,
      queued: false,
    };
  }

  return {
    ok: false,
    code: "configuration_required",
    error: "CRM notifications are disabled.",
    requestId,
    messageId: enqueued.id,
    queued: false,
  };
}

async function enqueueApplicationWhatsAppOnly(
  input: SendApplicationWhatsAppInput,
): Promise<SendApplicationWhatsAppResult> {
  const requestId = input.correlationId || randomUUID();
  const version = input.version ?? 1;
  const destination = normalizeWhatsAppDestination(input.recipientMobile);
  if (!destination.ok) {
    return { ok: false, code: "invalid_mobile", error: destination.error, requestId };
  }

  const templateName = getApplicationTemplateName(input.eventType);
  const templateParams = buildApplicationTemplateParams(input.eventType, {
    customerName: input.customerName,
    serviceName: input.serviceName,
    applicationId: input.applicationId,
    applicationNumber: await resolveApplicationReference(input),
    status: input.status,
    amount: input.amount,
    requiredDocuments: input.requiredDocuments,
    objectionMessage: input.objectionMessage,
    progressMessage: input.progressMessage,
    customMessage: input.customMessage,
    actionLink: input.actionLink,
    notes: input.notes,
    invoiceNumber: input.invoiceNumber,
    invoiceLink: input.invoiceLink,
    renewalDue: input.renewalDue,
    renewalReference: input.renewalReference,
  });

  const enqueued = await enqueueCommunication({
    purpose: input.eventType,
    recipientMobile: destination.destination,
    customerId: input.customerId,
    applicationId: input.applicationId,
    eventKeyParts: [input.applicationId, input.eventType, String(version)],
    idempotencyKey: buildLegacyApplicationOutboxKey({
      applicationId: input.applicationId,
      eventType: input.eventType,
      version,
    }),
    templateParams,
    userName: input.customerName || "Customer",
    templateName,
    classification: purposeClassification(input.eventType),
    consentBasis: "transactional_ops",
    correlationId: requestId,
  });

  if (!enqueued.ok) {
    if (enqueued.code === "upgrade_required") {
      return {
        ok: false,
        code: "database_upgrade_required",
        error: enqueued.error,
        requestId,
        queued: true,
        upgradeRequired: true,
      };
    }
    return { ok: false, code: "queued", error: enqueued.error, requestId, queued: true };
  }

  if (["sent", "delivered", "read"].includes(enqueued.status)) {
    return { ok: true, deduped: true, requestId, messageId: enqueued.id };
  }

  return {
    ok: false,
    code: enqueued.status === "configuration_required" ? "configuration_required" : "queued",
    error: "WhatsApp queued for outbox processor.",
    requestId,
    messageId: enqueued.id,
    queued: true,
  };
}

async function sendApplicationWhatsAppDirect(
  input: SendApplicationWhatsAppInput,
): Promise<SendApplicationWhatsAppResult> {
  const supabase = getSupabaseAdmin();
  const requestId = input.correlationId || randomUUID();
  const version = input.version ?? 1;
  // Preserve production-compatible key format (do not switch to purpose:… alone).
  const idempotencyKey = buildLegacyApplicationOutboxKey({
    applicationId: input.applicationId,
    eventType: input.eventType,
    version,
  });
  const destination = normalizeWhatsAppDestination(input.recipientMobile);

  if (!destination.ok) {
    return { ok: false, code: "invalid_mobile", error: destination.error, requestId };
  }

  const e164 = destination.destination;

  if (!supabase) {
    return { ok: false, code: "supabase_missing", error: "Database unavailable.", requestId };
  }

  const { data: existing, error: existingError } = await supabase
    .from("whatsapp_messages")
    .select("id, status, attempt_count")
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();

  if (
    existingError &&
    /PGRST205|42P01|does not exist|schema cache/i.test(`${existingError.code ?? ""} ${existingError.message}`)
  ) {
    return {
      ok: false,
      code: "database_upgrade_required",
      error: "Database upgrade required before WhatsApp delivery logging can run.",
      queued: true,
      requestId,
      messageId: null,
      upgradeRequired: true,
    };
  }

  if (existing) {
    const status = String(existing.status ?? "").toLowerCase();
    if (status === "sent" || status === "delivered" || status === "read") {
      return {
        ok: true,
        deduped: true,
        requestId,
        messageId: existing.id,
        error: input.forceRetry ? "Already delivered — retry rejected." : undefined,
      };
    }
    if ((status === "queued" || status === "configuration_required") && !input.forceRetry) {
      return {
        ok: false,
        code: status === "configuration_required" ? "configuration_required" : "queued",
        error: "WhatsApp delivery is queued. Configure Meta WhatsApp or retry later.",
        requestId,
        messageId: existing.id,
        queued: true,
      };
    }
    const attempts = Number(existing.attempt_count ?? 1);
    if (input.forceRetry && attempts >= MAX_WHATSAPP_ATTEMPTS) {
      return {
        ok: false,
        code: "retry_limit",
        error: `Retry limit (${MAX_WHATSAPP_ATTEMPTS}) reached.`,
        requestId,
        messageId: existing.id,
      };
    }
    if (!input.forceRetry && (status === "failed" || status === "retryable")) {
      return {
        ok: false,
        code: "failed",
        error: "Previous send failed. Use Retry WhatsApp.",
        requestId,
        messageId: existing.id,
      };
    }
  }

  const templateName = getApplicationTemplateName(input.eventType);
  const templateParams = buildApplicationTemplateParams(input.eventType, {
    customerName: input.customerName,
    serviceName: input.serviceName,
    applicationId: input.applicationId,
    applicationNumber: await resolveApplicationReference(input),
    status: input.status,
    amount: input.amount,
    requiredDocuments: input.requiredDocuments,
    objectionMessage: input.objectionMessage,
    progressMessage: input.progressMessage,
    customMessage: input.customMessage,
    actionLink: input.actionLink,
    notes: input.notes,
    invoiceNumber: input.invoiceNumber,
    invoiceLink: input.invoiceLink,
    loginMobile: input.loginMobile,
    loginPassword: input.loginPassword,
    renewalDue: input.renewalDue,
    renewalReference: input.renewalReference,
  });

  const payload = safeLogPayload({
    customer_name: input.customerName,
    service_name: input.serviceName,
    event_type: input.eventType,
    user_name: input.customerName,
    template_params: input.loginPassword
      ? templateParams.map((param) => param.split(input.loginPassword as string).join("[password]"))
      : templateParams,
    document_name: input.documentName ?? null,
    document_id: input.documentId ?? null,
    notes: input.notes ?? null,
  });

  const nextAttempt = Number(existing?.attempt_count ?? 0) + 1;
  const now = new Date().toISOString();
  const classification = purposeClassification(input.eventType);

  const { data: row, error: upsertError } = await supabase
    .from("whatsapp_messages")
    .upsert(
      {
        application_id: input.applicationId,
        customer_id: input.customerId ?? null,
        channel: "whatsapp",
        provider: WHATSAPP_PROVIDER,
        event_type: input.eventType,
        purpose: input.eventType,
        template_name: templateName,
        recipient: e164,
        status: "queued",
        idempotency_key: idempotencyKey,
        classification,
        consent_basis: "transactional_ops",
        correlation_id: requestId,
        payload,
        attempt_count: nextAttempt,
        last_attempt_at: now,
        max_attempts: MAX_WHATSAPP_ATTEMPTS,
        next_attempt_at: now,
        error_message: null,
        failure_code: null,
        failure_summary: null,
        updated_at: now,
      },
      { onConflict: "idempotency_key" },
    )
    .select("id")
    .maybeSingle();

  if (upsertError) {
    if (/PGRST205|42P01|does not exist|schema cache/i.test(`${upsertError.code ?? ""} ${upsertError.message}`)) {
      return {
        ok: false,
        code: "database_upgrade_required",
        error: "Database upgrade required before WhatsApp delivery logging can run.",
        requestId,
        messageId: null,
        upgradeRequired: true,
        queued: true,
      };
    }
    // The message is still sent, but without an outbox row it is invisible in
    // /admin/communications and its idempotency is lost — so say exactly why.
    // Postgres error codes/messages carry no message content or numbers.
    console.error("[whatsapp-app] log_upsert_failed", {
      code: "log_upsert_failed",
      dbCode: upsertError.code ?? null,
      dbMessage: String(upsertError.message ?? "").slice(0, 200),
      eventType: input.eventType,
      correlationId: requestId,
    });
  }

  const messageId = row?.id ?? existing?.id ?? null;

  // Provider call outside any open CRM transaction (caller already committed).
  const adapter = createWhatsAppAdapter();
  const media =
    input.eventType === "final_document" && input.documentUrl
      ? { url: input.documentUrl, filename: input.documentName || "document.pdf" }
      : undefined;

  const sendResult = await adapter.sendTemplate({
    templateName,
    destination: e164,
    templateParams,
    source: `digiconnect-application:${input.eventType}`,
    media,
    correlationId: requestId,
  });

  if (!sendResult.ok && sendResult.retryClass === "configuration_required") {
    if (messageId) {
      await supabase
        .from("whatsapp_messages")
        .update({
          status: "configuration_required",
          failure_code: "configuration_required",
          failure_summary: "Meta WhatsApp not configured. Delivery not sent.",
          error_message: "Meta WhatsApp not configured. Delivery not sent.",
          updated_at: new Date().toISOString(),
        })
        .eq("id", messageId);
    }
    return {
      ok: false,
      code: "configuration_required",
      error: "WhatsApp is not configured. Message queued — configure Meta WhatsApp and retry.",
      queued: true,
      requestId,
      messageId,
    };
  }

  if (!sendResult.ok) {
    const terminal = sendResult.retryClass === "terminal" || nextAttempt >= MAX_WHATSAPP_ATTEMPTS;
    if (messageId) {
      await supabase
        .from("whatsapp_messages")
        .update({
          status: terminal ? "failed" : "retryable",
          failed_at: terminal ? new Date().toISOString() : null,
          failure_code: sendResult.failureCode,
          failure_summary: sendResult.failureSummary,
          error_message: sendResult.failureSummary,
          next_attempt_at: terminal
            ? null
            : new Date(Date.now() + 30_000 * 2 ** Math.max(0, nextAttempt - 1)).toISOString(),
          payload,
          updated_at: new Date().toISOString(),
        })
        .eq("id", messageId);
    }
    return {
      ok: false,
      code: sendResult.failureCode === "timeout" ? "timeout" : "send_failed",
      error: sendResult.failureSummary || "WhatsApp delivery failed.",
      requestId,
      messageId,
    };
  }

  if (messageId) {
    await supabase
      .from("whatsapp_messages")
      .update({
        status: "sent",
        sent_at: new Date().toISOString(),
        failed_at: null,
        error_message: null,
        failure_code: null,
        failure_summary: null,
        provider_message_id: sendResult.providerMessageId,
        provider_status: "submitted",
        payload,
        updated_at: new Date().toISOString(),
      })
      .eq("id", messageId);
  }

  return {
    ok: true,
    requestId,
    messageId,
    templateName,
    providerMessageId: sendResult.providerMessageId,
  };
}

export async function completeAndSendFinalDocumentWhatsApp(options: {
  applicationId: string;
  storagePath: string;
  storageBucket?: string;
  documentName: string;
  documentId?: string;
  recipientMobile: string;
  customerName: string;
  serviceName: string;
  forceRetry?: boolean;
}) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return { ok: false as const, error: "Database unavailable.", code: "supabase_missing" as const };
  }

  const bucket = options.storageBucket || FINAL_DOCUMENT_BUCKET;
  const { data: signed } = await supabase.storage
    .from(bucket)
    .createSignedUrl(options.storagePath, WHATSAPP_FINAL_SIGNED_URL_TTL_SECONDS);

  // Legacy fallback: object may still live in `documents`
  let documentUrl = signed?.signedUrl;
  if (!documentUrl && bucket !== "documents") {
    const legacy = await supabase.storage
      .from("documents")
      .createSignedUrl(options.storagePath, WHATSAPP_FINAL_SIGNED_URL_TTL_SECONDS);
    documentUrl = legacy.data?.signedUrl;
  }

  if (!documentUrl) {
    return { ok: false as const, error: "Could not create secure document link.", code: "signed_url_failed" as const };
  }

  // Signed URL lives only in request memory for this send.
  const result = await sendApplicationWhatsApp({
    applicationId: options.applicationId,
    eventType: "final_document",
    recipientMobile: options.recipientMobile,
    customerName: options.customerName,
    serviceName: options.serviceName,
    documentUrl,
    documentName: options.documentName,
    documentId: options.documentId,
    forceRetry: options.forceRetry,
  });

  const deliveryStatus = result.ok
    ? "sent"
    : "code" in result && result.code === "configuration_required"
      ? "queued"
      : "failed";

  const { error: deliveryUpdateError } = await supabase
    .from("applications")
    .update({
      whatsapp_final_delivery_status: deliveryStatus,
      whatsapp_final_delivered_at: result.ok ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", options.applicationId);

  if (
    deliveryUpdateError &&
    !/42703|column .* does not exist/i.test(`${deliveryUpdateError.code ?? ""} ${deliveryUpdateError.message}`)
  ) {
    console.error("[whatsapp-app] delivery_status_update_failed", { code: "delivery_status_update_failed" });
  }

  return result;
}

export { MAX_WHATSAPP_ATTEMPTS, SIGNED_URL_TTL_SECONDS, WHATSAPP_FINAL_SIGNED_URL_TTL_SECONDS };
