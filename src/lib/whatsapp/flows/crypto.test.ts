import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  decryptFlowRequest,
  encryptFlowResponse,
  flipIv,
  FlowDecryptError,
  isEncryptedFlowRequest,
  loadFlowPrivateKey,
} from "@/lib/whatsapp/flows/crypto";
import { flowKeyPair, metaDecryptResponse, metaEncrypt } from "@/test/flow-fixtures";

describe("WhatsApp Flow endpoint encryption", () => {
  it("decrypts what the client sends and answers with the flipped IV", () => {
    const { publicKey, privateKey } = flowKeyPair();
    const request = { version: "3.0", action: "INIT", flow_token: "x".repeat(40) };
    const { envelope, aesKey, iv } = metaEncrypt(request, publicKey);

    const decrypted = decryptFlowRequest(envelope, privateKey);
    expect(decrypted.body).toEqual(request);
    expect(decrypted.aesKey.equals(aesKey)).toBe(true);

    const reply = encryptFlowResponse({ screen: "DETAILS", data: { a: 1 } }, decrypted.aesKey, decrypted.iv);
    expect(metaDecryptResponse(reply, aesKey, iv)).toEqual({ screen: "DETAILS", data: { a: 1 } });
  });

  it("flips every bit of the IV", () => {
    expect([...flipIv(Buffer.from([0x00, 0xff, 0x0f]))]).toEqual([0xff, 0x00, 0xf0]);
  });

  it("rejects a tampered payload, a key for someone else, and garbage", () => {
    const { publicKey, privateKey } = flowKeyPair();
    const { envelope } = metaEncrypt({ action: "ping" }, publicKey);

    const data = Buffer.from(envelope.encrypted_flow_data, "base64");
    data[0] ^= 0x01;
    expect(() => decryptFlowRequest({ ...envelope, encrypted_flow_data: data.toString("base64") }, privateKey)).toThrow(
      FlowDecryptError,
    );

    const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
    expect(() => decryptFlowRequest(envelope, other.privateKey)).toThrow("aes_key_unwrap_failed");

    expect(() => decryptFlowRequest({ ...envelope, encrypted_flow_data: "AAAA" }, privateKey)).toThrow("payload_length");
  });

  it("rejects decrypted content that is not a JSON object", () => {
    const { publicKey, privateKey } = flowKeyPair();
    const { envelope } = metaEncrypt([1, 2], publicKey);
    expect(() => decryptFlowRequest(envelope, privateKey)).toThrow("payload_not_object");
  });

  it("recognises the envelope shape", () => {
    expect(isEncryptedFlowRequest({ encrypted_flow_data: "a", encrypted_aes_key: "b", initial_vector: "c" })).toBe(true);
    expect(isEncryptedFlowRequest({ encrypted_flow_data: "a" })).toBe(false);
    expect(isEncryptedFlowRequest(null)).toBe(false);
  });

  it("loads the key from env, with escaped newlines and with a passphrase", () => {
    const { privatePem } = flowKeyPair();
    expect(loadFlowPrivateKey({ WHATSAPP_FLOW_PRIVATE_KEY: privatePem } as NodeJS.ProcessEnv)).not.toBeNull();
    expect(loadFlowPrivateKey({ WHATSAPP_FLOW_PRIVATE_KEY: privatePem.replace(/\n/g, "\\n") } as NodeJS.ProcessEnv)).not.toBeNull();
    expect(loadFlowPrivateKey({} as NodeJS.ProcessEnv)).toBeNull();
    expect(loadFlowPrivateKey({ WHATSAPP_FLOW_PRIVATE_KEY: "not a key" } as NodeJS.ProcessEnv)).toBeNull();

    const enc = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase: "s3cret" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    });
    expect(loadFlowPrivateKey({ WHATSAPP_FLOW_PRIVATE_KEY: enc.privateKey } as NodeJS.ProcessEnv)).toBeNull();
    expect(
      loadFlowPrivateKey({ WHATSAPP_FLOW_PRIVATE_KEY: enc.privateKey, WHATSAPP_FLOW_PRIVATE_KEY_PASSPHRASE: "s3cret" } as NodeJS.ProcessEnv),
    ).not.toBeNull();
  });
});
