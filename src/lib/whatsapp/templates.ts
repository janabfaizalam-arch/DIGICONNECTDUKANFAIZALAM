/**
 * Template parameters for application notifications (Meta template
 * `application_status`, Hindi, by default — see template-registry.ts).
 *
 * Body parameter order ({{1}}…{{4}}) must match the approved template:
 *   [0] customerName
 *   [1] serviceName
 *   [2] applicationNumber (customer-facing reference, e.g. PAN-260927-AB12)
 *   [3] detail (status / amount / documents / objection / progress / custom)
 *
 * Final document messages may attach a document header; params never carry signed URLs.
 */

import { resolveTemplate } from "@/lib/whatsapp/template-registry";
import type {
  ApplicationTemplateContext,
  ApplicationWhatsAppEvent,
} from "@/lib/whatsapp/types";

const DEFAULT_SUPPORT =
  "DigiConnect Dukan Support — WhatsApp help available in your dashboard.";

/**
 * Meta template for an application event. Every event uses the registry's
 * `application_update` registry template (approved as `application_status`)
 * unless WHATSAPP_TEMPLATE_<EVENT> names a
 * separately approved one (e.g. WHATSAPP_TEMPLATE_FINAL_DOCUMENT for a
 * template with a document header).
 */
export function getApplicationTemplateName(
  eventType: ApplicationWhatsAppEvent,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const override = env[`WHATSAPP_TEMPLATE_${eventType.toUpperCase()}`]?.trim();
  return override || resolveTemplate("application_update", env).name;
}

function clean(value: string | number | null | undefined, fallback = "—"): string {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function truncate(value: string, max = 200): string {
  const text = value.trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}…`;
}

/** Build ordered template params — never include signed URLs or raw DB objects. */
export function buildApplicationTemplateParams(
  eventType: ApplicationWhatsAppEvent,
  ctx: ApplicationTemplateContext,
): string[] {
  const customerName = clean(ctx.customerName, "Customer");
  const serviceName = clean(ctx.serviceName, "your service");
  const applicationNumber = clean(ctx.applicationNumber || ctx.applicationId);
  const supportInfo = clean(ctx.supportInfo, DEFAULT_SUPPORT);
  const amount =
    ctx.amount == null || ctx.amount === ""
      ? null
      : `₹${String(ctx.amount).replace(/[^\d.]/g, "") || ctx.amount}`;

  let detail: string;
  switch (eventType) {
    case "application_submitted":
      detail = truncate(ctx.notes || "Aapka form mil gaya hai. Hum jaldi kaam shuru karenge");
      break;
    case "payment_pending":
    case "payment_reminder":
      detail = truncate(
        [amount ? `${amount} ka payment baaki hai` : null, ctx.notes || "Payment hote hi aapka kaam shuru ho jayega"]
          .filter(Boolean)
          .join(". "),
      );
      break;
    case "payment_success":
      detail = truncate(
        [amount ? `${amount} ka payment mil gaya hai` : null, ctx.notes || "Aapka kaam shuru ho gaya hai"]
          .filter(Boolean)
          .join(". "),
      );
      break;
    case "documents_required":
      detail = truncate(
        ctx.requiredDocuments ||
          ctx.notes ||
          "Kuch documents aur chahiye. Kripya isi number par bhej dijiye",
      );
      break;
    case "documents_received":
      detail = truncate(ctx.notes || "Aapke documents mil gaye hain. Hum check kar rahe hain");
      break;
    case "under_review":
      detail = truncate(ctx.notes || "Aapka form check ho raha hai");
      break;
    case "processing_started":
      detail = truncate(ctx.progressMessage || ctx.notes || "Aapka kaam shuru ho gaya hai");
      break;
    case "progress_update":
      detail = truncate(
        ctx.progressMessage || ctx.notes || "Aapke kaam mein aage badhat hui hai",
      );
      break;
    case "objection":
      detail = truncate(
        ctx.objectionMessage || ctx.notes || "Form mein kuch kami hai. Kripya jaldi sampark kijiye",
      );
      break;
    case "objection_resolved":
      detail = truncate(ctx.notes || "Kami door ho gayi hai. Kaam aage badh raha hai");
      break;
    case "completed":
      detail = truncate(ctx.notes || "Aapka kaam pura ho gaya hai. DigiConnect Dukan chunne ke liye dhanyavaad");
      break;
    case "final_document":
      detail = truncate(
        ctx.notes || "Final document delivered on WhatsApp. Link is temporary and secure.",
      );
      break;
    case "invoice_generated":
      // Sent once per paid purchase and stands in for the "submitted" and
      // "payment received" messages, so it says all three. The invoice link
      // is the point of it and is never truncated away.
      detail = [
        truncate(
          [
            amount ? `Application submit ho gayi, payment ${amount} mil gaya` : "Application submit ho gayi",
            ctx.invoiceNumber ? `Invoice ${ctx.invoiceNumber}` : null,
            ctx.notes || null,
          ]
            .filter(Boolean)
            .join(" · "),
          140,
        ),
        ctx.invoiceLink?.trim() ? `Invoice dekhein: ${ctx.invoiceLink.trim()}` : null,
        ctx.loginMobile && ctx.loginPassword
          ? `Login ID: ${ctx.loginMobile} · Password: ${ctx.loginPassword} · Track karein: rnos.in/customer/login`
          : null,
      ]
        .filter(Boolean)
        .join(" · ");
      break;
    case "renewal_reminder":
      detail = truncate(
        [
          ctx.renewalReference ? `Ref ${ctx.renewalReference}` : null,
          ctx.renewalDue ? `Renewal due ${ctx.renewalDue}` : "Renewal is due soon",
          ctx.notes || "Reply here or visit DigiConnect Dukan to renew on time.",
        ]
          .filter(Boolean)
          .join(" · "),
      );
      break;
    case "custom_message":
      detail = truncate(ctx.customMessage || ctx.notes || "Update from DigiConnect Dukan.");
      break;
    default:
      detail = truncate(ctx.notes || clean(ctx.status, "updated"));
  }

  const actionHint =
    eventType !== "final_document" && eventType !== "invoice_generated" && ctx.actionLink?.trim()
      ? truncate(`Open: ${ctx.actionLink.trim()}`, 120)
      : "";

  const fourth = actionHint ? `${detail} · ${actionHint}` : detail;

  // Keep a stable 4-param contract matching existing application_update templates.
  return [customerName, serviceName, applicationNumber, fourth || supportInfo];
}

export function eventRequiresNotes(eventType: ApplicationWhatsAppEvent): boolean {
  return (
    eventType === "progress_update" ||
    eventType === "objection" ||
    eventType === "custom_message" ||
    eventType === "documents_required"
  );
}

/**
 * Event / template matrix (for docs + operators).
 * Media only for final_document.
 */
export const APPLICATION_TEMPLATE_MATRIX: Array<{
  event: ApplicationWhatsAppEvent;
  envVariable: string;
  parameters: string[];
  media: boolean;
}> = [
  {
    event: "application_submitted",
    envVariable: "WHATSAPP_TEMPLATE_APPLICATION_SUBMITTED",
    parameters: ["customerName", "serviceName", "applicationNumber", "statusDetail"],
    media: false,
  },
  {
    event: "payment_pending",
    envVariable: "WHATSAPP_TEMPLATE_PAYMENT_PENDING",
    parameters: ["customerName", "serviceName", "applicationNumber", "amountOrNote"],
    media: false,
  },
  {
    event: "payment_reminder",
    envVariable: "WHATSAPP_TEMPLATE_PAYMENT_REMINDER",
    parameters: ["customerName", "serviceName", "applicationNumber", "amountOrNote"],
    media: false,
  },
  {
    event: "payment_success",
    envVariable: "WHATSAPP_TEMPLATE_PAYMENT_SUCCESS",
    parameters: ["customerName", "serviceName", "applicationNumber", "amountOrNote"],
    media: false,
  },
  {
    event: "documents_required",
    envVariable: "WHATSAPP_TEMPLATE_DOCUMENTS_REQUIRED",
    parameters: ["customerName", "serviceName", "applicationNumber", "requiredDocuments"],
    media: false,
  },
  {
    event: "documents_received",
    envVariable: "WHATSAPP_TEMPLATE_DOCUMENTS_RECEIVED",
    parameters: ["customerName", "serviceName", "applicationNumber", "note"],
    media: false,
  },
  {
    event: "under_review",
    envVariable: "WHATSAPP_TEMPLATE_UNDER_REVIEW",
    parameters: ["customerName", "serviceName", "applicationNumber", "statusDetail"],
    media: false,
  },
  {
    event: "processing_started",
    envVariable: "WHATSAPP_TEMPLATE_PROCESSING_STARTED",
    parameters: ["customerName", "serviceName", "applicationNumber", "progressMessage"],
    media: false,
  },
  {
    event: "progress_update",
    envVariable: "WHATSAPP_TEMPLATE_PROGRESS_UPDATE",
    parameters: ["customerName", "serviceName", "applicationNumber", "progressMessage"],
    media: false,
  },
  {
    event: "objection",
    envVariable: "WHATSAPP_TEMPLATE_OBJECTION",
    parameters: ["customerName", "serviceName", "applicationNumber", "objectionMessage"],
    media: false,
  },
  {
    event: "objection_resolved",
    envVariable: "WHATSAPP_TEMPLATE_OBJECTION_RESOLVED",
    parameters: ["customerName", "serviceName", "applicationNumber", "note"],
    media: false,
  },
  {
    event: "completed",
    envVariable: "WHATSAPP_TEMPLATE_COMPLETED",
    parameters: ["customerName", "serviceName", "applicationNumber", "note"],
    media: false,
  },
  {
    event: "final_document",
    envVariable: "WHATSAPP_TEMPLATE_FINAL_DOCUMENT",
    parameters: ["customerName", "serviceName", "applicationNumber", "note"],
    media: true,
  },
  {
    event: "invoice_generated",
    envVariable: "WHATSAPP_TEMPLATE_INVOICE_GENERATED",
    parameters: ["customerName", "serviceName", "applicationNumber", "invoiceNumberAmountAndLink"],
    media: false,
  },
  {
    event: "renewal_reminder",
    envVariable: "WHATSAPP_TEMPLATE_RENEWAL_REMINDER",
    parameters: ["customerName", "serviceName", "applicationNumber", "renewalDueDate"],
    media: false,
  },
  {
    event: "custom_message",
    envVariable: "WHATSAPP_TEMPLATE_CUSTOM_MESSAGE",
    parameters: ["customerName", "serviceName", "applicationNumber", "customMessage"],
    media: false,
  },
];
