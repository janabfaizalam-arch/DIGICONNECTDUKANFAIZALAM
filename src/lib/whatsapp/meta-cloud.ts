/**
 * Meta WhatsApp Cloud API — the Graph API layer, and the only file that
 * talks to graph.facebook.com.
 *
 *   POST {base}/{version}/{META_WHATSAPP_PHONE_NUMBER_ID}/messages
 *   GET  {base}/{version}/{META_WHATSAPP_WABA_ID}/message_templates
 *
 * Server-only by use (the access token is read from the environment); pure
 * except for `postMetaMessage` and `fetchMetaTemplates`. Never logs the token.
 * Higher-level sending (validation, dedupe, OTP, logging) lives in
 * `src/lib/whatsapp/client.ts`.
 */

import "server-only";

import type { WhatsAppMediaPayload, WhatsAppOtpButton } from "@/lib/whatsapp/types";

export const DEFAULT_META_GRAPH_VERSION = "v23.0";

export type MetaConfig = {
  phoneNumberId: string;
  accessToken: string;
  graphVersion: string;
  apiBase: string;
  /** Needed only for the template status check. */
  wabaId: string | null;
};

export function loadMetaConfig(
  env: NodeJS.ProcessEnv = process.env,
): { ok: true; config: MetaConfig } | { ok: false; code: string; error: string } {
  const phoneNumberId = env.META_WHATSAPP_PHONE_NUMBER_ID?.trim();
  const accessToken = env.META_WHATSAPP_ACCESS_TOKEN?.trim();
  if (!phoneNumberId || !accessToken) {
    return {
      ok: false,
      code: "missing_meta_config",
      error: "META_WHATSAPP_PHONE_NUMBER_ID and META_WHATSAPP_ACCESS_TOKEN must be set.",
    };
  }
  if (!/^\d+$/.test(phoneNumberId)) {
    return { ok: false, code: "invalid_meta_config", error: "META_WHATSAPP_PHONE_NUMBER_ID must be the numeric ID." };
  }
  const wabaId = env.META_WHATSAPP_WABA_ID?.trim() || null;
  return {
    ok: true,
    config: {
      phoneNumberId,
      accessToken,
      graphVersion: (env.META_WHATSAPP_API_VERSION?.trim() || DEFAULT_META_GRAPH_VERSION).replace(/^v?/, "v"),
      apiBase: (env.META_WHATSAPP_API_BASE?.trim() || "https://graph.facebook.com").replace(/\/$/, ""),
      wabaId: wabaId && /^\d+$/.test(wabaId) ? wabaId : null,
    },
  };
}

/**
 * Meta rejects template text params containing new lines, tabs or more than
 * four consecutive spaces (error 132018), so flatten them.
 */
export function sanitizeMetaTextParam(value: string): string {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1024);
}

export type MetaTemplatePayloadInput = {
  /** Digits only, with country code, e.g. 919876543210 */
  to: string;
  templateName: string;
  language: string;
  bodyParams: string[];
  buttons?: WhatsAppOtpButton[];
  media?: WhatsAppMediaPayload;
};

export function buildMetaTemplatePayload(input: MetaTemplatePayloadInput) {
  const components: Array<Record<string, unknown>> = [];

  if (input.media?.url) {
    components.push({
      type: "header",
      parameters: [
        { type: "document", document: { link: input.media.url, filename: input.media.filename || "document.pdf" } },
      ],
    });
  }

  if (input.bodyParams.length) {
    components.push({
      type: "body",
      parameters: input.bodyParams.map((text) => ({ type: "text", text: sanitizeMetaTextParam(text) })),
    });
  }

  for (const button of input.buttons ?? []) {
    components.push({
      type: "button",
      // Authentication templates take the code on a url button for both
      // "copy code" and "one-tap" — Meta has no copy_code sub_type on send.
      sub_type: "url",
      index: String(button.index),
      parameters: button.parameters.map((p) => ({ type: "text", text: sanitizeMetaTextParam(p.text) })),
    });
  }

  return {
    messaging_product: "whatsapp" as const,
    recipient_type: "individual" as const,
    to: input.to,
    type: "template" as const,
    template: {
      name: input.templateName,
      language: { code: input.language },
      ...(components.length ? { components } : {}),
    },
  };
}

/**
 * Free-form text. Meta only delivers it inside the 24-hour customer service
 * window (the customer messaged us in the last 24h); outside it Meta answers
 * error 131047 and a template must be used instead.
 */
export function buildMetaTextPayload(input: {
  to: string;
  body: string;
  previewUrl?: boolean;
  /**
   * The message this one answers, by Meta's id for it.
   *
   * WhatsApp draws the quoted message above the reply on the customer's
   * phone, which is the whole point: in a thread with forty messages about
   * three different applications, "haan ho gaya" answers nothing on its own.
   */
  replyToMetaId?: string | null;
}) {
  const payload: Record<string, unknown> = {
    messaging_product: "whatsapp" as const,
    recipient_type: "individual" as const,
    to: input.to,
    type: "text" as const,
    text: { body: String(input.body ?? "").slice(0, 4096), preview_url: Boolean(input.previewUrl) },
  };

  const replyTo = String(input.replyToMetaId ?? "").trim();
  if (replyTo) payload.context = { message_id: replyTo };

  return payload as {
    messaging_product: "whatsapp";
    recipient_type: "individual";
    to: string;
    type: "text";
    text: { body: string; preview_url: boolean };
    context?: { message_id: string };
  };
}

/**
 * A reaction — the emoji under a message.
 *
 * Its own message type at Meta, not a property of the message it reacts to.
 * An empty emoji removes the reaction, which is how WhatsApp itself undoes
 * one, so the same call covers both.
 */
export function buildMetaReactionPayload(input: { to: string; metaMessageId: string; emoji: string }) {
  return {
    messaging_product: "whatsapp" as const,
    recipient_type: "individual" as const,
    to: input.to,
    type: "reaction" as const,
    reaction: { message_id: input.metaMessageId, emoji: String(input.emoji ?? "") },
  };
}

/**
 * Interactive message (reply buttons, a list, or a CTA URL button). Like
 * free-form text, Meta delivers it only inside the 24-hour service window.
 * `interactive` is passed through as Meta's own object.
 */
export function buildMetaInteractivePayload(input: { to: string; interactive: Record<string, unknown> }) {
  return {
    messaging_product: "whatsapp" as const,
    recipient_type: "individual" as const,
    to: input.to,
    type: "interactive" as const,
    interactive: input.interactive,
  };
}

export type MetaMessagePayload =
  | ReturnType<typeof buildMetaTemplatePayload>
  | ReturnType<typeof buildMetaTextPayload>
  | ReturnType<typeof buildMetaInteractivePayload>;

export type MetaSendOutcome =
  | { ok: true; messageId: string | null; httpStatus: number }
  | {
      ok: false;
      httpStatus: number | null;
      /** timeout | network_error | meta_auth_failed | meta_rate_limited | outside_service_window | template_not_approved | provider_rejected */
      code: string;
      /** Meta's own error code (e.g. 132001 template not found), for the log. */
      metaCode: number | null;
      message: string;
    };

type MetaErrorBody = {
  error?: { message?: string; code?: number; error_subcode?: number; error_data?: { details?: string } };
};

// 190 = token expired/invalid; 10/200 = permission.
const AUTH_CODES = [190, 10, 200];
// 4/80007/130429/131048/131056 = rate / spam limits.
const RATE_CODES = [4, 80007, 130429, 131048, 131056];
// 132000–132016: template missing, not approved, paused, wrong params/language.
const TEMPLATE_CODES = [132000, 132001, 132005, 132007, 132012, 132015, 132016];

export function interpretMetaResponse(status: number, body: unknown): MetaSendOutcome {
  const record = (body && typeof body === "object" ? body : {}) as { messages?: Array<{ id?: string }> } & MetaErrorBody;
  if (status >= 200 && status < 300 && Array.isArray(record.messages) && record.messages.length) {
    return { ok: true, messageId: record.messages[0]?.id ?? null, httpStatus: status };
  }

  const metaCode = typeof record.error?.code === "number" ? record.error.code : null;
  const detail = [record.error?.message, record.error?.error_data?.details].filter(Boolean).join(" — ");
  const code =
    status === 401 || AUTH_CODES.includes(metaCode ?? -1)
      ? "meta_auth_failed"
      : status === 429 || RATE_CODES.includes(metaCode ?? -1)
        ? "meta_rate_limited"
        : metaCode === 131047
          ? "outside_service_window"
          : TEMPLATE_CODES.includes(metaCode ?? -1)
            ? "template_not_approved"
            : "provider_rejected";

  return {
    ok: false,
    httpStatus: status,
    code,
    metaCode,
    message: (detail || `Meta WhatsApp API HTTP ${status}`).slice(0, 400),
  };
}

async function graphFetch(
  url: string,
  init: RequestInit,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<{ status: number; body: unknown } | { error: "timeout" | "network_error" }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000);
  try {
    const response = await (options.fetchImpl ?? fetch)(url, { ...init, signal: controller.signal });
    const text = await response.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    return { status: response.status, body };
  } catch (error) {
    return { error: error instanceof Error && error.name === "AbortError" ? "timeout" : "network_error" };
  } finally {
    clearTimeout(timer);
  }
}

export async function postMetaMessage(
  config: MetaConfig,
  payload: MetaMessagePayload,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<MetaSendOutcome> {
  const result = await graphFetch(
    `${config.apiBase}/${config.graphVersion}/${config.phoneNumberId}/messages`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.accessToken}` },
      body: JSON.stringify(payload),
    },
    options,
  );
  if ("error" in result) {
    return {
      ok: false,
      httpStatus: null,
      code: result.error,
      metaCode: null,
      message: result.error === "timeout" ? "Meta WhatsApp request timed out." : "Meta WhatsApp request failed.",
    };
  }
  return interpretMetaResponse(result.status, result.body);
}

export type MetaTemplateRow = { name?: string; language?: string; status?: string; category?: string };

/** GET /{waba-id}/message_templates — what Meta actually has, with approval status. */
export async function fetchMetaTemplates(
  config: MetaConfig,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<{ ok: true; templates: MetaTemplateRow[] } | { ok: false; error: string }> {
  if (!config.wabaId) return { ok: false, error: "META_WHATSAPP_WABA_ID is not set." };
  const result = await graphFetch(
    `${config.apiBase}/${config.graphVersion}/${config.wabaId}/message_templates?fields=name,language,status,category&limit=200`,
    { method: "GET", headers: { Authorization: `Bearer ${config.accessToken}` } },
    options,
  );
  if ("error" in result) return { ok: false, error: `Meta request ${result.error}.` };
  const body = (result.body ?? {}) as { data?: MetaTemplateRow[] } & MetaErrorBody;
  if (result.status >= 300 || !Array.isArray(body.data)) {
    return { ok: false, error: (body.error?.message || `Meta HTTP ${result.status}`).slice(0, 300) };
  }
  return { ok: true, templates: body.data };
}

/* ── Which account and number this app is actually pointed at ──────────── */

export type MetaPhoneIdentity = {
  id: string;
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  qualityRating: string | null;
};

export type MetaWabaIdentity = {
  id: string;
  name: string | null;
  reviewStatus: string | null;
  /** Whether the configured sending number is listed under this account. */
  ownsConfiguredPhone: boolean;
};

/**
 * The two halves are reported separately on purpose.
 *
 * Sending uses the phone number ID; only the template check uses the WABA ID.
 * So a wrong `META_WHATSAPP_WABA_ID` breaks nothing a customer would notice —
 * messages keep going out — while quietly making template approval
 * unverifiable. Reporting them apart is what makes that visible instead of
 * showing one red box that implies WhatsApp is down.
 */
export type MetaIdentityReport = {
  phone: { ok: true; identity: MetaPhoneIdentity } | { ok: false; error: string };
  waba: { ok: true; identity: MetaWabaIdentity } | { ok: false; configuredId: string | null; error: string };
  /**
   * The apps subscribed to this account's webhooks.
   *
   * This is the single most important line on the health screen, and it was
   * missing from it. With an empty list Meta generates no webhook calls at
   * all: no inbound message, no delivery status, nothing — however correct the
   * callback URL, the verify token and the app secret are. Sending keeps
   * working, so the only symptom is silence.
   *
   * It cost this business every customer message for the first weeks the
   * number was live, with no sign of it anywhere.
   */
  subscribedApps: { ok: true; names: string[] } | { ok: false; error: string };
};

/**
 * One Graph call with the bearer token, the JSON parsed and Meta's own error
 * message surfaced.
 *
 * Exported because template management needs POST and DELETE against the same
 * account, and a second copy of the auth-and-error handling is how one of them
 * ends up leaking a raw token into a log line.
 */
export async function metaGraphRequest(
  config: MetaConfig,
  path: string,
  init: { method: string; body?: string } = { method: "GET" },
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; error: string }> {
  const result = await graphFetch(
    `${config.apiBase}/${config.graphVersion}/${path}`,
    {
      method: init.method,
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      ...(init.body ? { body: init.body } : {}),
    },
    options,
  );
  if ("error" in result) return { ok: false, error: `Meta request ${result.error}.` };
  const body = (result.body && typeof result.body === "object" ? result.body : {}) as Record<string, unknown> &
    MetaErrorBody;
  if (result.status >= 300) {
    return { ok: false, error: (body.error?.message || `Meta HTTP ${result.status}`).slice(0, 300) };
  }
  return { ok: true, body };
}

const graphGetJson = (
  config: MetaConfig,
  path: string,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number },
) => metaGraphRequest(config, path, { method: "GET" }, options);

/** Graph returns ids as strings, but a number would still be a valid id. */
const graphString = (value: unknown): string | null => {
  const text = String(value ?? "").trim();
  return text ? text : null;
};

/** GET the phone number and the business account behind the configured IDs. */
export async function fetchMetaIdentity(
  config: MetaConfig,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<MetaIdentityReport> {
  const phoneResult = await graphGetJson(
    config,
    `${config.phoneNumberId}?fields=id,display_phone_number,verified_name,quality_rating`,
    options,
  );

  const phone: MetaIdentityReport["phone"] = phoneResult.ok
    ? {
        ok: true,
        identity: {
          id: graphString(phoneResult.body.id) ?? config.phoneNumberId,
          displayPhoneNumber: graphString(phoneResult.body.display_phone_number),
          verifiedName: graphString(phoneResult.body.verified_name),
          qualityRating: graphString(phoneResult.body.quality_rating),
        },
      }
    : { ok: false, error: phoneResult.error };

  if (!config.wabaId) {
    return {
      phone,
      waba: { ok: false, configuredId: null, error: "META_WHATSAPP_WABA_ID is not set." },
      subscribedApps: { ok: false, error: "META_WHATSAPP_WABA_ID is not set, so the subscription cannot be read." },
    };
  }

  const subscribedResult = await graphGetJson(config, `${config.wabaId}/subscribed_apps`, options);
  const subscribedApps: MetaIdentityReport["subscribedApps"] = subscribedResult.ok
    ? {
        ok: true,
        names: (Array.isArray(subscribedResult.body.data) ? subscribedResult.body.data : [])
          .map((row) => {
            const record = (row ?? {}) as { whatsapp_business_api_data?: { name?: unknown; id?: unknown } };
            return (
              graphString(record.whatsapp_business_api_data?.name) ??
              graphString(record.whatsapp_business_api_data?.id) ??
              ""
            );
          })
          .filter(Boolean),
      }
    : { ok: false, error: subscribedResult.error };

  const wabaResult = await graphGetJson(config, `${config.wabaId}?fields=id,name,account_review_status`, options);
  if (!wabaResult.ok) {
    return { phone, waba: { ok: false, configuredId: config.wabaId, error: wabaResult.error }, subscribedApps };
  }

  // Membership is a separate read; a failure here must not discard the account
  // details already in hand, so it falls back to "cannot tell".
  const numbersResult = await graphGetJson(config, `${config.wabaId}/phone_numbers?fields=id`, options);
  const listed = numbersResult.ok && Array.isArray(numbersResult.body.data)
    ? (numbersResult.body.data as Array<{ id?: unknown }>).some((row) => graphString(row.id) === config.phoneNumberId)
    : false;

  return {
    phone,
    subscribedApps,
    waba: {
      ok: true,
      identity: {
        id: graphString(wabaResult.body.id) ?? config.wabaId,
        name: graphString(wabaResult.body.name),
        reviewStatus: graphString(wabaResult.body.account_review_status),
        ownsConfiguredPhone: listed,
      },
    },
  };
}

/* ── Webhook ───────────────────────────────────────────────────────────── */

/**
 * Meta signs every webhook POST with the app secret:
 * `X-Hub-Signature-256: sha256=<hex HMAC-SHA256 of the raw body>`.
 */
export async function verifyMetaSignature(
  rawBody: string,
  header: string | null,
  appSecret: string,
): Promise<boolean> {
  const match = /^sha256=([0-9a-f]{64})$/i.exec(String(header ?? "").trim());
  if (!match || !appSecret) return false;
  const { createHmac, timingSafeEqual } = await import("crypto");
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  const given = Buffer.from(match[1], "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export type MetaStatusEvent = {
  messageId: string;
  status: string;
  timestamp: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  recipientId?: string | null;
  raw?: Record<string, unknown>;
};

export type MetaInboundMessage = {
  /** wamid — the idempotency key. */
  messageId: string;
  /** Sender, digits with country code, e.g. 919876543210 */
  from: string;
  /** WhatsApp profile name, when Meta sends it. */
  profileName: string | null;
  /** text | button | interactive | image | document | audio | video | location | … */
  type: string;
  /** Readable body: the text, button/list title, or media caption. */
  text: string | null;
  /** The id of a tapped reply button or list row (interactive / quick-reply button), when present. */
  replyId?: string | null;
  timestamp: string | null;
  /** The phone number ID it was sent to. */
  toPhoneNumberId: string | null;
  /** Media attachment details when Meta includes them. */
  mediaId?: string | null;
  mimeType?: string | null;
  filename?: string | null;
  /** WhatsApp Flow response (nfm_reply) if interactive flow submission. */
  flowResponse?: {
    name: string | null;
    responseJson: string | null;
    body: string | null;
  } | null;
  /** Click-to-WhatsApp ad that started the chat, when Meta includes `referral`. */
  referral?: MetaAdReferral | null;
  /**
   * A reaction the customer put on one of our messages.
   *
   * Meta sends this as its own message of type `reaction`, carrying the id of
   * the message it is attached to. That id was being parsed away, so a
   * thumbs-up arrived as a stray "[Reaction: 👍]" bubble with nothing saying
   * what it was about — which is why the panel showed no likes at all.
   *
   * `emoji` is empty when the customer removes a reaction; WhatsApp sends a
   * reaction with no emoji rather than a delete.
   */
  reaction?: { emoji: string | null; targetMessageId: string | null } | null;
  /** Meta's error on an `unsupported` message (e.g. 131051), when present. */
  errorCode?: string | null;
  errorTitle?: string | null;
  /** Sanitized safe metadata without credentials. */
  rawPayloadSafe?: Record<string, unknown> | null;
};

/** The `referral` object Meta adds to the first message sent from a Click-to-WhatsApp ad. */
export type MetaAdReferral = {
  sourceType: string | null;
  sourceId: string | null;
  sourceUrl: string | null;
  headline: string | null;
  body: string | null;
  mediaType: string | null;
  ctwaClid: string | null;
};

/** Short readable line for message types that carry no text of their own. */
export const UNSUPPORTED_MESSAGE_TEXT =
  "[Unsupported message: WhatsApp Cloud API is message ko nahi dikhata (jaise kisi doosri company ka OTP, poll ya view-once). Customer se text mein bhejne ko kahein.]";

type ChangeValue = {
  metadata?: { phone_number_id?: unknown };
  statuses?: unknown;
  messages?: unknown;
  contacts?: Array<{ wa_id?: unknown; profile?: { name?: unknown } }>;
};

function webhookChangeValues(payload: unknown): ChangeValue[] {
  if (!payload || typeof payload !== "object") return [];
  const root = payload as { object?: unknown; entry?: unknown };
  if (root.object !== "whatsapp_business_account" || !Array.isArray(root.entry)) return [];
  const values: ChangeValue[] = [];
  for (const entry of root.entry.slice(0, 50)) {
    const changes = (entry as { changes?: unknown })?.changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes.slice(0, 50)) {
      const value = (change as { value?: unknown })?.value;
      if (value && typeof value === "object") values.push(value as ChangeValue);
    }
  }
  return values;
}

/** Every `statuses[]` entry (sent / delivered / read / failed) in a webhook. */
export function parseMetaStatusEvents(payload: unknown): MetaStatusEvent[] {
  const events: MetaStatusEvent[] = [];
  for (const value of webhookChangeValues(payload)) {
    if (!Array.isArray(value.statuses)) continue;
    for (const raw of value.statuses.slice(0, 100)) {
      const s = raw as {
        id?: unknown;
        status?: unknown;
        timestamp?: unknown;
        errors?: Array<{ code?: unknown; title?: unknown; message?: unknown; error_data?: { details?: unknown } }>;
      };
      if (typeof s?.id !== "string" || typeof s.status !== "string") continue;
      const error = Array.isArray(s.errors) ? s.errors[0] : undefined;
      const event: MetaStatusEvent = {
        messageId: s.id,
        status: s.status,
        timestamp: typeof s.timestamp === "string" ? s.timestamp : null,
        errorCode: error?.code != null ? String(error.code) : null,
        errorMessage: error
          ? [error.title, error.message, error.error_data?.details].filter((v) => typeof v === "string").join(" — ") || null
          : null,
      };
      const recipientId = typeof (raw as { recipient_id?: unknown })?.recipient_id === "string"
        ? String((raw as { recipient_id?: unknown }).recipient_id)
        : null;
      if (recipientId) {
        event.recipientId = recipientId;
      }
      events.push(event);
    }
  }
  return events;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** Every inbound customer message (`messages[]`) in a webhook, flattened to what the CRM and Inbox need. */
export function parseMetaInboundMessages(payload: unknown): MetaInboundMessage[] {
  const out: MetaInboundMessage[] = [];
  for (const value of webhookChangeValues(payload)) {
    if (!Array.isArray(value.messages)) continue;
    const contacts = Array.isArray(value.contacts) ? value.contacts : [];
    for (const raw of value.messages.slice(0, 100)) {
      const m = raw as Record<string, unknown> & {
        text?: { body?: unknown };
        button?: { text?: unknown; payload?: unknown };
        interactive?: {
          type?: unknown;
          button_reply?: { id?: unknown; title?: unknown };
          list_reply?: { id?: unknown; title?: unknown };
          nfm_reply?: { name?: unknown; body?: unknown; response_json?: unknown };
        };
      };
      const id = str(m?.id);
      const from = str(m?.from);
      if (!id || !from) continue;
      const type = str(m.type) ?? "unknown";
      const media = m[type] as
        | { id?: unknown; mime_type?: unknown; caption?: unknown; filename?: unknown; sha256?: unknown }
        | undefined;
      const mediaId = str(media?.id);
      const mimeType = str(media?.mime_type);
      const filename = str(media?.filename);
      const caption = str(media?.caption);

      const location = m.location as
        | { name?: unknown; address?: unknown; latitude?: unknown; longitude?: unknown }
        | undefined;
      const contactCards = Array.isArray(m.contacts) ? (m.contacts as Array<Record<string, unknown>>) : [];
      const reaction = m.reaction as { emoji?: unknown; message_id?: unknown } | undefined;
      const order = m.order as { product_items?: unknown } | undefined;
      const system = m.system as { body?: unknown } | undefined;
      const errors = Array.isArray(m.errors) ? (m.errors as Array<{ code?: unknown; title?: unknown }>) : [];
      const errorCode = errors[0]?.code != null ? String(errors[0].code) : null;
      const errorTitle = str(errors[0]?.title);

      const ref = m.referral as Record<string, unknown> | undefined;
      const referral: MetaAdReferral | null =
        ref && typeof ref === "object"
          ? {
              sourceType: str(ref.source_type),
              sourceId: str(ref.source_id),
              sourceUrl: str(ref.source_url),
              headline: str(ref.headline),
              body: str(ref.body)?.slice(0, 300) ?? null,
              mediaType: str(ref.media_type),
              ctwaClid: str(ref.ctwa_clid),
            }
          : null;

      const coords =
        typeof location?.latitude === "number" && typeof location?.longitude === "number"
          ? `${location.latitude},${location.longitude}`
          : null;
      const locationText =
        type === "location"
          ? `[Location: ${[str(location?.name), str(location?.address), coords].filter(Boolean).join(" | ") || "shared"}]`
          : null;
      const contactText =
        type === "contacts" && contactCards.length
          ? `[Contact: ${contactCards
              .slice(0, 5)
              .map((c) => {
                const name = str((c.name as { formatted_name?: unknown } | undefined)?.formatted_name);
                const phones = Array.isArray(c.phones) ? (c.phones as Array<{ phone?: unknown }>) : [];
                return [name, str(phones[0]?.phone)].filter(Boolean).join(" ");
              })
              .filter(Boolean)
              .join(", ")}]`
          : null;
      const otherText =
        (type === "reaction" ? `[Reaction: ${str(reaction?.emoji) ?? "removed"}]` : null) ??
        (type === "order"
          ? `[Order: ${Array.isArray(order?.product_items) ? order.product_items.length : 0} item(s)]`
          : null) ??
        (type === "system" ? str(system?.body) ?? "[System update]" : null) ??
        (type === "request_welcome" ? "[Customer ne chat shuru ki]" : null) ??
        (type === "unsupported" || type === "unknown" ? UNSUPPORTED_MESSAGE_TEXT : null);

      const nfm = m.interactive?.nfm_reply;
      const flowResponse = nfm
        ? {
            name: str(nfm.name),
            responseJson: str(nfm.response_json),
            body: str(nfm.body),
          }
        : null;

      const text =
        str(m.text?.body) ??
        str(m.button?.text) ??
        str(m.interactive?.button_reply?.title) ??
        str(m.interactive?.list_reply?.title) ??
        caption ??
        (filename ? `[Document: ${filename}]` : null) ??
        (flowResponse?.body || (flowResponse?.name ? `[Flow Submission: ${flowResponse.name}]` : null)) ??
        (type === "image" ? "[Image]" : null) ??
        (type === "audio" ? "[Voice message]" : null) ??
        (type === "video" ? "[Video]" : null) ??
        (type === "document" ? "[Document]" : null) ??
        (type === "sticker" ? "[Sticker]" : null) ??
        locationText ??
        contactText ??
        otherText ??
        (referral ? "[Ad se chat shuru]" : null);

      const contact = contacts.find((c) => str(c?.wa_id) === from) ?? contacts[0];

      const rawPayloadSafe: Record<string, unknown> = {
        messageId: id,
        from,
        type,
        timestamp: str(m.timestamp),
      };
      if (mediaId) rawPayloadSafe.mediaId = mediaId;
      if (mimeType) rawPayloadSafe.mimeType = mimeType;
      if (filename) rawPayloadSafe.filename = filename;
      if (flowResponse) rawPayloadSafe.flowResponse = flowResponse;
      if (referral) rawPayloadSafe.referral = referral;
      if (errorCode) rawPayloadSafe.errorCode = errorCode;
      if (errorTitle) rawPayloadSafe.errorTitle = errorTitle;

      const replyId =
        str(m.interactive?.button_reply?.id) ?? str(m.interactive?.list_reply?.id) ?? str(m.button?.payload);

      out.push({
        messageId: id,
        from,
        profileName: str(contact?.profile?.name),
        type,
        text: text ? text.slice(0, 2000) : null,
        replyId: replyId ? replyId.slice(0, 200) : null,
        timestamp: str(m.timestamp),
        toPhoneNumberId: str(value.metadata?.phone_number_id),
        mediaId,
        mimeType,
        filename,
        flowResponse,
        referral,
        reaction:
          type === "reaction"
            ? { emoji: str(reaction?.emoji), targetMessageId: str(reaction?.message_id) }
            : null,
        errorCode,
        errorTitle,
        rawPayloadSafe,
      });
    }
  }
  return out;
}
