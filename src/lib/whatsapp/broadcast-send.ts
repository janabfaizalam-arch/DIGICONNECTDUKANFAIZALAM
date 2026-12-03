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
} from "@/lib/whatsapp/broadcast-core";
import { loadMetaConfig } from "@/lib/whatsapp/meta-cloud";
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
 */

export const BROADCAST_RECIPIENT_CAP = 500;

export type BroadcastRequest = {
  templateName: string;
  language: string;
  params: string[];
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
  const params = (request.params ?? []).map((value) => String(value ?? "").trim());
  if (params.filter(Boolean).length !== expected) {
    return {
      ok: false,
      error: `"${templateName}" takes ${expected} ${expected === 1 ? "value" : "values"}; ${params.filter(Boolean).length} given.`,
    };
  }

  const kind = kindForCategory(template.category);

  const supabase = getSupabaseAdmin();
  if (!supabase) return { ok: false, error: "Service unavailable." };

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
    raw: request.recipientsRaw ?? "",
    optedOut: (consents ?? []).map((row) => String(row.phone_number ?? "")),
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
    return { ok: false, error: "No one left to send to once opt-outs and bad numbers are removed." };
  }

  const broadcastId = randomUUID();
  let queued = 0;
  let suppressed = 0;
  let failed = 0;

  for (const phoneLocal of plan.recipients) {
    const result = await enqueueCommunication({
      purpose: BROADCAST_PURPOSE[kind],
      recipientMobile: phoneLocal,
      eventKeyParts: broadcastEventKeyParts(broadcastId, phoneLocal),
      templateName,
      templateLanguage: language,
      templateParams: params,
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
