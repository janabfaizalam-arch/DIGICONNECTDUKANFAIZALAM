import { createHash } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { CONSENT_VERSION } from "@/lib/compliance/config";

import {
  buildConversionPayload,
  conversionsApiConfig,
  normalisePhone,
  sendConversionEvent,
} from "./conversions-api";

const sha = (v: string) => createHash("sha256").update(v).digest("hex");

const ENV = { NEXT_PUBLIC_META_PIXEL_ID: "1381214254031222", META_CAPI_ACCESS_TOKEN: "test-token" };

function consentCookie(marketing: boolean) {
  const value = { v: CONSENT_VERSION, analytics: true, marketing, ts: "2026-12-12T00:00:00.000Z" };
  return `dc_consent=${encodeURIComponent(JSON.stringify(value))}`;
}

function request(cookie?: string) {
  return new Request("https://www.rnos.in/api/partner-applications", {
    method: "POST",
    headers: cookie ? { cookie } : {},
  });
}

const EVENT = {
  eventName: "SubmitApplication" as const,
  eventId: "0b6f6a52-1111-4c3e-9e65-123456789abc",
  eventSourceUrl: "https://www.rnos.in/become-dc-partner/apply",
  user: {
    mobile: "9876543210",
    email: " Ramesh@Gmail.com ",
    city: "Kushi Nagar",
    state: "Uttar Pradesh",
    pin: "274403",
    ip: "1.2.3.4",
    userAgent: "Mozilla/5.0",
    fbc: "fb.1.1700000000000.IwAR0abcDEF123",
    fbp: null,
  },
  eventTime: 1_800_000_000,
};

describe("normalisePhone", () => {
  it("adds India's country code", () => {
    expect(normalisePhone("98765 43210")).toBe("919876543210");
    expect(normalisePhone("+91 98765 43210")).toBe("919876543210");
    expect(normalisePhone("12345")).toBe("");
  });
});

describe("buildConversionPayload", () => {
  it("hashes contact details and keeps Meta's ids in the clear", () => {
    const payload = buildConversionPayload(EVENT);
    const [event] = payload.data;
    expect(event).toMatchObject({
      event_name: "SubmitApplication",
      event_id: EVENT.eventId,
      event_time: 1_800_000_000,
      action_source: "website",
      event_source_url: EVENT.eventSourceUrl,
    });
    expect(event.user_data).toEqual({
      ph: [sha("919876543210")],
      em: [sha("ramesh@gmail.com")],
      ct: [sha("kushinagar")],
      st: [sha("uttarpradesh")],
      zp: [sha("274403")],
      country: [sha("in")],
      client_ip_address: "1.2.3.4",
      client_user_agent: "Mozilla/5.0",
      fbc: "fb.1.1700000000000.IwAR0abcDEF123",
    });
    // No plain contact details anywhere in the body.
    const body = JSON.stringify(payload);
    expect(body).not.toContain("9876543210");
    expect(body.toLowerCase()).not.toContain("ramesh");
    expect(payload).not.toHaveProperty("test_event_code");
  });

  it("adds a test event code when given", () => {
    expect(buildConversionPayload(EVENT, "TEST123")).toHaveProperty("test_event_code", "TEST123");
  });
});

describe("conversionsApiConfig", () => {
  it("is off without a token or a pixel", () => {
    expect(conversionsApiConfig({})).toBeNull();
    expect(conversionsApiConfig({ META_CAPI_ACCESS_TOKEN: "t" })).toBeNull();
    expect(conversionsApiConfig({ NEXT_PUBLIC_META_PIXEL_ID: "1381214254031222" })).toBeNull();
  });

  it("uses the site's pixel by default", () => {
    expect(conversionsApiConfig(ENV)).toMatchObject({ pixelId: "1381214254031222", version: "v23.0" });
  });
});

describe("sendConversionEvent", () => {
  it("sends nothing without marketing consent", async () => {
    const fetchImpl = vi.fn();
    expect(await sendConversionEvent(request(), EVENT, { env: ENV, fetchImpl })).toEqual({
      sent: false,
      reason: "no_marketing_consent",
    });
    expect(await sendConversionEvent(request(consentCookie(false)), EVENT, { env: ENV, fetchImpl })).toEqual({
      sent: false,
      reason: "no_marketing_consent",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends nothing when not configured", async () => {
    const fetchImpl = vi.fn();
    const result = await sendConversionEvent(request(consentCookie(true)), EVENT, { env: {}, fetchImpl });
    expect(result).toEqual({ sent: false, reason: "not_configured" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("posts the event to the pixel with marketing consent", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    const result = await sendConversionEvent(request(consentCookie(true)), EVENT, { env: ENV, fetchImpl });
    expect(result).toEqual({ sent: true });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://graph.facebook.com/v23.0/1381214254031222/events");
    expect(init.headers.authorization).toBe("Bearer test-token");
    expect(JSON.parse(init.body).data[0].event_id).toBe(EVENT.eventId);
  });

  it("swallows Meta's errors", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const rejected = vi.fn().mockResolvedValue(new Response("bad", { status: 400 }));
    expect(await sendConversionEvent(request(consentCookie(true)), EVENT, { env: ENV, fetchImpl: rejected })).toEqual({
      sent: false,
      reason: "http_400",
    });
    const thrown = vi.fn().mockRejectedValue(new Error("network"));
    expect(await sendConversionEvent(request(consentCookie(true)), EVENT, { env: ENV, fetchImpl: thrown })).toEqual({
      sent: false,
      reason: "error",
    });
    errorSpy.mockRestore();
  });
});
