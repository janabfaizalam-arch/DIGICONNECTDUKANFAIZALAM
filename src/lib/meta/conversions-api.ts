import "server-only";

import { createHash } from "node:crypto";

import { parseConsent, CONSENT_COOKIE } from "@/lib/consent/consent";

/**
 * Meta Conversions API: tells Meta about a conversion from our server.
 *
 * The browser Pixel misses many signups (ad blockers, in-app browsers that
 * drop the script, the visitor leaving before it fires), so Meta could not
 * learn who signs up and optimised the partner ads for cheap clicks instead.
 * The same event sent from here is reliable; Meta de-duplicates it against
 * the Pixel's copy by `event_id`.
 *
 * Privacy: it runs only when the request carries the visitor's marketing
 * consent — the same choice that allows the Pixel, as our cookie banner and
 * privacy policy promise. Contact details leave only as SHA-256 hashes, the
 * form Meta requires; no names, addresses or document numbers are sent.
 *
 * Off unless META_CAPI_ACCESS_TOKEN is set. Never throws.
 */

const DEFAULT_GRAPH_VERSION = "v23.0";
const TIMEOUT_MS = 3500;

export type ConversionUser = {
  /** 10-digit Indian mobile. */
  mobile?: string | null;
  email?: string | null;
  city?: string | null;
  state?: string | null;
  pin?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  /** Meta click id, as `fb.1.<ts>.<fbclid>`. */
  fbc?: string | null;
  /** The Pixel's browser id (`_fbp` cookie). */
  fbp?: string | null;
};

export type ConversionEvent = {
  eventName: "SubmitApplication" | "Lead" | "CompleteRegistration";
  /** Shared with the browser Pixel's `eventID`, so Meta counts the signup once. */
  eventId: string;
  eventSourceUrl?: string | null;
  user: ConversionUser;
  /** Seconds since epoch; defaults to now. */
  eventTime?: number;
};

type Env = Record<string, string | undefined>;

export function conversionsApiConfig(env: Env = process.env) {
  const pixelId = (env.META_CAPI_PIXEL_ID || env.NEXT_PUBLIC_META_PIXEL_ID || "").trim();
  const accessToken = (env.META_CAPI_ACCESS_TOKEN || "").trim();
  if (!/^\d{6,20}$/.test(pixelId) || !accessToken) return null;
  const version = (env.META_CAPI_API_VERSION?.trim() || DEFAULT_GRAPH_VERSION).replace(/^v?/, "v");
  return { pixelId, accessToken, version, testEventCode: env.META_CAPI_TEST_EVENT_CODE?.trim() || null };
}

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** Meta's normalisation: lower case, no spaces/punctuation where it says so. */
function hashed(value: string | null | undefined, normalise: (v: string) => string): string[] | undefined {
  if (!value) return undefined;
  const normal = normalise(value);
  return normal ? [sha256(normal)] : undefined;
}

const lettersOnly = (v: string) => v.toLowerCase().replace(/[^a-z]/g, "");

/** Phone in E.164 digits with country code, e.g. 919876543210. */
export function normalisePhone(mobile: string): string {
  const digits = mobile.replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return digits;
  return "";
}

/** The request body Meta expects for one event. Pure; exported for tests. */
export function buildConversionPayload(event: ConversionEvent, testEventCode: string | null = null) {
  const { user } = event;
  const userData: Record<string, unknown> = {
    ph: hashed(user.mobile, normalisePhone),
    em: hashed(user.email, (v) => v.trim().toLowerCase()),
    ct: hashed(user.city, lettersOnly),
    st: hashed(user.state, lettersOnly),
    zp: hashed(user.pin, (v) => v.replace(/\D/g, "").slice(0, 6)),
    country: [sha256("in")],
    client_ip_address: user.ip && user.ip !== "unknown" ? user.ip : undefined,
    client_user_agent: user.userAgent || undefined,
    fbc: user.fbc || undefined,
    fbp: user.fbp || undefined,
  };
  for (const key of Object.keys(userData)) {
    if (userData[key] === undefined) delete userData[key];
  }

  return {
    data: [
      {
        event_name: event.eventName,
        event_time: event.eventTime ?? Math.floor(Date.now() / 1000),
        event_id: event.eventId,
        action_source: "website",
        event_source_url: event.eventSourceUrl || undefined,
        user_data: userData,
      },
    ],
    ...(testEventCode ? { test_event_code: testEventCode } : {}),
  };
}

/** Reads one cookie from a request's Cookie header. */
export function readRequestCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(/;\s*/)) {
    if (part.startsWith(`${name}=`)) return part.slice(name.length + 1);
  }
  return null;
}

/** True only when the visitor granted marketing cookies (the Pixel's consent). */
export function hasMarketingConsent(request: Request): boolean {
  return parseConsent(readRequestCookie(request, CONSENT_COOKIE))?.marketing === true;
}

export type SendResult = { sent: true } | { sent: false; reason: string };

/**
 * Sends one event when consent and configuration allow it. Waits at most
 * TIMEOUT_MS; failures are logged and swallowed, a signup never fails for it.
 */
export async function sendConversionEvent(
  request: Request,
  event: ConversionEvent,
  options: { env?: Env; fetchImpl?: typeof fetch } = {},
): Promise<SendResult> {
  try {
    if (!hasMarketingConsent(request)) return { sent: false, reason: "no_marketing_consent" };
    const config = conversionsApiConfig(options.env);
    if (!config) return { sent: false, reason: "not_configured" };

    const fetchImpl = options.fetchImpl ?? fetch;
    const url = `https://graph.facebook.com/${config.version}/${config.pixelId}/events`;
    const response = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${config.accessToken}` },
      body: JSON.stringify(buildConversionPayload(event, config.testEventCode)),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error("[meta-capi] rejected", { status: response.status, detail: detail.slice(0, 300) });
      return { sent: false, reason: `http_${response.status}` };
    }
    return { sent: true };
  } catch (error) {
    console.error("[meta-capi] failed", { message: error instanceof Error ? error.message : String(error) });
    return { sent: false, reason: "error" };
  }
}
