/**
 * Creating and deleting templates against Meta.
 *
 * The calls themselves are small; what is worth pinning is that a draft is
 * validated before anything leaves the building (a rejected name is blocked
 * for thirty days), that Meta's own error text reaches the caller instead of
 * being flattened into "something went wrong", and that a delete is reported
 * as the one-way door it is.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { createTemplate, deleteTemplate, listAllTemplates } from "@/lib/whatsapp/template-admin";
import { loadMetaConfig } from "@/lib/whatsapp/meta-cloud";

const ENV = {
  META_WHATSAPP_PHONE_NUMBER_ID: "1500996433093294",
  META_WHATSAPP_ACCESS_TOKEN: "EAAG-test-token-should-never-leak",
  META_WHATSAPP_WABA_ID: "1495905612482057",
};

beforeEach(() => {
  for (const [key, value] of Object.entries(ENV)) vi.stubEnv(key, value);
});

type Call = { url: string; method?: string; body?: string; headers?: Record<string, string> };

function recorder(response: unknown, status = 200) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    calls.push({
      url,
      method: init?.method,
      body: typeof init?.body === "string" ? init.body : undefined,
      headers: init?.headers as Record<string, string> | undefined,
    });
    return new Response(JSON.stringify(response), { status });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

describe("listing every template on the account", () => {
  it("asks for the fields the screen shows, and reads the body out of the components", async () => {
    const loaded = loadMetaConfig(ENV as unknown as NodeJS.ProcessEnv);
    if (!loaded.ok) throw new Error("config");

    const { calls, fetchImpl } = recorder({
      data: [
        {
          id: "1127532433312692",
          name: "application_status",
          language: "hi",
          status: "approved",
          category: "utility",
          components: [
            { type: "HEADER", text: "ignored" },
            { type: "BODY", text: "Hello {{1}}, your application is {{2}}." },
          ],
        },
      ],
    });

    const result = await listAllTemplates(loaded.config, { fetchImpl });

    expect(calls[0]?.url).toContain("/1495905612482057/message_templates");
    expect(calls[0]?.url).toContain("rejected_reason");
    expect(result).toEqual({
      ok: true,
      templates: [
        {
          id: "1127532433312692",
          name: "application_status",
          language: "hi",
          status: "APPROVED",
          category: "UTILITY",
          body: "Hello {{1}}, your application is {{2}}.",
          rejectedReason: null,
        },
      ],
    });
  });

  it("says which variable is unset rather than asking Meta a question it cannot answer", async () => {
    const loaded = loadMetaConfig({ ...ENV, META_WHATSAPP_WABA_ID: "" } as unknown as NodeJS.ProcessEnv);
    if (!loaded.ok) throw new Error("config");

    const { calls } = recorder({});
    const result = await listAllTemplates(loaded.config);

    expect(result).toEqual({ ok: false, error: "META_WHATSAPP_WABA_ID is not set." });
    expect(calls).toHaveLength(0);
  });
});

describe("creating a template", () => {
  it("validates before it sends, so a bad name never burns thirty days", async () => {
    const { calls, fetchImpl } = recorder({ id: "1" });
    const result = await createTemplate(
      { name: "Login OTP", language: "en", category: "AUTHENTICATION" },
      { fetchImpl },
    );

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.problems?.map((p) => p.field)).toContain("name");
    expect(calls, "a refused draft must not reach Meta").toHaveLength(0);
  });

  it("posts the built payload with the bearer token", async () => {
    const { calls, fetchImpl } = recorder({ id: "9", status: "PENDING", category: "AUTHENTICATION" });
    const result = await createTemplate(
      { name: "login_otp", language: "en", category: "AUTHENTICATION", codeExpirationMinutes: 10 },
      { fetchImpl },
    );

    expect(result).toEqual({ ok: true, id: "9", status: "PENDING", category: "AUTHENTICATION" });
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.url).toContain("/1495905612482057/message_templates");
    expect(calls[0]?.headers?.Authorization).toBe(`Bearer ${ENV.META_WHATSAPP_ACCESS_TOKEN}`);

    const sent = JSON.parse(calls[0]?.body ?? "{}");
    expect(sent.category).toBe("AUTHENTICATION");
    expect(sent.components).toEqual([
      { type: "BODY", add_security_recommendation: true },
      { type: "FOOTER", code_expiration_minutes: 10 },
      { type: "BUTTONS", buttons: [{ type: "OTP", otp_type: "COPY_CODE" }] },
    ]);
  });

  it("passes Meta's own refusal through instead of a generic failure", async () => {
    // "Template name already exists" and "you are in a 30 day cooldown" need
    // completely different responses from the person reading it.
    const { fetchImpl } = recorder(
      { error: { message: "Template name (login_otp) already exists in en", code: 100 } },
      400,
    );
    const result = await createTemplate({ name: "login_otp", language: "en", category: "AUTHENTICATION" }, { fetchImpl });

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toContain("already exists");
  });

  it("defaults the status to pending rather than claiming approval Meta did not give", async () => {
    const { fetchImpl } = recorder({ id: "9" });
    const result = await createTemplate({ name: "login_otp", language: "en", category: "AUTHENTICATION" }, { fetchImpl });
    expect(result.ok && result.status).toBe("PENDING");
  });
});

describe("deleting a template", () => {
  it("deletes by name, which removes every language of it", async () => {
    const { calls, fetchImpl } = recorder({ success: true });
    const result = await deleteTemplate("login_otp", { fetchImpl });

    expect(result).toEqual({ ok: true });
    expect(calls[0]?.method).toBe("DELETE");
    expect(calls[0]?.url).toContain("message_templates?name=login_otp");
  });

  it("will not send an empty name", async () => {
    const { calls } = recorder({});
    expect(await deleteTemplate("  ")).toEqual({ ok: false, error: "Which template?" });
    expect(calls).toHaveLength(0);
  });
});
