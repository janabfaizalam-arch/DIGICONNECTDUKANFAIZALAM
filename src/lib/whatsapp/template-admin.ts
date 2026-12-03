import "server-only";

import {
  buildCreateTemplatePayload,
  validateTemplateDraft,
  type DraftProblem,
  type TemplateDraft,
} from "@/lib/whatsapp/template-draft";
import { loadMetaConfig, metaGraphRequest, type MetaConfig } from "@/lib/whatsapp/meta-cloud";

/**
 * Creating and removing WhatsApp templates from the admin panel.
 *
 * Until now a template could only be made in Meta's own WhatsApp Manager,
 * which is why `login_otp` was missing for two weeks without anybody in the
 * panel being able to do anything about it. Template management needs
 * `whatsapp_business_management` on the token and a readable
 * META_WHATSAPP_WABA_ID — the same pair the health screen reports on.
 */

export type TemplateRow = {
  id: string | null;
  name: string;
  language: string;
  status: string;
  category: string;
  /** The body text as Meta stores it, for showing what will be sent. */
  body: string | null;
  /** Meta's reason when it rejected the template. */
  rejectedReason: string | null;
};

function readComponents(value: unknown): string | null {
  if (!Array.isArray(value)) return null;
  for (const component of value) {
    const record = (component ?? {}) as Record<string, unknown>;
    if (String(record.type ?? "").toUpperCase() === "BODY") {
      const text = String(record.text ?? "").trim();
      if (text) return text;
    }
  }
  return null;
}

/** Every template on the account, not only the ones the app sends by name. */
export async function listAllTemplates(
  config: MetaConfig,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<{ ok: true; templates: TemplateRow[] } | { ok: false; error: string }> {
  if (!config.wabaId) return { ok: false, error: "META_WHATSAPP_WABA_ID is not set." };

  const result = await metaGraphRequest(
    config,
    `${config.wabaId}/message_templates?fields=id,name,language,status,category,components,rejected_reason&limit=200`,
    { method: "GET" },
    options,
  );
  if (!result.ok) return { ok: false, error: result.error };

  const rows = Array.isArray(result.body.data) ? (result.body.data as Array<Record<string, unknown>>) : [];
  return {
    ok: true,
    templates: rows.map((row) => ({
      id: row.id ? String(row.id) : null,
      name: String(row.name ?? ""),
      language: String(row.language ?? ""),
      status: String(row.status ?? "").toUpperCase(),
      category: String(row.category ?? "").toUpperCase(),
      body: readComponents(row.components),
      rejectedReason: row.rejected_reason ? String(row.rejected_reason).toUpperCase() : null,
    })),
  };
}

export type CreateTemplateResult =
  | { ok: true; id: string | null; status: string; category: string }
  | { ok: false; error: string; problems?: DraftProblem[] };

/**
 * Submit a template to Meta.
 *
 * Authentication templates are usually approved within minutes; utility and
 * marketing can take longer. Either way the answer here is Meta's first
 * verdict, not the final one, so the caller shows the status it returns rather
 * than claiming the template is live.
 */
export async function createTemplate(
  draft: TemplateDraft,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<CreateTemplateResult> {
  const problems = validateTemplateDraft(draft);
  if (problems.length) {
    return { ok: false, error: "This template is not valid yet.", problems };
  }

  const loaded = loadMetaConfig();
  if (!loaded.ok) return { ok: false, error: loaded.error };
  if (!loaded.config.wabaId) return { ok: false, error: "META_WHATSAPP_WABA_ID is not set." };

  const payload = buildCreateTemplatePayload(draft);
  const result = await metaGraphRequest(
    loaded.config,
    `${loaded.config.wabaId}/message_templates`,
    { method: "POST", body: JSON.stringify(payload) },
    options,
  );

  if (!result.ok) return { ok: false, error: result.error };

  return {
    ok: true,
    id: result.body.id ? String(result.body.id) : null,
    status: String(result.body.status ?? "PENDING").toUpperCase(),
    category: String(result.body.category ?? draft.category).toUpperCase(),
  };
}

/**
 * Delete a template by name, which removes every language of it.
 *
 * Meta blocks the name for 30 days afterwards, so this is not an undo — the
 * caller has to make that clear before asking.
 */
export async function deleteTemplate(
  name: string,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<{ ok: true } | { ok: false; error: string }> {
  const trimmed = String(name ?? "").trim();
  if (!trimmed) return { ok: false, error: "Which template?" };

  const loaded = loadMetaConfig();
  if (!loaded.ok) return { ok: false, error: loaded.error };
  if (!loaded.config.wabaId) return { ok: false, error: "META_WHATSAPP_WABA_ID is not set." };

  const result = await metaGraphRequest(
    loaded.config,
    `${loaded.config.wabaId}/message_templates?name=${encodeURIComponent(trimmed)}`,
    { method: "DELETE" },
    options,
  );

  return result.ok ? { ok: true } : { ok: false, error: result.error };
}
