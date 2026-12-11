/**
 * Test helpers for WhatsApp Flows: a sample definition and a stand-in for the
 * WhatsApp client's side of the endpoint encryption.
 */

import { constants, createCipheriv, createDecipheriv, generateKeyPairSync, publicEncrypt, randomBytes, type KeyObject } from "node:crypto";

export const FLOW_TOKEN = "tok_" + "a".repeat(40);

export const SAMPLE_CONFIG = {
  firstScreen: "DETAILS",
  screens: [
    {
      id: "DETAILS",
      fields: [
        { name: "full_name", label: "Naam", type: "text", required: true, maxLength: 80 },
        { name: "mobile", label: "Mobile", type: "phone", required: true },
        {
          name: "applicant_type",
          label: "Kiske liye",
          type: "choice",
          required: true,
          options: [
            { id: "self", title: "Khud ke liye" },
            { id: "other", title: "Kisi aur ke liye" },
          ],
        },
      ],
      next: { field: "applicant_type", cases: { self: "ADDRESS", other: "OTHER_PERSON" } },
    },
    {
      id: "OTHER_PERSON",
      fields: [{ name: "other_name", label: "Unka naam", type: "text", required: true }],
      next: "ADDRESS",
    },
    {
      id: "ADDRESS",
      fields: [
        { name: "city", label: "Shahar", type: "text", required: true },
        { name: "pincode", label: "Pincode", type: "pincode", required: true },
        { name: "aadhaar_number", label: "Aadhaar", type: "text" },
        { name: "details", label: "Details", type: "long_text" },
      ],
      includeAnswers: true,
    },
  ],
};

export const SAMPLE_LEAD_MAP = { name: "full_name", city: "city", pincode: "pincode", message: "details", service: "=PAN Card" };

export function sampleDefinitionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    key: "pan_card_apply",
    version: 1,
    name: "PAN Card Apply",
    service_slug: "pan-card",
    meta_flow_id: "123456789012345",
    status: "published",
    cta_text: "Form bharein",
    body_text: "PAN card ke liye form bharein.",
    config: SAMPLE_CONFIG,
    lead_field_map: SAMPLE_LEAD_MAP,
    session_ttl_minutes: 1440,
    ...overrides,
  };
}

export function sessionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    flow_token: FLOW_TOKEN,
    definition_id: "11111111-1111-4111-8111-111111111111",
    conversation_id: null,
    status: "sent",
    current_screen: null,
    answers: {},
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    ...overrides,
  };
}

let cachedKeys: { publicKey: KeyObject; privateKey: KeyObject; privatePem: string } | null = null;

export function flowKeyPair() {
  if (cachedKeys) return cachedKeys;
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  cachedKeys = { publicKey, privateKey, privatePem: privateKey.export({ type: "pkcs8", format: "pem" }).toString() };
  return cachedKeys;
}

/** What the WhatsApp client sends: our public key wraps a fresh AES key. */
export function metaEncrypt(body: unknown, publicKey: KeyObject) {
  const aesKey = randomBytes(16);
  const iv = randomBytes(16);
  const cipher = createCipheriv("aes-128-gcm", aesKey, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(body), "utf8"), cipher.final(), cipher.getAuthTag()]);
  return {
    aesKey,
    iv,
    envelope: {
      encrypted_flow_data: data.toString("base64"),
      encrypted_aes_key: publicEncrypt({ key: publicKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, aesKey).toString("base64"),
      initial_vector: iv.toString("base64"),
    },
  };
}

/** How the WhatsApp client reads our answer. */
export function metaDecryptResponse(base64: string, aesKey: Buffer, requestIv: Buffer): Record<string, unknown> {
  const flipped = Buffer.from(requestIv.map((b) => ~b & 0xff));
  const buf = Buffer.from(base64, "base64");
  const decipher = createDecipheriv("aes-128-gcm", aesKey, flipped);
  decipher.setAuthTag(buf.subarray(buf.length - 16));
  return JSON.parse(Buffer.concat([decipher.update(buf.subarray(0, buf.length - 16)), decipher.final()]).toString("utf8"));
}
