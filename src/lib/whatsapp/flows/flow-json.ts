/**
 * Builds the Meta Flow JSON for a FlowConfig, so the screens customers see and
 * the rules the endpoint enforces come from one definition.
 *
 * Output follows the Flow JSON reference (version 7.1, endpoint-powered):
 * - `routing_model` lists every forward route; terminal screens route nowhere.
 * - Each screen declares the data the endpoint sends (`<field>_options`,
 *   `error_messages`, static data) with the `__example__` values Meta requires.
 * - Inputs sit in a Form named "form"; the Footer sends `data_exchange` with
 *   `${form.<field>}` for every field, which `validateScreenData` checks.
 *
 * The endpoint URL is not part of Flow JSON (set it in WhatsApp Manager or via
 * the Flows API). Always run the result through the WhatsApp Manager validator
 * before publishing: it is the authority on what Meta accepts.
 */

import { labelLimit, validateFlowConfig, type FlowConfig, type FlowField, type FlowRoute, type FlowScreenConfig } from "@/lib/whatsapp/flows/definition";

export const FLOW_JSON_VERSION = "7.1";
const RADIO_MAX_OPTIONS = 5;

type Json = Record<string, unknown>;

function humanize(id: string): string {
  const text = id.toLowerCase().replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function clip(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text;
}

function routeTargets(route: FlowRoute | undefined): string[] {
  if (!route) return [];
  if (typeof route === "string") return [route];
  const all = [...Object.values(route.cases), ...(route.default ? [route.default] : [])];
  return Array.from(new Set(all));
}

function exampleFor(value: unknown): Json {
  if (Array.isArray(value)) {
    const first = value[0];
    const items =
      first && typeof first === "object"
        ? { type: "object", properties: Object.fromEntries(Object.keys(first as Json).map((k) => [k, { type: "string" }])) }
        : { type: "string" };
    return { type: "array", items, __example__: value };
  }
  if (typeof value === "number") return { type: "number", __example__: value };
  if (typeof value === "boolean") return { type: "boolean", __example__: value };
  if (value && typeof value === "object") return { type: "object", __example__: value };
  return { type: "string", __example__: String(value ?? "") };
}

const OPTION_ITEMS = { type: "object", properties: { id: { type: "string" }, title: { type: "string" } } };

function screenData(screen: FlowScreenConfig): Json {
  const data: Json = {};
  for (const [key, value] of Object.entries(screen.data ?? {})) data[key] = exampleFor(value);
  for (const field of screen.fields) {
    if (field.type !== "choice" && field.type !== "multi_choice") continue;
    const example = field.options?.length ? field.options : [{ id: "example", title: "Example" }];
    data[`${field.name}_options`] = {
      type: "array",
      items: OPTION_ITEMS,
      __example__: example.map((o) => ({ id: o.id, title: clip(o.title, 30) })),
    };
  }
  data.error_messages = {
    type: "object",
    properties: Object.fromEntries(screen.fields.map((f) => [f.name, { type: "string" }])),
    __example__: {},
  };
  return data;
}

function component(field: FlowField): Json {
  const label = clip(field.label ?? humanize(field.name), labelLimit(field.type));
  const base: Json = { name: field.name, label };
  if (field.required || field.requireTrue) base.required = true;
  const helper = field.helperText ? { "helper-text": clip(field.helperText, 80) } : {};
  switch (field.type) {
    case "text":
      return { type: "TextInput", ...base, "input-type": "text", "max-chars": field.maxLength ?? 80, ...(field.minLength ? { "min-chars": field.minLength } : {}), ...helper };
    case "phone":
      return { type: "TextInput", ...base, "input-type": "phone", ...helper };
    case "email":
      return { type: "TextInput", ...base, "input-type": "email", ...helper };
    case "pincode":
      return { type: "TextInput", ...base, "input-type": "number", "min-chars": 6, "max-chars": 6, ...helper };
    case "number":
      return { type: "TextInput", ...base, "input-type": "number", ...helper };
    case "long_text":
      return { type: "TextArea", ...base, "max-length": field.maxLength ?? 600, ...helper };
    case "date":
      return { type: "DatePicker", ...base, ...helper };
    case "choice": {
      const radios = !field.optionsSource && (field.options?.length ?? 0) <= RADIO_MAX_OPTIONS;
      return { type: radios ? "RadioButtonsGroup" : "Dropdown", ...base, "data-source": `\${data.${field.name}_options}` };
    }
    case "multi_choice":
      return { type: "CheckboxGroup", ...base, "data-source": `\${data.${field.name}_options}` };
    case "boolean":
      return { type: "OptIn", ...base };
  }
}

function screenJson(screen: FlowScreenConfig): Json {
  const terminal = routeTargets(screen.next).length === 0;
  const payload = Object.fromEntries(screen.fields.map((f) => [f.name, `\${form.${f.name}}`]));
  const children: Json[] = [];
  if (screen.intro) children.push({ type: "TextBody", text: screen.intro });
  children.push({
    type: "Form",
    name: "form",
    "error-messages": "${data.error_messages}",
    children: [
      ...screen.fields.map(component),
      {
        type: "Footer",
        label: clip(screen.submitLabel ?? (terminal ? "Jama karein" : "Aage badhein"), 35),
        "on-click-action": { name: "data_exchange", payload },
      },
    ],
  });
  return {
    id: screen.id,
    title: clip(screen.title ?? humanize(screen.id), 30),
    ...(terminal ? { terminal: true, success: true } : {}),
    data: screenData(screen),
    layout: { type: "SingleColumnLayout", children },
  };
}

/** Meta Flow JSON for a config. Throws FlowConfigError for an invalid config. */
export function buildMetaFlowJson(input: FlowConfig): Json {
  const config = validateFlowConfig(input);
  const first = config.screens.find((s) => s.id === config.firstScreen)!;
  const ordered = [first, ...config.screens.filter((s) => s !== first)];
  return {
    version: FLOW_JSON_VERSION,
    routing_model: Object.fromEntries(ordered.map((s) => [s.id, routeTargets(s.next)])),
    screens: ordered.map(screenJson),
  };
}
