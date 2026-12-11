import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => null }));

import {
  base64UrlDecode,
  base64UrlEncode,
  createVapidAuthorization,
  encryptPushPayload,
  sendAdminPush,
} from "./web-push";

function decryptAsBrowser(body: Buffer, uaPrivate: ReturnType<typeof createECDH>, authSecret: Buffer) {
  const salt = body.subarray(0, 16);
  const idLen = body.readUInt8(20);
  const asPublic = body.subarray(21, 21 + idLen);
  const ciphertext = body.subarray(21 + idLen);

  const uaPublic = uaPrivate.getPublicKey();
  const shared = uaPrivate.computeSecret(asPublic);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync("sha256", shared, authSecret, keyInfo, 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));

  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  const plain = Buffer.concat([decipher.update(ciphertext.subarray(0, ciphertext.length - 16)), decipher.final()]);
  expect(plain[plain.length - 1]).toBe(2);
  return plain.subarray(0, plain.length - 1).toString();
}

describe("web push", () => {
  it("encrypts a payload the subscribed browser can decrypt (RFC 8291)", () => {
    const ua = createECDH("prime256v1");
    ua.generateKeys();
    const auth = randomBytes(16);

    const body = encryptPushPayload(Buffer.from('{"title":"Nayi application"}'), {
      p256dh: base64UrlEncode(ua.getPublicKey()),
      auth: base64UrlEncode(auth),
    });

    expect(body.readUInt32BE(16)).toBe(4096);
    expect(decryptAsBrowser(body, ua, auth)).toBe('{"title":"Nayi application"}');
  });

  it("signs a VAPID JWT that verifies with the public key", () => {
    const server = createECDH("prime256v1");
    server.generateKeys();
    const publicKey = base64UrlEncode(server.getPublicKey());
    const privateKey = base64UrlEncode(server.getPrivateKey());

    const header = createVapidAuthorization(
      "https://fcm.googleapis.com/fcm/send/abc",
      { publicKey, privateKey, subject: "mailto:ops@example.com" },
      1_000,
    );

    const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
    expect(match).not.toBeNull();
    const [, h, c, s, k] = match!;
    expect(k).toBe(publicKey);
    expect(JSON.parse(base64UrlDecode(c).toString())).toEqual({
      aud: "https://fcm.googleapis.com",
      exp: 1_000 + 12 * 60 * 60,
      sub: "mailto:ops@example.com",
    });

    const pub = server.getPublicKey();
    const key = createPublicKey({
      format: "jwk",
      key: { kty: "EC", crv: "P-256", x: base64UrlEncode(pub.subarray(1, 33)), y: base64UrlEncode(pub.subarray(33)) },
    });
    expect(verify("sha256", Buffer.from(`${h}.${c}`), { key, dsaEncoding: "ieee-p1363" }, base64UrlDecode(s))).toBe(true);
  });

  it("is a no-op without VAPID keys", async () => {
    vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", "");
    await expect(sendAdminPush({ title: "x", body: "y" })).resolves.toBeUndefined();
    vi.unstubAllEnvs();
  });
});
