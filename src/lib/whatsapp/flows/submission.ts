import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  mapAnswersToLead,
  validateScreenData,
  type FlowAnswers,
  type FlowDefinition,
  type FlowOption,
} from "@/lib/whatsapp/flows/definition";
import type { FlowSession } from "@/lib/whatsapp/flows/engine";
import { loadDefinitionById, loadSessionByToken, saveSessionPatch, supabaseFlowDeps } from "@/lib/whatsapp/flows/store";
import type { ParsedCustomerSupportFlow } from "@/lib/whatsapp/inbox-flow";

/**
 * Turns a Flow completion (`nfm_reply` webhook) into the lead fields the
 * existing CRM sync (`syncFlowResponseToCrm`) already understands.
 *
 * The response_json carries our flow_token. With it we find the session and
 * its definition; the answers come from the session (endpoint Flows) or, for
 * a Flow that completes without the endpoint, from response_json validated
 * against the definition's fields. Unknown tokens return null so the caller
 * falls back to the legacy single-Flow parser — the current Customer Support
 * Flow keeps working unchanged.
 */

export type RegisteredFlowSubmission = {
  definition: FlowDefinition;
  session: FlowSession;
  flow: ParsedCustomerSupportFlow;
};

export function readFlowToken(responseJson: string | null | undefined): string | null {
  if (!responseJson) return null;
  try {
    const parsed = JSON.parse(responseJson) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const token = (parsed as Record<string, unknown>).flow_token;
    return typeof token === "string" && token.length >= 32 && token.length <= 256 ? token : null;
  } catch {
    return null;
  }
}

/** Answers from a Flow that completed in the client: only fields the definition knows, validated, masked. */
export function answersFromResponseJson(
  definition: FlowDefinition,
  responseJson: string,
  dynamicOptions: Record<string, FlowOption[]> = {},
): FlowAnswers {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(responseJson) as Record<string, unknown>;
  } catch {
    return {};
  }
  const answers: FlowAnswers = {};
  for (const screen of definition.config.screens) {
    // Field by field so one bad value does not drop the rest.
    for (const field of screen.fields) {
      if (!(field.name in parsed)) continue;
      const one = validateScreenData({ ...screen, fields: [{ ...field, required: false }] }, parsed, dynamicOptions);
      if (one.ok && field.name in one.answers) answers[field.name] = one.answers[field.name];
    }
  }
  return answers;
}

export async function resolveFlowSubmission(input: {
  supabase: SupabaseClient;
  responseJson: string | null | undefined;
  fallbackName?: string | null;
  now?: Date;
}): Promise<RegisteredFlowSubmission | null> {
  const token = readFlowToken(input.responseJson);
  if (!token) return null;
  const session = await loadSessionByToken(input.supabase, token);
  if (!session) return null;
  const definition = await loadDefinitionById(input.supabase, session.definitionId);
  if (!definition) return null;

  const deps = supabaseFlowDeps(input.supabase);
  const dynamicOptions: Record<string, FlowOption[]> = {};
  const optionTitles: Record<string, Record<string, string>> = {};
  for (const screen of definition.config.screens) {
    for (const field of screen.fields) {
      const options = field.optionsSource && deps.loadOptions ? await deps.loadOptions(field.optionsSource) : field.options;
      if (!options?.length) continue;
      if (field.optionsSource) dynamicOptions[field.name] = options;
      optionTitles[field.name] = Object.fromEntries(options.map((o) => [o.id, o.title]));
    }
  }

  let answers = session.answers;
  if (session.status !== "completed") {
    answers = { ...answersFromResponseJson(definition, input.responseJson ?? "{}", dynamicOptions), ...session.answers };
    await saveSessionPatch(input.supabase, session.id, {
      status: "completed",
      answers,
      completedAt: (input.now ?? new Date()).toISOString(),
    }).catch(() => undefined);
  }

  const lead = mapAnswersToLead(definition.leadFieldMap, answers, optionTitles);
  const labels = new Map(definition.config.screens.flatMap((s) => s.fields.map((f) => [f.name, f.label ?? f.name] as const)));
  const summary =
    Object.entries(answers)
      .slice(0, 12)
      .map(([k, v]) => {
        const shown = Array.isArray(v) ? v.map((x) => optionTitles[k]?.[x] ?? x).join(", ") : optionTitles[k]?.[String(v)] ?? String(v);
        return `${labels.get(k) ?? k}: ${shown}`.slice(0, 160);
      })
      .join(" | ") || definition.name;

  const name = (lead.name ?? input.fallbackName ?? "WhatsApp Customer").trim().slice(0, 100) || "WhatsApp Customer";
  return {
    definition,
    session: { ...session, answers },
    flow: {
      flowId: definition.metaFlowId,
      flowName: definition.name,
      name,
      service: lead.service ?? definition.serviceSlug,
      issue: lead.message ?? null,
      city: lead.city ?? null,
      pincode: lead.pincode ? lead.pincode.replace(/\D/g, "").slice(0, 6) : null,
      email: lead.email ?? null,
      urgency: null,
      summary,
      rawFields: answers,
      attribution: `whatsapp_flow:${definition.key}`.slice(0, 80),
    },
  };
}
