/**
 * The rules Meta enforces on a template, checked before it is submitted.
 *
 * This matters more than it looks: a name Meta rejects is blocked for thirty
 * days, so "submit and see" is an expensive way to discover that capitals are
 * not allowed. Everything here is a rule the Graph API would have answered
 * with a numbered error and no field name.
 */

import { describe, expect, it } from "vitest";

import {
  buildCreateTemplatePayload,
  extractPlaceholders,
  validateTemplateDraft,
  type TemplateDraft,
} from "@/lib/whatsapp/template-draft";

const auth = (over: Partial<TemplateDraft> = {}): TemplateDraft => ({
  name: "login_otp",
  language: "en",
  category: "AUTHENTICATION",
  codeExpirationMinutes: 5,
  ...over,
});

const utility = (over: Partial<TemplateDraft> = {}): TemplateDraft => ({
  name: "order_ready",
  language: "en",
  category: "UTILITY",
  body: "Hello {{1}}, your {{2}} is ready.",
  bodyExamples: ["Rahul", "PAN card"],
  ...over,
});

describe("the name", () => {
  it("accepts what Meta accepts", () => {
    expect(validateTemplateDraft(auth())).toEqual([]);
  });

  it("rejects capitals, spaces and dashes, naming the field", () => {
    for (const name of ["Login_OTP", "login otp", "login-otp", "login.otp"]) {
      const problems = validateTemplateDraft(auth({ name }));
      expect(problems.map((p) => p.field), name).toContain("name");
    }
  });

  it("will not submit an empty name", () => {
    expect(validateTemplateDraft(auth({ name: "   " })).map((p) => p.field)).toContain("name");
  });
});

describe("an authentication template", () => {
  it("refuses a body, because Meta writes it", () => {
    // Typing a message here and seeing it silently dropped is how somebody
    // concludes the template is broken when it is working as designed.
    const problems = validateTemplateDraft(auth({ body: "Your code is {{1}}" }));
    expect(problems.map((p) => p.field)).toContain("body");
  });

  it("keeps the expiry inside Meta's range", () => {
    expect(validateTemplateDraft(auth({ codeExpirationMinutes: 0 })).map((p) => p.field)).toContain(
      "codeExpirationMinutes",
    );
    expect(validateTemplateDraft(auth({ codeExpirationMinutes: 91 })).map((p) => p.field)).toContain(
      "codeExpirationMinutes",
    );
    expect(validateTemplateDraft(auth({ codeExpirationMinutes: 90 }))).toEqual([]);
  });

  it("builds exactly the shape sendWhatsAppOtp can fill", () => {
    // One body parameter and one copy-code button. A template approved with a
    // different shape is approved and still unusable.
    expect(buildCreateTemplatePayload(auth())).toEqual({
      name: "login_otp",
      language: "en",
      category: "AUTHENTICATION",
      components: [
        { type: "BODY", add_security_recommendation: true },
        { type: "FOOTER", code_expiration_minutes: 5 },
        { type: "BUTTONS", buttons: [{ type: "OTP", otp_type: "COPY_CODE" }] },
      ],
    });
  });
});

describe("placeholders", () => {
  it("are found in order", () => {
    expect(extractPlaceholders("Hi {{1}}, your {{2}} is {{3}}")).toEqual([1, 2, 3]);
    expect(extractPlaceholders("{{ 1 }} spaced")).toEqual([1]);
    expect(extractPlaceholders("none here")).toEqual([]);
  });

  it("must run 1, 2, 3 — Meta rejects a gap", () => {
    const problems = validateTemplateDraft(utility({ body: "Hi {{1}}, your {{3}} is ready.", bodyExamples: ["a", "b"] }));
    expect(problems.map((p) => p.message).join(" ")).toContain("in order");
  });

  it("each need a sample value", () => {
    const problems = validateTemplateDraft(utility({ bodyExamples: ["Rahul"] }));
    expect(problems.map((p) => p.field)).toContain("bodyExamples");
  });

  it("carry their samples into the payload the way Meta nests them", () => {
    const payload = buildCreateTemplatePayload(utility());
    expect(payload.components[0]).toEqual({
      type: "BODY",
      text: "Hello {{1}}, your {{2}} is ready.",
      example: { body_text: [["Rahul", "PAN card"]] },
    });
  });

  it("add no example block when the body has no variables", () => {
    const payload = buildCreateTemplatePayload(utility({ body: "Your document is ready.", bodyExamples: [] }));
    expect(payload.components[0]).toEqual({ type: "BODY", text: "Your document is ready." });
  });
});

describe("a utility template", () => {
  it("needs a message", () => {
    expect(validateTemplateDraft(utility({ body: "  " })).map((p) => p.field)).toContain("body");
  });

  it("holds the body under Meta's 1024 characters", () => {
    expect(validateTemplateDraft(utility({ body: "x".repeat(1025), bodyExamples: [] })).map((p) => p.field)).toContain(
      "body",
    );
  });

  it("holds the footer under Meta's 60", () => {
    expect(validateTemplateDraft(utility({ footer: "x".repeat(61) })).map((p) => p.field)).toContain("footer");
  });

  it("includes the footer only when there is one", () => {
    expect(buildCreateTemplatePayload(utility()).components).toHaveLength(1);
    expect(buildCreateTemplatePayload(utility({ footer: "DigiConnect Dukan" })).components[1]).toEqual({
      type: "FOOTER",
      text: "DigiConnect Dukan",
    });
  });

  it("reports every problem at once, not the first", () => {
    // Fixing one field, resubmitting and being told about the next is the
    // guessing game this validator exists to end.
    const problems = validateTemplateDraft({
      name: "Bad Name",
      language: "",
      category: "UTILITY",
      body: "",
    });
    expect(problems.length).toBeGreaterThanOrEqual(3);
    expect(problems.map((p) => p.field).sort()).toEqual(["body", "language", "name"]);
  });
});

describe("the category", () => {
  it("must be one Meta knows", () => {
    const problems = validateTemplateDraft(auth({ category: "SOMETHING" as never }));
    expect(problems.map((p) => p.field)).toContain("category");
  });
});
