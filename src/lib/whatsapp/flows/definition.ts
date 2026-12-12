/**
 * Configurable WhatsApp Flow definitions: screens, fields, validation, routing
 * and the CRM lead mapping, stored as JSON in `whatsapp_flow_definitions`.
 *
 * A definition is plain data, so a new service gets a Flow without new code:
 *
 *   {
 *     "firstScreen": "DETAILS",
 *     "screens": [
 *       { "id": "DETAILS", "fields": [
 *           { "name": "full_name", "type": "text", "required": true, "maxLength": 80 },
 *           { "name": "service", "type": "choice", "optionsSource": "services", "required": true }
 *         ], "next": "CONTACT" },
 *       { "id": "CONTACT", "fields": [ { "name": "pincode", "type": "pincode" } ] }
 *     ]
 *   }
 *
 * The Flow JSON in WhatsApp Manager uses the same screen ids and field names;
 * this config is what the endpoint enforces. Documents are never collected in a
 * Flow (no upload field type); identity numbers are masked before storage.
 */

export const FLOW_FIELD_TYPES = [
  "text",
  "long_text",
  "phone",
  "email",
  "pincode",
  "number",
  "date",
  "choice",
  "multi_choice",
  "boolean",
] as const;
export type FlowFieldType = (typeof FLOW_FIELD_TYPES)[number];

export type FlowOption = { id: string; title: string };

export type FlowField = {
  name: string;
  type: FlowFieldType;
  label?: string;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  options?: FlowOption[];
  /** Options filled at runtime, e.g. "services" = the public service catalogue. */
  optionsSource?: "services";
  /** Masked before storage. Auto-on for names that look like identity/secret numbers. */
  sensitive?: boolean;
  /** boolean only: must be ticked (consent). */
  requireTrue?: boolean;
  /** Shown under the input in the Flow (max 80 chars). */
  helperText?: string;
};

export type FlowRoute = string | { field: string; cases: Record<string, string>; default?: string };

export type FlowScreenConfig = {
  id: string;
  fields: FlowField[];
  /** Absent: this screen completes the Flow. */
  next?: FlowRoute;
  /** Static data merged into the screen's data. */
  data?: Record<string, unknown>;
  /** Pass the answers so far (masked) as `data.answers`, e.g. for a review screen. */
  includeAnswers?: boolean;
  /** Screen title in the Flow (defaults to the id, humanized). */
  title?: string;
  /** Short intro text at the top of the screen. */
  intro?: string;
  /** Footer button label (max 35 chars). */
  submitLabel?: string;
};

export type FlowConfig = {
  firstScreen: string;
  screens: FlowScreenConfig[];
};

/** Which answer feeds which CRM lead field. A value starting with "=" is a literal. */
export type LeadFieldMap = Partial<Record<"name" | "service" | "message" | "city" | "email" | "pincode", string>>;

export type FlowDefinition = {
  id: string;
  key: string;
  version: number;
  name: string;
  serviceSlug: string | null;
  metaFlowId: string;
  status: "draft" | "published" | "archived";
  ctaText: string;
  bodyText: string;
  config: FlowConfig;
  leadFieldMap: LeadFieldMap;
  sessionTtlMinutes: number;
};

export type FlowAnswers = Record<string, string | number | boolean | string[]>;

// Meta: "a screen name can only contain alphabets and underscores".
const SCREEN_ID = /^[A-Z][A-Z_]{0,49}$/;
/** Meta label limits: inputs, dropdowns and text areas 20, date pickers 40, opt-ins 120. */
export function labelLimit(type: FlowFieldType): number {
  if (type === "date") return 40;
  if (type === "boolean") return 120;
  if (type === "multi_choice") return 30;
  return 20;
}
const MAX_ROUTE_BRANCHES = 10;
const FIELD_NAME = /^[a-z][a-z0-9_]{0,49}$/;
const MAX_SCREENS = 10;
const MAX_FIELDS = 20;
const LEAD_KEYS = new Set(["name", "service", "message", "city", "email", "pincode"]);

const SENSITIVE_NAME =
  /(aadhaar|aadhar|uid_?no|pan_?(no|num|number|card_?no)|passport_?no|voter_?id|password|passcode|otp|mpin|^pin$|cvv|card_?number|account_?(no|number)|ifsc|upi)/;

export function isSensitiveField(field: Pick<FlowField, "name" | "sensitive">): boolean {
  return field.sensitive === true || SENSITIVE_NAME.test(field.name);
}

/** "123456789012" → "XXXXXXXX9012"; short values are fully masked. */
export function maskValue(value: string): string {
  const v = value.replace(/\s+/g, "");
  if (v.length <= 4) return "X".repeat(v.length);
  return `${"X".repeat(v.length - 4)}${v.slice(-4)}`;
}

export class FlowConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FlowConfigError";
  }
}

/** Checks a stored config before use. Throws FlowConfigError with the first problem. */
export function validateFlowConfig(input: unknown): FlowConfig {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new FlowConfigError("config must be an object");
  const raw = input as Record<string, unknown>;
  if (!Array.isArray(raw.screens) || raw.screens.length === 0) throw new FlowConfigError("screens must be a non-empty array");
  if (raw.screens.length > MAX_SCREENS) throw new FlowConfigError(`at most ${MAX_SCREENS} screens`);

  const ids = new Set<string>();
  const screens: FlowScreenConfig[] = [];
  for (const s of raw.screens as unknown[]) {
    if (!s || typeof s !== "object") throw new FlowConfigError("screen must be an object");
    const screen = s as FlowScreenConfig;
    if (typeof screen.id !== "string" || !SCREEN_ID.test(screen.id)) {
      throw new FlowConfigError(`screen id must be UPPER_SNAKE letters: ${String(screen.id)}`);
    }
    if (screen.id === "SUCCESS") throw new FlowConfigError("SUCCESS is reserved by Meta");
    if (ids.has(screen.id)) throw new FlowConfigError(`duplicate screen ${screen.id}`);
    ids.add(screen.id);
    if (!Array.isArray(screen.fields)) throw new FlowConfigError(`${screen.id}: fields must be an array`);
    if (screen.fields.length > MAX_FIELDS) throw new FlowConfigError(`${screen.id}: at most ${MAX_FIELDS} fields`);
    const names = new Set<string>();
    for (const f of screen.fields) {
      if (!f || typeof f !== "object") throw new FlowConfigError(`${screen.id}: field must be an object`);
      if (typeof f.name !== "string" || !FIELD_NAME.test(f.name)) {
        throw new FlowConfigError(`${screen.id}: field name must be snake_case: ${String(f.name)}`);
      }
      if (names.has(f.name)) throw new FlowConfigError(`${screen.id}: duplicate field ${f.name}`);
      names.add(f.name);
      if (!FLOW_FIELD_TYPES.includes(f.type)) throw new FlowConfigError(`${screen.id}.${f.name}: unknown type ${String(f.type)}`);
      if ((f.type === "choice" || f.type === "multi_choice") && !f.optionsSource) {
        if (!Array.isArray(f.options) || f.options.length === 0) {
          throw new FlowConfigError(`${screen.id}.${f.name}: choice needs options or optionsSource`);
        }
        for (const o of f.options) {
          if (!o || typeof o.id !== "string" || !o.id || typeof o.title !== "string" || !o.title) {
            throw new FlowConfigError(`${screen.id}.${f.name}: option needs id and title`);
          }
        }
      }
      if (f.label !== undefined && (typeof f.label !== "string" || f.label.length > labelLimit(f.type))) {
        throw new FlowConfigError(`${screen.id}.${f.name}: label longer than ${labelLimit(f.type)} characters`);
      }
      if (f.helperText !== undefined && (typeof f.helperText !== "string" || f.helperText.length > 80)) {
        throw new FlowConfigError(`${screen.id}.${f.name}: helperText longer than 80 characters`);
      }
      if (f.requireTrue && f.type !== "boolean") throw new FlowConfigError(`${screen.id}.${f.name}: requireTrue is for boolean fields`);
      if (f.options && f.options.length > 20 && f.type === "multi_choice") {
        throw new FlowConfigError(`${screen.id}.${f.name}: at most 20 options`);
      }
      if (f.optionsSource !== undefined && f.optionsSource !== "services") {
        throw new FlowConfigError(`${screen.id}.${f.name}: unknown optionsSource`);
      }
    }
    screens.push(screen);
  }

  if (typeof raw.firstScreen !== "string" || !ids.has(raw.firstScreen)) {
    throw new FlowConfigError("firstScreen must name a screen");
  }

  for (const screen of screens) {
    for (const target of routeTargets(screen.next)) {
      if (!ids.has(target)) throw new FlowConfigError(`${screen.id}: next screen ${target} does not exist`);
    }
    if (routeTargets(screen.next).length > MAX_ROUTE_BRANCHES) throw new FlowConfigError(`${screen.id}: at most ${MAX_ROUTE_BRANCHES} branches`);
    if (screen.submitLabel !== undefined && (typeof screen.submitLabel !== "string" || screen.submitLabel.length > 35)) {
      throw new FlowConfigError(`${screen.id}: submitLabel longer than 35 characters`);
    }
    if (screen.title !== undefined && (typeof screen.title !== "string" || screen.title.length > 30)) {
      throw new FlowConfigError(`${screen.id}: title longer than 30 characters`);
    }
    if (screen.next && typeof screen.next === "object") {
      if (!screen.fields.some((f) => f.name === (screen.next as { field: string }).field)) {
        throw new FlowConfigError(`${screen.id}: route field ${screen.next.field} is not on this screen`);
      }
    }
  }
  if (!screens.some((s) => !s.next)) throw new FlowConfigError("no screen completes the Flow");

  return { firstScreen: raw.firstScreen, screens };
}

function routeTargets(route: FlowRoute | undefined): string[] {
  if (!route) return [];
  if (typeof route === "string") return [route];
  return [...Object.values(route.cases ?? {}), ...(route.default ? [route.default] : [])];
}

export function validateLeadFieldMap(input: unknown): LeadFieldMap {
  if (input == null) return {};
  if (typeof input !== "object" || Array.isArray(input)) throw new FlowConfigError("lead_field_map must be an object");
  const out: LeadFieldMap = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!LEAD_KEYS.has(key)) throw new FlowConfigError(`lead_field_map: unknown lead field ${key}`);
    if (typeof value !== "string" || !value) throw new FlowConfigError(`lead_field_map.${key} must be a string`);
    out[key as keyof LeadFieldMap] = value;
  }
  return out;
}

export function findScreen(config: FlowConfig, id: string | null | undefined): FlowScreenConfig | null {
  if (!id) return null;
  return config.screens.find((s) => s.id === id) ?? null;
}

/** The next screen id after `screen`, given the answers; null = complete. */
export function nextScreen(screen: FlowScreenConfig, answers: FlowAnswers): string | null {
  const route = screen.next;
  if (!route) return null;
  if (typeof route === "string") return route;
  const value = answers[route.field];
  const key = Array.isArray(value) ? value[0] : value;
  return (key !== undefined && route.cases[String(key)]) || route.default || null;
}

/* ── answer validation ─────────────────────────────────────────────────── */

export type FieldErrors = Record<string, string>;

export type ValidationResult = { ok: true; answers: FlowAnswers } | { ok: false; errors: FieldErrors };

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validates one screen's submitted data against its fields. Returns normalized
 * answers (trimmed, typed, sensitive values masked) or per-field messages in
 * Hinglish for the customer. Unknown keys are dropped.
 */
export function validateScreenData(
  screen: FlowScreenConfig,
  data: Record<string, unknown> | null | undefined,
  dynamicOptions: Record<string, FlowOption[]> = {},
): ValidationResult {
  const errors: FieldErrors = {};
  const answers: FlowAnswers = {};
  const input = data ?? {};

  for (const field of screen.fields) {
    const raw = input[field.name];
    const empty =
      raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "") || (Array.isArray(raw) && raw.length === 0);
    if (empty) {
      if (field.required || field.requireTrue) errors[field.name] = field.requireTrue ? "Aage badhne ke liye sahmati dein." : "Yeh zaroori hai.";
      continue;
    }

    const result = normalizeField(field, raw, dynamicOptions[field.name] ?? field.options ?? []);
    if ("error" in result) {
      errors[field.name] = result.error;
      continue;
    }
    if (field.requireTrue && result.value !== true) {
      errors[field.name] = "Aage badhne ke liye sahmati dein.";
      continue;
    }
    let value = result.value;
    if (typeof value === "string" && isSensitiveField(field)) value = maskValue(value);
    answers[field.name] = value;
  }

  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, answers };
}

function normalizeField(
  field: FlowField,
  raw: unknown,
  options: FlowOption[],
): { value: string | number | boolean | string[] } | { error: string } {
  const text = typeof raw === "string" ? raw.trim() : typeof raw === "number" || typeof raw === "boolean" ? String(raw) : null;

  switch (field.type) {
    case "text":
    case "long_text": {
      if (text === null) return { error: "Sahi jawab likhein." };
      const max = field.maxLength ?? (field.type === "text" ? 120 : 1000);
      if (text.length > max) return { error: `Zyada se zyada ${max} akshar.` };
      if (field.minLength && text.length < field.minLength) return { error: `Kam se kam ${field.minLength} akshar.` };
      return { value: text.replace(/[\u0000-\u001f\u007f]/g, " ") };
    }
    case "phone": {
      const digits = (text ?? "").replace(/\D/g, "");
      const local = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
      if (!/^[6-9]\d{9}$/.test(local)) return { error: "10 ank ka sahi mobile number likhein." };
      return { value: local };
    }
    case "email": {
      if (!text || !EMAIL.test(text)) return { error: "Sahi email likhein." };
      return { value: text.toLowerCase() };
    }
    case "pincode": {
      const digits = (text ?? "").replace(/\D/g, "");
      if (!/^[1-9]\d{5}$/.test(digits)) return { error: "6 ank ka sahi pincode likhein." };
      return { value: digits };
    }
    case "number": {
      const n = typeof raw === "number" ? raw : Number(text);
      if (!Number.isFinite(n)) return { error: "Sirf number likhein." };
      if (field.min !== undefined && n < field.min) return { error: `Kam se kam ${field.min}.` };
      if (field.max !== undefined && n > field.max) return { error: `Zyada se zyada ${field.max}.` };
      return { value: n };
    }
    case "date": {
      if (!text || !DATE.test(text) || Number.isNaN(Date.parse(`${text}T00:00:00Z`))) return { error: "Sahi tareekh chunein." };
      return { value: text };
    }
    case "boolean": {
      if (raw === true || text === "true") return { value: true };
      if (raw === false || text === "false") return { value: false };
      return { error: "Haan ya na chunein." };
    }
    case "choice": {
      if (!text || !options.some((o) => o.id === text)) return { error: "Di gayi list mein se chunein." };
      return { value: text };
    }
    case "multi_choice": {
      const list = Array.isArray(raw) ? raw.map(String) : text ? [text] : [];
      if (!list.length || list.some((id) => !options.some((o) => o.id === id))) return { error: "Di gayi list mein se chunein." };
      return { value: Array.from(new Set(list)) };
    }
  }
}

/* ── row mapping ───────────────────────────────────────────────────────── */

/** Maps a `whatsapp_flow_definitions` row; throws FlowConfigError when the stored config is invalid. */
export function definitionFromRow(row: Record<string, unknown>): FlowDefinition {
  return {
    id: String(row.id),
    key: String(row.key),
    version: Number(row.version ?? 1),
    name: String(row.name ?? row.key),
    serviceSlug: row.service_slug ? String(row.service_slug) : null,
    metaFlowId: String(row.meta_flow_id),
    status: (row.status as FlowDefinition["status"]) ?? "draft",
    ctaText: String(row.cta_text ?? "Form bharein"),
    bodyText: String(row.body_text ?? "Neeche button dabakar form bharein."),
    config: validateFlowConfig(row.config),
    leadFieldMap: validateLeadFieldMap(row.lead_field_map),
    sessionTtlMinutes: Number(row.session_ttl_minutes ?? 1440),
  };
}

/** Builds lead fields from answers using the definition's map. Literal values start with "=". */
export function mapAnswersToLead(
  map: LeadFieldMap,
  answers: FlowAnswers,
  optionTitles: Record<string, Record<string, string>> = {},
): Partial<Record<keyof LeadFieldMap, string>> {
  const out: Partial<Record<keyof LeadFieldMap, string>> = {};
  for (const [leadKey, source] of Object.entries(map) as Array<[keyof LeadFieldMap, string]>) {
    if (source.startsWith("=")) {
      out[leadKey] = source.slice(1).slice(0, 500);
      continue;
    }
    const value = answers[source];
    if (value === undefined) continue;
    const titles = optionTitles[source] ?? {};
    const text = Array.isArray(value) ? value.map((v) => titles[v] ?? v).join(", ") : titles[String(value)] ?? String(value);
    if (text) out[leadKey] = text.slice(0, leadKey === "message" ? 2000 : 200);
  }
  return out;
}
