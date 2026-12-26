import "server-only";

import { createECDH, createPrivateKey, hkdfSync, randomBytes, sign, createCipheriv } from "node:crypto";

import { getSupabaseAdmin } from "@/lib/supabase/admin";

/**
 * Web Push (RFC 8291 payload encryption + RFC 8292 VAPID) using only node:crypto,
 * so admins get alerts on their phone/computer even when the panel is closed.
 *
 * Env: NEXT_PUBLIC_VAPID_PUBLIC_KEY (base64url, 65-byte P-256 point),
 *      VAPID_PRIVATE_KEY (base64url, 32-byte scalar), VAPID_SUBJECT (mailto: or https:).
 * Without these keys every send is a no-op.
 */

export type PushSubscriptionKeys = { endpoint: string; p256dh: string; auth: string };

export type AdminPushPayload = {
  title: string;
  body: string;
  url?: string;
  tag?: string;
};

const RECORD_SIZE = 4096;
const SEND_TIMEOUT_MS = 5_000;

export function base64UrlDecode(value: string): Buffer {
  return Buffer.from(value.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

export function base64UrlEncode(value: Buffer | Uint8Array): string {
  return Buffer.from(value).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function getVapidConfig() {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:admin@example.com";
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject };
}

/** Signed VAPID JWT for the push service that owns `endpoint`. */
export function createVapidAuthorization(
  endpoint: string,
  vapid: { publicKey: string; privateKey: string; subject: string },
  nowSeconds = Math.floor(Date.now() / 1000),
): string {
  const pub = base64UrlDecode(vapid.publicKey);
  const key = createPrivateKey({
    format: "jwk",
    key: {
      kty: "EC",
      crv: "P-256",
      x: base64UrlEncode(pub.subarray(1, 33)),
      y: base64UrlEncode(pub.subarray(33, 65)),
      d: vapid.privateKey,
    },
  });

  const header = base64UrlEncode(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = base64UrlEncode(
    Buffer.from(JSON.stringify({ aud: new URL(endpoint).origin, exp: nowSeconds + 12 * 60 * 60, sub: vapid.subject })),
  );
  const unsigned = `${header}.${claims}`;
  const signature = sign("sha256", Buffer.from(unsigned), { key, dsaEncoding: "ieee-p1363" });

  return `vapid t=${unsigned}.${base64UrlEncode(signature)}, k=${vapid.publicKey}`;
}

/** aes128gcm-encrypted body for one subscription (single record). */
export function encryptPushPayload(
  payload: Buffer,
  subscription: { p256dh: string; auth: string },
  salt: Buffer = randomBytes(16),
): Buffer {
  const uaPublic = base64UrlDecode(subscription.p256dh);
  const authSecret = base64UrlDecode(subscription.auth);

  const ecdh = createECDH("prime256v1");
  const asPublic = ecdh.generateKeys();
  const sharedSecret = ecdh.computeSecret(uaPublic);

  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync("sha256", sharedSecret, authSecret, keyInfo, 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));

  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  // 0x02 marks the last (and only) record.
  const ciphertext = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);

  const header = Buffer.alloc(16 + 4 + 1);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header.writeUInt8(asPublic.length, 20);

  return Buffer.concat([header, asPublic, ciphertext]);
}

type SendResult = "sent" | "gone" | "failed";

export type { SendResult };

export async function sendWebPush(
  subscription: PushSubscriptionKeys,
  payload: AdminPushPayload,
  vapid: { publicKey: string; privateKey: string; subject: string },
): Promise<SendResult> {
  const body = encryptPushPayload(Buffer.from(JSON.stringify(payload)), subscription);

  try {
    const response = await fetch(subscription.endpoint, {
      method: "POST",
      headers: {
        Authorization: createVapidAuthorization(subscription.endpoint, vapid),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "86400",
        Urgency: "high",
      },
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });

    if (response.ok) return "sent";
    const detail = (await response.text().catch(() => "")).slice(0, 200);
    console.warn("[web-push] push service rejected", {
      host: new URL(subscription.endpoint).host,
      status: response.status,
      detail,
    });
    if (response.status === 404 || response.status === 410) return "gone";
    return "failed";
  } catch (err) {
    console.warn("[web-push] send failed", err instanceof Error ? err.message : String(err));
    return "failed";
  }
}

/** Push one alert to every subscribed admin device. Never throws. */
export async function sendAdminPush(payload: AdminPushPayload): Promise<void> {
  const vapid = getVapidConfig();
  if (!vapid) return;

  try {
    const supabase = getSupabaseAdmin();
    if (!supabase) return;

    const { data, error } = await supabase
      .from("admin_push_subscriptions")
      .select("id, endpoint, p256dh, auth")
      .limit(200);
    if (error || !data?.length) return;

    const results = await Promise.all(
      data.map(async (row) => ({
        id: row.id as string,
        result: await sendWebPush(
          { endpoint: String(row.endpoint), p256dh: String(row.p256dh), auth: String(row.auth) },
          payload,
          vapid,
        ),
      })),
    );

    console.info("[web-push] admin push", {
      title: payload.title.slice(0, 60),
      devices: results.length,
      sent: results.filter((item) => item.result === "sent").length,
    });

    const gone = results.filter((item) => item.result === "gone").map((item) => item.id);
    if (gone.length) {
      await supabase.from("admin_push_subscriptions").delete().in("id", gone);
    }
  } catch (err) {
    console.warn("[web-push] admin push failed", err instanceof Error ? err.message : String(err));
  }
}

/**
 * Push to the devices a signed-in user (usually a customer) registered from their portal.
 * Never throws; a no-op without VAPID keys.
 */
export async function sendUserPush(userId: string | null | undefined, payload: AdminPushPayload): Promise<void> {
  const vapid = getVapidConfig();
  if (!vapid || !userId) return;

  try {
    const supabase = getSupabaseAdmin();
    if (!supabase) return;

    const { data, error } = await supabase
      .from("customer_push_subscriptions")
      .select("id, endpoint, p256dh, auth")
      .eq("user_id", userId)
      .limit(20);
    if (error || !data?.length) return;

    const results = await Promise.all(
      data.map(async (row) => ({
        id: row.id as string,
        result: await sendWebPush(
          { endpoint: String(row.endpoint), p256dh: String(row.p256dh), auth: String(row.auth) },
          payload,
          vapid,
        ),
      })),
    );

    console.info("[web-push] customer push", {
      title: payload.title.slice(0, 60),
      devices: results.length,
      sent: results.filter((item) => item.result === "sent").length,
    });

    const gone = results.filter((item) => item.result === "gone").map((item) => item.id);
    if (gone.length) {
      await supabase.from("customer_push_subscriptions").delete().in("id", gone);
    }
  } catch (err) {
    console.warn("[web-push] customer push failed", err instanceof Error ? err.message : String(err));
  }
}
