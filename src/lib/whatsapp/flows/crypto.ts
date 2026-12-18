import { createCipheriv, createDecipheriv, createPrivateKey, privateDecrypt, constants, type KeyObject } from "node:crypto";

/**
 * WhatsApp Flows endpoint encryption (Meta "data_exchange" endpoint).
 *
 * Request body: { encrypted_flow_data, encrypted_aes_key, initial_vector }, all base64.
 * - encrypted_aes_key: a 128-bit AES key, RSA-OAEP with SHA-256, under our public key.
 * - encrypted_flow_data: AES-128-GCM of the JSON request; the 16-byte tag is appended.
 * Response: the JSON reply, AES-128-GCM with the same key and the request IV with
 * every bit flipped, tag appended, base64, sent as plain text.
 *
 * The private key never leaves the server env (WHATSAPP_FLOW_PRIVATE_KEY, PEM,
 * optional WHATSAPP_FLOW_PRIVATE_KEY_PASSPHRASE). Nothing here logs key material
 * or decrypted content.
 */

const TAG_LENGTH = 16;

export class FlowDecryptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FlowDecryptError";
  }
}

export type EncryptedFlowRequest = {
  encrypted_flow_data: string;
  encrypted_aes_key: string;
  initial_vector: string;
};

export type DecryptedFlowRequest = {
  body: Record<string, unknown>;
  aesKey: Buffer;
  iv: Buffer;
};

export function isEncryptedFlowRequest(value: unknown): value is EncryptedFlowRequest {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.encrypted_flow_data === "string" &&
    typeof v.encrypted_aes_key === "string" &&
    typeof v.initial_vector === "string"
  );
}

/** Reads the PEM key from env. `\n` escapes (common in Vercel env vars) are unescaped. */
export function loadFlowPrivateKey(env: NodeJS.ProcessEnv = process.env): KeyObject | null {
  const pem = env.WHATSAPP_FLOW_PRIVATE_KEY?.trim();
  if (!pem) return null;
  const normalized = pem.includes("\\n") ? pem.replace(/\\n/g, "\n") : pem;
  const passphrase = env.WHATSAPP_FLOW_PRIVATE_KEY_PASSPHRASE || undefined;
  try {
    return createPrivateKey({ key: normalized, format: "pem", passphrase });
  } catch {
    return null;
  }
}

export function decryptFlowRequest(input: EncryptedFlowRequest, privateKey: KeyObject): DecryptedFlowRequest {
  let aesKey: Buffer;
  try {
    aesKey = privateDecrypt(
      { key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" },
      Buffer.from(input.encrypted_aes_key, "base64"),
    );
  } catch {
    throw new FlowDecryptError("aes_key_unwrap_failed");
  }
  if (aesKey.length !== 16) throw new FlowDecryptError("aes_key_length");

  const iv = Buffer.from(input.initial_vector, "base64");
  if (iv.length < 12) throw new FlowDecryptError("iv_length");
  const data = Buffer.from(input.encrypted_flow_data, "base64");
  if (data.length <= TAG_LENGTH) throw new FlowDecryptError("payload_length");

  let plain: string;
  try {
    const decipher = createDecipheriv("aes-128-gcm", aesKey, iv);
    decipher.setAuthTag(data.subarray(data.length - TAG_LENGTH));
    plain = Buffer.concat([decipher.update(data.subarray(0, data.length - TAG_LENGTH)), decipher.final()]).toString("utf8");
  } catch {
    throw new FlowDecryptError("payload_auth_failed");
  }

  let body: unknown;
  try {
    body = JSON.parse(plain);
  } catch {
    throw new FlowDecryptError("payload_not_json");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new FlowDecryptError("payload_not_object");
  return { body: body as Record<string, unknown>, aesKey, iv };
}

export function flipIv(iv: Buffer): Buffer {
  const out = Buffer.alloc(iv.length);
  for (let i = 0; i < iv.length; i += 1) out[i] = ~iv[i] & 0xff;
  return out;
}

export function encryptFlowResponse(response: unknown, aesKey: Buffer, requestIv: Buffer): string {
  const cipher = createCipheriv("aes-128-gcm", aesKey, flipIv(requestIv));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(response), "utf8"), cipher.final(), cipher.getAuthTag()]);
  return encrypted.toString("base64");
}
