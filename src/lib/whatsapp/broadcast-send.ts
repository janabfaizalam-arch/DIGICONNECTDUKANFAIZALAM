import "server-only";

import { randomUUID } from "crypto";

import { enqueueCommunication } from "@/lib/communications/enqueue";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  BROADCAST_PURPOSE,
  broadcastEventKeyParts,
  consentScopesFor,
  kindForCategory,
  planBroadcast,
  type BroadcastPlan,
  type ParamSource,
} from "@/lib/whatsapp/broadcast-core";
import { loadMetaConfig } from "@/lib/whatsapp/meta-cloud";
import { selectPartnerAudience } from "@/lib/whatsapp/partner-daily-broadcast";
import { listAllTemplates } from "@/lib/whatsapp/template-admin";
import { extractPlaceholders } from "@/lib/whatsapp/template-draft";

/**
 * Sending an approved template to a list.
 *
 * Nothing is sent from this request. Each recipient becomes one row in the
 * existing communications outbox, which the cron drains — so retries, delivery
 * status, suppression and the audit trail are the ones already in use, rather
 * than a second delivery path invented for broadcasts.
 *
 * Three refusals before anything is queued:
 *
 *   - the template must exist and be APPROVED right now, read live from Meta,
 *     because a paused or rejected template means every message fails;
 *   - the number of values must match the template's placeholders, since Meta
 *     rejects the whole send otherwise;
 *   - anyone opted out of this kind of message is dropped from the list and
 *     reported, not silently included.
 *
 * Each recipient's values are resolved from their own row, so one send can
 * greet every person by their own name. A row that cannot fill a placeholder
 * is reported and left unsent rather than delivered half-filled.
 */

export const BROADCAST_RECIPIENT_CAP = 500;

/**
 * A list the server builds, rather than one the operator pasted.
 *
 * "All DC Partners" has to mean all of them at the moment Send is pressed. If
 * the screen pastes the list it fetched when it loaded, a partner who joined
 * since is missed, and nobody finds out — the count looked right at the time.
 */
export const BROADCAST_AUDIENCES = ["dc-partners"] as const;
export type BroadcastAudience = (typeof BROADCAST_AUDIENCES)[number];

export function isBroadcastAudience(value: unknown): value is BroadcastAudience {
  return (BROADCAST_AUDIENCES as readonly string[]).includes(String(value ?? ""));
}

export type BroadcastRequest = {
  templateName: string;
  language: string;
  /** One entry per template placeholder: a fixed value, or a list column. */
  params: ParamSource[];
  /**
   * A named list, resolved here at send time. Takes the place of
   * `recipientsRaw`, which stays for a list typed or pasted by hand.
   */
  audience?: BroadcastAudience | null;
  recipientsRaw: string;
  /** Preview only: nothing is queued. */
  dryRun?: boolean;
  createdBy?: string | null;
};

export type BroadcastOutcome =
  | {
      ok: true;
      dryRun: boolean;
      broadcastId: string | null;
      plan: BroadcastPlan;
      kind: "marketing" | "utility";
      category: string;
      /** Rows actually queued; absent on a dry run. */
      queued?: number;
      suppressed?: number;
      failed?: number;
    }
  | { ok: false; error: string };

export async function runBroadcast(request: BroadcastRequest): Promise<BroadcastOutcome> {
  const templateName = String(request.templateName ?? "").trim();
  const language = String(request.language ?? "").trim();
  if (!templateName || !language) return { ok: false, error: "Choose a template first." };

  const loaded = loadMetaConfig();
  if (!loaded.ok) return { ok: false, error: loaded.error };

  const listed = await listAllTemplates(loaded.config);
  if (!listed.ok) return { ok: false, error: `Templates could not be read from Meta: ${listed.error}` };

  const template = listed.templates.find((row) => row.name === templateName && row.language === language);
  if (!template) {
    return { ok: false, error: `Meta has no template "${templateName}" in ${language}.` };
  }
  if (template.status !== "APPROVED") {
    return {
      ok: false,
      error: `"${templateName}" is ${template.status} in Meta, not approved — every message would fail.`,
    };
  }

  const expected = extractPlaceholders(template.body ?? "").length;
  const params = request.params ?? [];
  if (params.length !== expected) {
    return {
      ok: false,
      error: `"${templateName}" takes ${expected} ${expected === 1 ? "value" : "values"}; ${params.length} given.`,
    };
  }

  for (const [index, source] of params.entries()) {
    if (source.mode === "fixed" && !String(source.value ?? "").trim()) {
      return { ok: false, error: `No value for {{${index + 1}}}.` };
    }
    if (source.mode === "column" && !(Number.isInteger(source.column) && source.column >= 1)) {
      return { ok: false, error: `{{${index + 1}}} points at no column in the list.` };
    }
  }

  const kind = kindForCategory(template.category);

  const supabase = getSupabaseAdmin();
  if (!supabase) return { ok: false, error: "Service unavailable." };

  /*
    A named audience is read now, not when the screen loaded. Built with the
    same function the 9am run uses, so one definition of "a partner".
  */
  let recipientsRaw = request.recipientsRaw ?? "";
  if (request.audience === "dc-partners") {
    const { data: partners, error: partnerError } = await supabase
      .from("agency_partners")
      .select("id, full_name, mobile, whatsapp, status")
      .eq("status", "active");

    if (partnerError) {
      return { ok: false, error: `Partners could not be read: ${partnerError.message}` };
    }

    const audience = selectPartnerAudience(partners ?? []);
    recipientsRaw = audience.recipients.map((row) => `${row.local}, ${row.name}`).join("\n");
  }

  /* Opt-outs first, so the plan the operator confirms is the real one. */
  const { data: consents, error: consentError } = await supabase
    .from("whatsapp_contact_consents")
    .select("phone_number, consent_status, consent_scope")
    .in("consent_scope", consentScopesFor(kind))
    .eq("consent_status", "opted_out");

  if (consentError) {
    // Guessing "nobody opted out" would send marketing to people who said no.
    return { ok: false, error: `Opt-outs could not be read: ${consentError.message}` };
  }

  const plan = planBroadcast({
    raw: recipientsRaw,
    optedOut: (consents ?? []).map((row) => String(row.phone_number ?? "")),
    params,
  });

  if (plan.recipients.length > BROADCAST_RECIPIENT_CAP) {
    return {
      ok: false,
      error: `${plan.recipients.length} recipients is over the ${BROADCAST_RECIPIENT_CAP} limit for one broadcast. Split the list.`,
    };
  }

  if (request.dryRun) {
    return { ok: true, dryRun: true, broadcastId: null, plan, kind, category: template.category };
  }

  if (plan.recipients.length === 0) {
    const reasons = [
      plan.invalid.length ? `${plan.invalid.length} not a mobile number` : null,
      plan.skippedOptedOut.length ? `${plan.skippedOptedOut.length} opted out` : null,
      plan.skippedIncomplete.length ? `${plan.skippedIncomplete.length} missing a value` : null,
    ].filter(Boolean);
    return {
      ok: false,
      error: reasons.length
        ? `No one left to send to — ${reasons.join(", ")}.`
        : "No one left to send to.",
    };
  }

  const broadcastId = randomUUID();
  let queued = 0;
  let suppressed = 0;
  let failed = 0;

  for (const message of plan.messages) {
    const phoneLocal = message.local;
    const result = await enqueueCommunication({
      purpose: BROADCAST_PURPOSE[kind],
      recipientMobile: phoneLocal,
      eventKeyParts: broadcastEventKeyParts(broadcastId, phoneLocal),
      templateName,
      templateLanguage: language,
      // This recipient's own values, not the list's — the whole point of the
      // column mapping. It was one shared array here, so a personalised
      // template greeted all 3,800 people by the first one's name.
      templateParams: message.params,
      correlationId: broadcastId,
      createdBy: request.createdBy ?? null,
      consentBasis: kind === "marketing" ? "broadcast_marketing_not_opted_out" : "broadcast_utility",
      safePayload: { broadcast_id: broadcastId, template: templateName, language },
    });

    if (!result.ok) failed += 1;
    else if (result.status === "suppressed") suppressed += 1;
    else queued += 1;
  }

  console.info("[whatsapp-broadcast] queued", {
    broadcastId,
    template: templateName,
    kind,
    queued,
    suppressed,
    failed,
    optedOut: plan.skippedOptedOut.length,
    incomplete: plan.skippedIncomplete.length,
  });

  return {
    ok: true,
    dryRun: false,
    broadcastId,
    plan,
    kind,
    category: template.category,
    queued,
    suppressed,
    failed,
  };
}
