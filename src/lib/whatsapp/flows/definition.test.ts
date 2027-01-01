import { describe, expect, it } from "vitest";

import {
  definitionFromRow,
  isSensitiveField,
  mapAnswersToLead,
  maskValue,
  nextScreen,
  validateFlowConfig,
  validateLeadFieldMap,
  validateScreenData,
  type FlowScreenConfig,
} from "@/lib/whatsapp/flows/definition";
import { SAMPLE_CONFIG, sampleDefinitionRow } from "@/test/flow-fixtures";

const clone = <T,>(v: T): T => structuredClone(v);

describe("validateFlowConfig", () => {
  it("accepts the sample", () => {
    expect(validateFlowConfig(SAMPLE_CONFIG).screens).toHaveLength(3);
  });

  it.each([
    ["no screens", { firstScreen: "A", screens: [] }, "non-empty"],
    ["bad screen id", { firstScreen: "a", screens: [{ id: "a", fields: [] }] }, "UPPER_SNAKE"],
    ["reserved SUCCESS", { firstScreen: "SUCCESS", screens: [{ id: "SUCCESS", fields: [] }] }, "reserved"],
    ["unknown first", { firstScreen: "B", screens: [{ id: "A", fields: [] }] }, "firstScreen"],
    ["dangling next", { firstScreen: "A", screens: [{ id: "A", fields: [], next: "B" }] }, "does not exist"],
    ["no end", { firstScreen: "A", screens: [{ id: "A", fields: [], next: "A" }] }, "completes"],
    ["bad type", { firstScreen: "A", screens: [{ id: "A", fields: [{ name: "doc", type: "upload" }] }] }, "unknown type"],
    ["choice without options", { firstScreen: "A", screens: [{ id: "A", fields: [{ name: "c", type: "choice" }] }] }, "options"],
    ["dup field", { firstScreen: "A", screens: [{ id: "A", fields: [{ name: "x", type: "text" }, { name: "x", type: "text" }] }] }, "duplicate"],
    [
      "route on missing field",
      { firstScreen: "A", screens: [{ id: "A", fields: [], next: { field: "z", cases: { a: "B" } } }, { id: "B", fields: [] }] },
      "not on this screen",
    ],
  ])("rejects %s", (_name, config, message) => {
    expect(() => validateFlowConfig(config)).toThrow(message);
  });

  it("rejects an unknown lead field", () => {
    expect(() => validateLeadFieldMap({ password: "x" })).toThrow("unknown lead field");
    expect(validateLeadFieldMap(null)).toEqual({});
  });

  it("maps a row and refuses a broken stored config", () => {
    expect(definitionFromRow(sampleDefinitionRow()).key).toBe("pan_card_apply");
    expect(() => definitionFromRow(sampleDefinitionRow({ config: { screens: [] } }))).toThrow();
  });
});

describe("validateScreenData", () => {
  const details = SAMPLE_CONFIG.screens[0] as FlowScreenConfig;
  const address = SAMPLE_CONFIG.screens[2] as FlowScreenConfig;

  it("normalizes good answers and drops unknown keys", () => {
    const result = validateScreenData(details, {
      full_name: "  Riya Sharma ",
      mobile: "+91 98765 43210",
      applicant_type: "self",
      injected: "x",
    });
    expect(result).toEqual({ ok: true, answers: { full_name: "Riya Sharma", mobile: "9876543210", applicant_type: "self" } });
  });

  it("returns Hinglish per-field errors", () => {
    const result = validateScreenData(details, { full_name: "", mobile: "12345", applicant_type: "boss" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(Object.keys(result.errors).sort()).toEqual(["applicant_type", "full_name", "mobile"]);
      expect(result.errors.full_name).toBe("Yeh zaroori hai.");
    }
  });

  it("validates pincode and masks identity numbers", () => {
    expect(validateScreenData(address, { city: "Patna", pincode: "012345" }).ok).toBe(false);
    const ok = validateScreenData(address, { city: "Patna", pincode: "800001", aadhaar_number: "1234 5678 9012" });
    expect(ok).toEqual({ ok: true, answers: { city: "Patna", pincode: "800001", aadhaar_number: "XXXXXXXX9012" } });
  });

  it.each([
    [{ name: "e", type: "email" }, "A@B.in", "a@b.in"],
    [{ name: "n", type: "number", min: 1, max: 10 }, "5", 5],
    [{ name: "d", type: "date" }, "2026-12-11", "2026-12-11"],
    [{ name: "b", type: "boolean" }, true, true],
    [{ name: "m", type: "multi_choice", options: [{ id: "a", title: "A" }, { id: "b", title: "B" }] }, ["a", "b", "a"], ["a", "b"]],
  ])("accepts %o", (field, raw, expected) => {
    const screen = { id: "S", fields: [field] } as FlowScreenConfig;
    expect(validateScreenData(screen, { [field.name]: raw })).toEqual({ ok: true, answers: { [field.name]: expected } });
  });

  it.each([
    [{ name: "e", type: "email" }, "nope"],
    [{ name: "n", type: "number", max: 10 }, "11"],
    [{ name: "d", type: "date" }, "11/12/2026"],
    [{ name: "t", type: "text", maxLength: 3 }, "abcd"],
  ])("rejects %o", (field, raw) => {
    const screen = { id: "S", fields: [field] } as FlowScreenConfig;
    expect(validateScreenData(screen, { [field.name]: raw }).ok).toBe(false);
  });

  it("uses runtime options for optionsSource fields", () => {
    const screen = { id: "S", fields: [{ name: "service", type: "choice", optionsSource: "services" }] } as FlowScreenConfig;
    expect(validateScreenData(screen, { service: "pan-card" }, { service: [{ id: "pan-card", title: "PAN" }] }).ok).toBe(true);
    expect(validateScreenData(screen, { service: "pan-card" }, {}).ok).toBe(false);
  });
});

describe("routing, masking and lead mapping", () => {
  it("routes on a field value with a default", () => {
    const screen = clone(SAMPLE_CONFIG.screens[0]) as FlowScreenConfig;
    expect(nextScreen(screen, { applicant_type: "other" })).toBe("OTHER_PERSON");
    expect(nextScreen(screen, { applicant_type: "self" })).toBe("ADDRESS");
    expect(nextScreen(SAMPLE_CONFIG.screens[2] as FlowScreenConfig, {})).toBeNull();
  });

  it("treats identity-like names as sensitive", () => {
    for (const name of ["aadhaar_number", "pan_no", "otp", "card_number", "account_no", "upi_id"]) {
      expect(isSensitiveField({ name })).toBe(true);
    }
    for (const name of ["pincode", "full_name", "city"]) expect(isSensitiveField({ name })).toBe(false);
    expect(maskValue("1234")).toBe("XXXX");
  });

  it("maps answers, literals and option titles to lead fields", () => {
    expect(
      mapAnswersToLead(
        { name: "full_name", service: "=PAN Card", message: "kind" },
        { full_name: "Riya", kind: "other" },
        { kind: { other: "Kisi aur ke liye" } },
      ),
    ).toEqual({ name: "Riya", service: "PAN Card", message: "Kisi aur ke liye" });
  });
});
