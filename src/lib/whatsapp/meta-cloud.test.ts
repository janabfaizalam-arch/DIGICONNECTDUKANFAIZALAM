import { createHmac } from "crypto";
import { describe, expect, it } from "vitest";

import {
  buildMetaTemplatePayload,
  buildMetaTextPayload,
  fetchMetaIdentity,
  fetchMetaTemplates,
  interpretMetaResponse,
  loadMetaConfig,
  parseMetaInboundMessages,
  UNSUPPORTED_MESSAGE_TEXT,
  parseMetaStatusEvents,
  sanitizeMetaTextParam,
  verifyMetaSignature,
} from "@/lib/whatsapp/meta-cloud";

const ENV = {
  META_WHATSAPP_PHONE_NUMBER_ID: "1303931342795977",
  META_WHATSAPP_ACCESS_TOKEN: "EAAG-test-token-should-never-leak",
  META_WHATSAPP_WABA_ID: "1422131553084116",
} as unknown as NodeJS.ProcessEnv;

describe("Meta config", () => {
  it("needs the phone number id and token", () => {
    expect(loadMetaConfig({} as NodeJS.ProcessEnv).ok).toBe(false);
    expect(loadMetaConfig({ ...ENV, META_WHATSAPP_PHONE_NUMBER_ID: "abc" }).ok).toBe(false);
    const loaded = loadMetaConfig({ ...ENV, META_WHATSAPP_API_VERSION: "24.0" });
    expect(loaded.ok && loaded.config).toMatchObject({
      phoneNumberId: "1303931342795977",
      graphVersion: "v24.0",
      wabaId: "1422131553084116",
    });
  });
});

describe("Meta payloads", () => {
  it("maps params to the body, media to a document header and OTP to a url button", () => {
    const payload = buildMetaTemplatePayload({
      to: "919876543210",
      templateName: "login_otp",
      language: "en",
      bodyParams: ["482913"],
      buttons: [{ type: "button", sub_type: "url", index: 0, parameters: [{ type: "text", text: "482913" }] }],
      media: { url: "https://x.test/doc.pdf", filename: "doc.pdf" },
    });
    expect(payload).toMatchObject({ messaging_product: "whatsapp", to: "919876543210", type: "template" });
    expect(payload.template.components).toEqual([
      { type: "header", parameters: [{ type: "document", document: { link: "https://x.test/doc.pdf", filename: "doc.pdf" } }] },
      { type: "body", parameters: [{ type: "text", text: "482913" }] },
      { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: "482913" }] },
    ]);
  });

  it("builds a plain text message", () => {
    expect(buildMetaTextPayload({ to: "919876543210", body: "Namaste" })).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "919876543210",
      type: "text",
      text: { body: "Namaste", preview_url: false },
    });
  });

  it("flattens text Meta would reject", () => {
    expect(sanitizeMetaTextParam(" a\nb\t c      d ")).toBe("a b c d");
  });
});

describe("Meta responses", () => {
  it("reads the wamid on success", () => {
    expect(interpretMetaResponse(200, { messages: [{ id: "wamid.X" }] })).toEqual({ ok: true, messageId: "wamid.X", httpStatus: 200 });
  });

  it("classifies token, rate-limit, window and template errors", () => {
    expect(interpretMetaResponse(401, { error: { code: 190, message: "expired" } })).toMatchObject({ code: "meta_auth_failed" });
    expect(interpretMetaResponse(400, { error: { code: 131056 } })).toMatchObject({ code: "meta_rate_limited" });
    expect(interpretMetaResponse(400, { error: { code: 131047 } })).toMatchObject({ code: "outside_service_window" });
    expect(interpretMetaResponse(404, { error: { code: 132001, message: "Template name does not exist" } })).toMatchObject({
      code: "template_not_approved",
      metaCode: 132001,
    });
    expect(interpretMetaResponse(400, { error: { code: 131026 } })).toMatchObject({ code: "provider_rejected" });
  });
});

describe("template status lookup", () => {
  it("reads the WABA's templates with the bearer token", async () => {
    const loaded = loadMetaConfig(ENV);
    if (!loaded.ok) throw new Error("config");
    let calledUrl = "";
    const fetchImpl = (async (url: string) => {
      calledUrl = url;
      return new Response(JSON.stringify({ data: [{ name: "login_otp", language: "en", status: "APPROVED" }] }));
    }) as unknown as typeof fetch;
    const result = await fetchMetaTemplates(loaded.config, { fetchImpl });
    expect(calledUrl).toContain("/v23.0/1422131553084116/message_templates");
    expect(result).toEqual({ ok: true, templates: [{ name: "login_otp", language: "en", status: "APPROVED" }] });
  });

  it("needs the WABA id", async () => {
    const loaded = loadMetaConfig({ ...ENV, META_WHATSAPP_WABA_ID: "" });
    if (!loaded.ok) throw new Error("config");
    expect(await fetchMetaTemplates(loaded.config)).toMatchObject({ ok: false });
  });
});

describe("Meta webhook parsing", () => {
  it("verifies the app-secret signature", async () => {
    const body = '{"object":"whatsapp_business_account"}';
    const sig = `sha256=${createHmac("sha256", "app-secret").update(body).digest("hex")}`;
    expect(await verifyMetaSignature(body, sig, "app-secret")).toBe(true);
    expect(await verifyMetaSignature(`${body} `, sig, "app-secret")).toBe(false);
    expect(await verifyMetaSignature(body, sig, "other")).toBe(false);
    expect(await verifyMetaSignature(body, null, "app-secret")).toBe(false);
  });

  const payload = {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "1422131553084116",
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: "1303931342795977" },
              contacts: [{ wa_id: "919876543210", profile: { name: "Riya" } }],
              statuses: [
                { id: "wamid.1", status: "delivered", timestamp: "1790000000" },
                { id: "wamid.2", status: "failed", errors: [{ code: 131026, title: "Message undeliverable" }] },
              ],
              messages: [
                { id: "wamid.in1", from: "919876543210", type: "text", timestamp: "1790000001", text: { body: "PAN card kab tak?" } },
                { id: "wamid.in2", from: "919876543210", type: "image", image: { caption: "Aadhaar photo" } },
                { id: "wamid.in3", from: "919876543210", type: "button", button: { text: "Yes" } },
              ],
            },
          },
        ],
      },
    ],
  };

  it("extracts delivery statuses", () => {
    expect(parseMetaStatusEvents(payload)).toEqual([
      { messageId: "wamid.1", status: "delivered", timestamp: "1790000000", errorCode: null, errorMessage: null },
      { messageId: "wamid.2", status: "failed", timestamp: null, errorCode: "131026", errorMessage: "Message undeliverable" },
    ]);
    expect(parseMetaStatusEvents({ object: "page", entry: [] })).toEqual([]);
  });

  it("extracts inbound messages with sender, name and readable text", () => {
    const messages = parseMetaInboundMessages(payload);
    expect(messages.map((m) => [m.messageId, m.type, m.text])).toEqual([
      ["wamid.in1", "text", "PAN card kab tak?"],
      ["wamid.in2", "image", "Aadhaar photo"],
      ["wamid.in3", "button", "Yes"],
    ]);
    expect(messages[0]).toMatchObject({ from: "919876543210", profileName: "Riya", toPhoneNumberId: "1303931342795977" });
  });
});

describe("which account and number we are pointed at", () => {
  /** A Graph stub that answers per path, like the real thing. */
  const graph = (routes: Record<string, unknown>, status: Record<string, number> = {}) =>
    (async (url: string) => {
      const hit = Object.keys(routes).find((key) => url.includes(key));
      if (!hit) return new Response(JSON.stringify({ error: { message: "unexpected path" } }), { status: 400 });
      return new Response(JSON.stringify(routes[hit]), { status: status[hit] ?? 200 });
    }) as unknown as typeof fetch;

  it("reads the number and the account, and sees that one owns the other", async () => {
    const loaded = loadMetaConfig(ENV);
    if (!loaded.ok) throw new Error("config");

    const report = await fetchMetaIdentity(loaded.config, {
      fetchImpl: graph({
        "/1303931342795977?fields": {
          id: "1303931342795977",
          display_phone_number: "+91 75710 62710",
          verified_name: "DigiConnect Dukan",
          quality_rating: "GREEN",
        },
        "/1422131553084116?fields": {
          id: "1422131553084116",
          name: "DigiConnect Dukan",
          account_review_status: "APPROVED",
        },
        "/phone_numbers": { data: [{ id: "1303931342795977" }] },
      }),
    });

    expect(report.phone).toMatchObject({ ok: true, identity: { qualityRating: "GREEN" } });
    expect(report.waba).toMatchObject({ ok: true, identity: { name: "DigiConnect Dukan", ownsConfiguredPhone: true } });
  });

  it("still reports the number when the account cannot be read", async () => {
    // The real failure of 3 December: META_WHATSAPP_WABA_ID named an account
    // the token had no access to, while sending — which uses only the phone
    // number id — kept working. One red box for both would have been false.
    const loaded = loadMetaConfig(ENV);
    if (!loaded.ok) throw new Error("config");

    const report = await fetchMetaIdentity(loaded.config, {
      fetchImpl: graph(
        {
          "/1303931342795977?fields": { id: "1303931342795977", display_phone_number: "+91 75710 62710" },
          "/1422131553084116?fields": {
            error: { message: "Unsupported get request. Object with ID '1422131553084116' does not exist", code: 100 },
          },
        },
        { "/1422131553084116?fields": 400 },
      ),
    });

    expect(report.phone.ok).toBe(true);
    expect(report.waba).toMatchObject({ ok: false, configuredId: "1422131553084116" });
    expect(report.waba.ok === false && report.waba.error).toContain("does not exist");
  });

  it("reports which apps are subscribed to the account's webhooks", async () => {
    // The line that was missing from the health screen while every customer
    // message was being dropped.
    const loaded = loadMetaConfig(ENV);
    if (!loaded.ok) throw new Error("config");

    const report = await fetchMetaIdentity(loaded.config, {
      fetchImpl: graph({
        "/1303931342795977?fields": { id: "1303931342795977" },
        "/1422131553084116?fields": { id: "1422131553084116", name: "DigiConnect Dukan" },
        "/subscribed_apps": {
          data: [{ whatsapp_business_api_data: { id: "1411595183718067", name: "DigiConnect Auto Post" } }],
        },
        "/phone_numbers": { data: [{ id: "1303931342795977" }] },
      }),
    });

    expect(report.subscribedApps).toEqual({ ok: true, names: ["DigiConnect Auto Post"] });
  });

  it("reports an empty subscription as empty, not as a failure", async () => {
    // `{"data": []}` is a successful read of a broken setup. Reporting it as
    // an error would hide the one fact that matters.
    const loaded = loadMetaConfig(ENV);
    if (!loaded.ok) throw new Error("config");

    const report = await fetchMetaIdentity(loaded.config, {
      fetchImpl: graph({
        "/1303931342795977?fields": { id: "1303931342795977" },
        "/1422131553084116?fields": { id: "1422131553084116" },
        "/subscribed_apps": { data: [] },
        "/phone_numbers": { data: [{ id: "1303931342795977" }] },
      }),
    });

    expect(report.subscribedApps).toEqual({ ok: true, names: [] });
  });

  it("says the number belongs elsewhere when the account does not list it", async () => {
    const loaded = loadMetaConfig(ENV);
    if (!loaded.ok) throw new Error("config");

    const report = await fetchMetaIdentity(loaded.config, {
      fetchImpl: graph({
        "/1303931342795977?fields": { id: "1303931342795977" },
        "/1422131553084116?fields": { id: "1422131553084116", name: "Another Account" },
        "/phone_numbers": { data: [{ id: "9999999999" }] },
      }),
    });

    expect(report.waba).toMatchObject({ ok: true, identity: { ownsConfiguredPhone: false } });
  });

  it("names the unset variable rather than reporting a Meta error", async () => {
    const loaded = loadMetaConfig({ ...ENV, META_WHATSAPP_WABA_ID: "" });
    if (!loaded.ok) throw new Error("config");

    const report = await fetchMetaIdentity(loaded.config, {
      fetchImpl: graph({ "/1303931342795977?fields": { id: "1303931342795977" } }),
    });

    expect(report.waba).toMatchObject({ ok: false, configuredId: null });
    expect(report.waba.ok === false && report.waba.error).toContain("META_WHATSAPP_WABA_ID");
  });
});

describe("Meta webhook parsing: ad chats and messages without text", () => {
  const wrap = (message: Record<string, unknown>) => ({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: "1500996433093294" },
              contacts: [{ wa_id: "919876543210", profile: { name: "Ravi" } }],
              messages: [{ id: "wamid.X", from: "919876543210", timestamp: "1700000000", ...message }],
            },
          },
        ],
      },
    ],
  });

  it("keeps the Click-to-WhatsApp ad that started the chat", () => {
    const [m] = parseMetaInboundMessages(
      wrap({
        type: "text",
        text: { body: "Hello! Can I get more info on this?" },
        referral: {
          source_url: "https://fb.me/abc",
          source_id: "120253546545790116",
          source_type: "ad",
          headline: "35+ Digital & Government Services",
          media_type: "image",
          ctwa_clid: "ARAk",
        },
      }),
    );
    expect(m.text).toBe("Hello! Can I get more info on this?");
    expect(m.referral).toMatchObject({ sourceType: "ad", sourceId: "120253546545790116", ctwaClid: "ARAk" });
    expect(m.rawPayloadSafe?.referral).toBeTruthy();
  });

  it("gives an unsupported message (e.g. another company's OTP) a readable line and Meta's error", () => {
    const [m] = parseMetaInboundMessages(
      wrap({ type: "unsupported", errors: [{ code: 131051, title: "Message type unknown" }] }),
    );
    expect(m.text).toBe(UNSUPPORTED_MESSAGE_TEXT);
    expect(m.errorCode).toBe("131051");
    expect(m.errorTitle).toBe("Message type unknown");
  });

  it("describes location, contact and reaction messages", () => {
    expect(
      parseMetaInboundMessages(wrap({ type: "location", location: { latitude: 26.8, longitude: 80.9, name: "Shop" } }))[0]
        .text,
    ).toBe("[Location: Shop | 26.8,80.9]");
    expect(
      parseMetaInboundMessages(
        wrap({ type: "contacts", contacts: [{ name: { formatted_name: "Amit" }, phones: [{ phone: "+91 98765 43210" }] }] }),
      )[0].text,
    ).toBe("[Contact: Amit +91 98765 43210]");
    expect(parseMetaInboundMessages(wrap({ type: "reaction", reaction: { emoji: "👍" } }))[0].text).toBe("[Reaction: 👍]");
  });
});
