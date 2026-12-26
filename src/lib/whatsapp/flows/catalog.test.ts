import { describe, expect, it } from "vitest";

import { FLOW_CATALOG, findCatalogFlow, ITR_FILING_FLOW, PAN_CARD_FLOW } from "@/lib/whatsapp/flows/catalog";
import {
  FlowConfigError,
  findScreen,
  isSensitiveField,
  labelLimit,
  mapAnswersToLead,
  nextScreen,
  validateFlowConfig,
  validateLeadFieldMap,
  validateScreenData,
  type FlowAnswers,
  type FlowConfig,
} from "@/lib/whatsapp/flows/definition";
import { buildMetaFlowJson } from "@/lib/whatsapp/flows/flow-json";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Walks a Flow screen by screen, like the endpoint does, and returns the visited ids. */
function walk(config: FlowConfig, inputs: Record<string, Record<string, unknown>>): { path: string[]; answers: FlowAnswers } {
  const path: string[] = [];
  let answers: FlowAnswers = {};
  let id: string | null = config.firstScreen;
  while (id) {
    const screen = findScreen(config, id)!;
    path.push(id);
    const checked = validateScreenData(screen, inputs[id]);
    if (!checked.ok) throw new Error(`${id}: ${JSON.stringify(checked.errors)}`);
    answers = { ...answers, ...checked.answers };
    id = nextScreen(screen, answers);
  }
  return { path, answers };
}

const CONTACT = { city: "Jaipur", pincode: "302001", call_time: "evening", consent: true };

describe("service Flow catalog", () => {
  it("has valid configs, lead maps and unique keys", () => {
    const keys = new Set<string>();
    for (const flow of FLOW_CATALOG) {
      expect(() => validateFlowConfig(flow.config)).not.toThrow();
      expect(() => validateLeadFieldMap(flow.leadFieldMap)).not.toThrow();
      expect(flow.key).toMatch(/^[a-z0-9][a-z0-9_]{1,62}$/);
      expect(flow.ctaText.length).toBeLessThanOrEqual(20);
      keys.add(flow.key);
    }
    expect(keys.size).toBe(FLOW_CATALOG.length);
    expect(findCatalogFlow("itr_filing")).toBe(ITR_FILING_FLOW);
    expect(findCatalogFlow("nope")).toBeNull();
  });

  it("never asks for documents, identity numbers or bank details", () => {
    for (const flow of FLOW_CATALOG) {
      for (const screen of flow.config.screens) {
        for (const field of screen.fields) {
          expect(isSensitiveField(field), `${flow.key}.${field.name}`).toBe(false);
          expect(field.name).not.toMatch(/pan_number|aadhaar|document|upload|bank|account|ifsc/);
        }
      }
    }
  });

  it("requires consent on the last screen of each Flow", () => {
    for (const flow of FLOW_CATALOG) {
      const last = flow.config.screens.find((s) => !s.next)!;
      const consent = last.fields.find((f) => f.name === "consent")!;
      expect(consent.requireTrue).toBe(true);
      const refused = validateScreenData(last, { ...CONTACT, consent: false });
      expect(refused.ok).toBe(false);
      if (!refused.ok) expect(refused.errors.consent).toMatch(/sahmati/);
    }
  });

  it("PAN: a correction request goes through CORRECTION, a new one skips it", () => {
    const request = { full_name: "Ravi Kumar", father_name: "Mohan Lal", dob: "1990-05-01", mobile: "9876543210" };
    const correction = walk(PAN_CARD_FLOW.config, {
      REQUEST: { ...request, request_type: "correction" },
      CORRECTION: { correction_items: ["name", "dob"], correction_details: "Naam mein spelling galat" },
      ADDRESS: CONTACT,
    });
    expect(correction.path).toEqual(["REQUEST", "CORRECTION", "ADDRESS"]);

    const fresh = walk(PAN_CARD_FLOW.config, { REQUEST: { ...request, request_type: "new", email: "" }, ADDRESS: CONTACT });
    expect(fresh.path).toEqual(["REQUEST", "ADDRESS"]);
    expect(mapAnswersToLead(PAN_CARD_FLOW.leadFieldMap, fresh.answers)).toEqual({
      name: "Ravi Kumar",
      service: "PAN Card",
      city: "Jaipur",
      pincode: "302001",
    });
  });

  it("ITR: three screens and a lead for ITR Filing", () => {
    const { path, answers } = walk(ITR_FILING_FLOW.config, {
      BASICS: { full_name: "Sita Devi", mobile: "+91 98765 43210", email: "Sita@Example.com", assessment_year: "ay_2026_27", income_sources: ["salary"] },
      DETAILS: { has_form16: "yes", income_range: "7l_12l" },
      CONTACT,
    });
    expect(path).toEqual(["BASICS", "DETAILS", "CONTACT"]);
    expect(answers.mobile).toBe("9876543210");
    expect(mapAnswersToLead(ITR_FILING_FLOW.leadFieldMap, answers)).toMatchObject({ service: "ITR Filing", email: "sita@example.com" });
  });
});

describe("definition limits (Meta Flow JSON rules)", () => {
  const base = (patch: Json = {}, field: Json = {}): unknown => ({
    firstScreen: "ONE",
    screens: [{ id: "ONE", fields: [{ name: "a", type: "text", ...field }], ...patch }],
  });

  it("rejects digits in screen ids", () => {
    expect(() => validateFlowConfig({ firstScreen: "STEP1", screens: [{ id: "STEP1", fields: [] }] })).toThrow(FlowConfigError);
  });

  it("rejects over-long labels, helper text, titles and footer labels", () => {
    expect(() => validateFlowConfig(base({}, { label: "x".repeat(labelLimit("text") + 1) }))).toThrow(/label/);
    expect(() => validateFlowConfig(base({}, { helperText: "x".repeat(81) }))).toThrow(/helperText/);
    expect(() => validateFlowConfig(base({ title: "x".repeat(31) }))).toThrow(/title/);
    expect(() => validateFlowConfig(base({ submitLabel: "x".repeat(36) }))).toThrow(/submitLabel/);
  });

  it("allows requireTrue only on boolean fields", () => {
    expect(() => validateFlowConfig(base({}, { requireTrue: true }))).toThrow(/requireTrue/);
  });

  it("rejects more than 10 route branches", () => {
    const targets = Array.from({ length: 11 }, (_, i) => `T_${"ABCDEFGHIJK"[i]}`);
    const config = {
      firstScreen: "ONE",
      screens: [
        { id: "ONE", fields: [{ name: "a", type: "text" }], next: { field: "a", cases: Object.fromEntries(targets.map((t) => [t, t])) } },
        ...targets.map((t) => ({ id: t, fields: [] })),
      ],
    };
    expect(() => validateFlowConfig(config)).toThrow(FlowConfigError);
  });
});

describe("buildMetaFlowJson", () => {
  for (const flow of FLOW_CATALOG) {
    it(`${flow.key}: follows the Flow JSON rules`, () => {
      const json = buildMetaFlowJson(flow.config) as Json;
      expect(json.version).toBe("7.1");
      expect(json).not.toHaveProperty("data_api_version");
      expect(json.screens[0].id).toBe(flow.config.firstScreen);

      const ids = json.screens.map((s: Json) => s.id);
      for (const screen of json.screens as Json[]) {
        expect(screen.id).toMatch(/^[A-Z_]+$/);
        expect(screen.id).not.toBe("SUCCESS");
        for (const target of json.routing_model[screen.id]) expect(ids).toContain(target);

        const form = screen.layout.children.find((c: Json) => c.type === "Form");
        const footers = form.children.filter((c: Json) => c.type === "Footer");
        expect(footers).toHaveLength(1);
        expect(footers[0].label.length).toBeLessThanOrEqual(35);
        expect(footers[0]["on-click-action"].name).toBe("data_exchange");
        expect(form["error-messages"]).toBe("${data.error_messages}");
        expect(form.children.length).toBeLessThanOrEqual(50);

        const config = flow.config.screens.find((s) => s.id === screen.id)!;
        expect(Object.keys(footers[0]["on-click-action"].payload).sort()).toEqual(config.fields.map((f) => f.name).sort());
        expect(Boolean(screen.terminal)).toBe(!config.next);

        for (const c of form.children.filter((x: Json) => x.type !== "Footer")) {
          const limit = c.type === "OptIn" ? 120 : c.type === "DatePicker" ? 40 : c.type === "CheckboxGroup" ? 30 : 20;
          expect(c.label.length, `${screen.id}.${c.name}`).toBeLessThanOrEqual(limit);
          if (typeof c["data-source"] === "string") {
            const key = c["data-source"].slice("${data.".length, -1);
            expect(screen.data[key].__example__.length).toBeGreaterThan(0);
          }
        }
        expect(screen.data.error_messages.__example__).toEqual({});
        for (const decl of Object.values(screen.data) as Json[]) expect(decl).toHaveProperty("__example__");
      }
    });
  }

  it("uses a Dropdown for long or runtime option lists and an OptIn for consent", () => {
    const json = buildMetaFlowJson({
      firstScreen: "ONE",
      screens: [
        {
          id: "ONE",
          fields: [
            { name: "service", type: "choice", optionsSource: "services", required: true },
            { name: "ok", type: "boolean", requireTrue: true },
          ],
        },
      ],
    }) as Json;
    const form = json.screens[0].layout.children[0];
    expect(form.children[0]).toMatchObject({ type: "Dropdown", "data-source": "${data.service_options}", required: true });
    expect(form.children[1]).toMatchObject({ type: "OptIn", required: true });
  });

  it("throws for an invalid config", () => {
    expect(() => buildMetaFlowJson({ firstScreen: "NOPE", screens: [] })).toThrow(FlowConfigError);
  });
});
