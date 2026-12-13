/**
 * A plain status template without "Namaste" or "pehle se submit" wording.
 *
 * The approved `application_status` template has that wording fixed by Meta,
 * so the only way to change what customers read is a new template. This
 * submits it once (from a cron) and reports Meta's status. Switching the app
 * over is the env var WHATSAPP_TEMPLATE_APPLICATION_UPDATE, set once Meta
 * approves — the body has the same four params, so nothing else changes.
 */

import { loadMetaConfig } from "@/lib/whatsapp/meta-cloud";
import { createTemplate, listAllTemplates } from "@/lib/whatsapp/template-admin";
import type { TemplateDraft } from "@/lib/whatsapp/template-draft";

export const CLEAN_STATUS_TEMPLATE: TemplateDraft = {
  name: "dc_status_update",
  language: "hi",
  category: "UTILITY",
  body: [
    "DigiConnect Dukan update",
    "",
    "{{1}} ji, aapki {{2}} application (Ref: {{3}}):",
    "{{4}}",
    "",
    "Koi sawal ho to isi number par reply kijiye.",
  ].join("\n"),
  bodyExamples: [
    "Amina Khatun",
    "CM KAMAL Yojana (UP) – Form Sahayata",
    "CM-261213-BDCD",
    "₹199 ka payment mil gaya hai. Aapka kaam shuru ho gaya hai",
  ],
};

let lastCheck = 0;
const CHECK_EVERY_MS = 15 * 60 * 1000;

export async function ensureCleanStatusTemplate(now = Date.now()): Promise<
  { checked: false } | { checked: true; status: string; error?: string }
> {
  if (now - lastCheck < CHECK_EVERY_MS) return { checked: false };
  lastCheck = now;

  const loaded = loadMetaConfig();
  if (!loaded.ok) return { checked: true, status: "NOT_CONFIGURED", error: loaded.error };

  const listed = await listAllTemplates(loaded.config);
  if (!listed.ok) return { checked: true, status: "UNKNOWN", error: listed.error };

  const existing = listed.templates.find(
    (row) => row.name === CLEAN_STATUS_TEMPLATE.name && row.language === CLEAN_STATUS_TEMPLATE.language,
  );
  if (existing) return { checked: true, status: existing.status };

  const created = await createTemplate(CLEAN_STATUS_TEMPLATE);
  if (!created.ok) return { checked: true, status: "CREATE_FAILED", error: created.error };
  console.info("[clean-status-template] submitted", { status: created.status });
  return { checked: true, status: created.status };
}
