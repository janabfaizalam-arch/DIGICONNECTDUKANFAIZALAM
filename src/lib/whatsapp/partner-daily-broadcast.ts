import "server-only";

import { enqueueCommunication } from "@/lib/communications/enqueue";
import { isValidLeadMobile, normalizeLeadMobile } from "@/lib/crm/leads-core";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { consentScopesFor } from "@/lib/whatsapp/broadcast-core";
import { loadMetaConfig } from "@/lib/whatsapp/meta-cloud";
import { listAllTemplates } from "@/lib/whatsapp/template-admin";

/**
 * The same approved template to every active DC partner, once a day.
 *
 * Nothing is sent from here. Each partner becomes one row in the communications
 * outbox, exactly as a hand-driven broadcast does, so retries, delivery status,
 * suppression and the audit trail are the ones already in use.
 *
 * Two things about a scheduled send that a hand-driven one does not have to
 * worry about:
 *
 *   - it runs unattended, so the template is checked against Meta on every run
 *     rather than once when somebody picked it from a list. A template paused
 *     or rejected overnight means every message of today's run fails, and
 *     repeated failures are themselves what costs a number its rating;
 *   - a scheduler retries. Vercel can invoke a cron more than once, and a
 *     deploy or a timeout can leave a run half done. So the idempotency key
 *     carries the date: a second run today reaches nobody twice, and tomorrow
 *     is a different day and a different send.
 */

export const PARTNER_DAILY_PURPOSE = "broadcast_marketing";

/**
 * The template to send, and the switch that stops the send.
 *
 * There is no default on purpose. A daily send to every partner is the one
 * thing that must be stoppable in seconds, from the Vercel dashboard, without
 * waiting for a deploy — so clearing this variable is the brake. It is also
 * genuinely required input: only Meta knows which template is approved.
 */
const TEMPLATE_ENV = "PARTNER_DAILY_GREETING_TEMPLATE";
const LANGUAGE_ENV = "PARTNER_DAILY_GREETING_LANGUAGE";

export type PartnerDailyOutcome =
  | {
      ok: true;
      /** The day the idempotency key was scoped to, in IST. */
      day: string;
      template: string;
      language: string;
      partners: number;
      recipients: number;
      queued: number;
      deduped: number;
      suppressed: number;
      optedOut: number;
      unreachable: number;
      failed: number;
    }
  | { ok: false; error: string; code: string };

/**
 * Today's date in India, as YYYY-MM-DD.
 *
 * The run is scheduled in IST and the key must agree with it. Taken from the
 * UTC clock shifted by 5:30 rather than from a locale, which depends on the
 * region a serverless function happens to run in.
 */
export function istDay(now: Date = new Date()): string {
  return new Date(now.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** A partner is reached on their WhatsApp number, or their mobile if that is all there is. */
export function partnerDestination(partner: { whatsapp?: unknown; mobile?: unknown }): string | null {
  for (const candidate of [partner.whatsapp, partner.mobile]) {
    const value = String(candidate ?? "").trim();
    if (!value) continue;
    const local = normalizeLeadMobile(value);
    if (isValidLeadMobile(local)) return local;
  }
  return null;
}

export async function runPartnerDailyBroadcast(options?: {
  now?: Date;
  env?: NodeJS.ProcessEnv;
}): Promise<PartnerDailyOutcome> {
  const env = options?.env ?? process.env;

  const templateName = String(env[TEMPLATE_ENV] ?? "").trim();
  if (!templateName) {
    return {
      ok: false,
      code: "not_configured",
      error: `${TEMPLATE_ENV} is not set, so the daily partner message is off.`,
    };
  }
  const language = String(env[LANGUAGE_ENV] ?? "").trim() || "en";

  const loaded = loadMetaConfig(env);
  if (!loaded.ok) return { ok: false, code: loaded.code, error: loaded.error };

  /* Checked every run, not once when it was configured — see the note above. */
  const listed = await listAllTemplates(loaded.config);
  if (!listed.ok) {
    return { ok: false, code: "templates_unreadable", error: `Templates could not be read from Meta: ${listed.error}` };
  }
  const template = listed.templates.find((row) => row.name === templateName && row.language === language);
  if (!template) {
    return { ok: false, code: "template_missing", error: `Meta has no template "${templateName}" in ${language}.` };
  }
  if (template.status !== "APPROVED") {
    return {
      ok: false,
      code: "template_not_approved",
      error: `"${templateName}" is ${template.status} in Meta — every message today would fail.`,
    };
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) return { ok: false, code: "service_unavailable", error: "Service unavailable." };

  const { data: partners, error: partnerError } = await supabase
    .from("agency_partners")
    .select("id, full_name, mobile, whatsapp, status")
    .eq("status", "active");

  if (partnerError) {
    return { ok: false, code: "partners_unreadable", error: `Partners could not be read: ${partnerError.message}` };
  }

  const { data: consents, error: consentError } = await supabase
    .from("whatsapp_contact_consents")
    .select("phone_number, consent_status, consent_scope")
    .in("consent_scope", consentScopesFor("marketing"))
    .eq("consent_status", "opted_out");

  if (consentError) {
    // Reading an error as "nobody opted out" would message people who said no,
    // every morning, which is the fastest way to lose the number.
    return { ok: false, code: "consents_unreadable", error: `Opt-outs could not be read: ${consentError.message}` };
  }

  const blocked = new Set((consents ?? []).map((row) => normalizeLeadMobile(String(row.phone_number ?? ""))));

  const recipients: string[] = [];
  const seen = new Set<string>();
  let unreachable = 0;
  let optedOut = 0;

  for (const partner of partners ?? []) {
    const local = partnerDestination(partner);
    if (!local) {
      unreachable += 1;
      continue;
    }
    // Two partner records sharing a number is one person, messaged once.
    if (seen.has(local)) continue;
    seen.add(local);

    if (blocked.has(local)) {
      optedOut += 1;
      continue;
    }
    recipients.push(local);
  }

  const day = istDay(options?.now);
  let queued = 0;
  let deduped = 0;
  let suppressed = 0;
  let failed = 0;

  for (const phoneLocal of recipients) {
    const result = await enqueueCommunication({
      purpose: PARTNER_DAILY_PURPOSE,
      recipientMobile: phoneLocal,
      // The date is what makes this a daily rather than a one-off: a re-run
      // today reaches nobody twice, tomorrow is a new send.
      eventKeyParts: ["partner-daily", day, phoneLocal],
      templateName,
      templateLanguage: language,
      templateParams: [],
      correlationId: `partner-daily:${day}`,
      consentBasis: "partner_daily_not_opted_out",
      safePayload: { run: "partner-daily", day, template: templateName, language },
    });

    if (!result.ok) failed += 1;
    else if (result.deduped) deduped += 1;
    else if (result.status === "suppressed") suppressed += 1;
    else queued += 1;
  }

  return {
    ok: true,
    day,
    template: templateName,
    language,
    partners: (partners ?? []).length,
    recipients: recipients.length,
    queued,
    deduped,
    suppressed,
    optedOut,
    unreachable,
    failed,
  };
}
