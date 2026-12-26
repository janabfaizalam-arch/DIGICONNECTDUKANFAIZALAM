/**
 * The Flow data endpoint end to end: signed + encrypted request in, encrypted
 * answer out, session in the (fake) database updated.
 */

import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeSupabase } from "@/test/fake-supabase";
import { FLOW_TOKEN, flowKeyPair, metaDecryptResponse, metaEncrypt, sampleDefinitionRow, sessionRow } from "@/test/flow-fixtures";

let db: FakeSupabase;
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => db }));

import { POST } from "@/app/api/whatsapp/flows/endpoint/route";

const SECRET = "meta-app-secret-for-flow-tests";
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of ["META_APP_SECRET", "WHATSAPP_FLOW_PRIVATE_KEY"]) saved[key] = process.env[key];
  process.env.META_APP_SECRET = SECRET;
  process.env.WHATSAPP_FLOW_PRIVATE_KEY = flowKeyPair().privatePem;
  db = new FakeSupabase({
    whatsapp_flow_definitions: [sampleDefinitionRow()],
    whatsapp_flow_sessions: [sessionRow()],
  });
});

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  vi.restoreAllMocks();
});

function post(body: unknown, secret = SECRET) {
  const raw = JSON.stringify(body);
  return new Request("https://www.rnos.in/api/whatsapp/flows/endpoint", {
    method: "POST",
    headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}` },
    body: raw,
  });
}

async function call(request: Record<string, unknown>) {
  const { envelope, aesKey, iv } = metaEncrypt(request, flowKeyPair().publicKey);
  const res = await POST(post(envelope));
  const text = await res.text();
  return { res, text, json: res.status === 200 ? metaDecryptResponse(text, aesKey, iv) : null };
}

describe("WhatsApp Flow endpoint", () => {
  it("is 503 until the key and app secret are configured", async () => {
    delete process.env.WHATSAPP_FLOW_PRIVATE_KEY;
    expect((await POST(post({}))).status).toBe(503);
  });

  it("answers 432 to an unsigned or wrongly signed request", async () => {
    const { envelope } = metaEncrypt({ action: "ping" }, flowKeyPair().publicKey);
    expect((await POST(post(envelope, "wrong-secret"))).status).toBe(432);
  });

  it("answers 421 when the payload cannot be decrypted, so Meta re-fetches the key", async () => {
    const { envelope } = metaEncrypt({ action: "ping" }, flowKeyPair().publicKey);
    const res = await POST(post({ ...envelope, encrypted_aes_key: Buffer.from("x".repeat(256)).toString("base64") }));
    expect(res.status).toBe(421);
  });

  it("answers the encrypted health check", async () => {
    const { res, json } = await call({ version: "3.0", action: "ping" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");
    expect(json).toEqual({ data: { status: "active" } });
  });

  it("runs a Flow to completion and stores masked answers", async () => {
    expect((await call({ version: "3.0", action: "INIT", flow_token: FLOW_TOKEN })).json).toMatchObject({ screen: "DETAILS" });
    expect(
      (
        await call({
          version: "3.0",
          action: "data_exchange",
          screen: "DETAILS",
          flow_token: FLOW_TOKEN,
          data: { full_name: "Riya", mobile: "9876543210", applicant_type: "self" },
        })
      ).json,
    ).toMatchObject({ screen: "ADDRESS" });
    const done = await call({
      version: "3.0",
      action: "data_exchange",
      screen: "ADDRESS",
      flow_token: FLOW_TOKEN,
      data: { city: "Patna", pincode: "800001", aadhaar_number: "123456789012" },
    });
    expect(done.json).toEqual({ screen: "SUCCESS", data: { extension_message_response: { params: { flow_token: FLOW_TOKEN } } } });

    const session = db.tables.whatsapp_flow_sessions[0];
    expect(session.status).toBe("completed");
    expect(session.answers).toMatchObject({ full_name: "Riya", aadhaar_number: "XXXXXXXX9012" });
    expect(JSON.stringify(session.answers)).not.toContain("123456789012");

    // The token is now used up.
    expect((await call({ version: "3.0", action: "INIT", flow_token: FLOW_TOKEN })).res.status).toBe(427);
  });

  it("answers 427 for an unknown token", async () => {
    const { res, text } = await call({ version: "3.0", action: "INIT", flow_token: "z".repeat(40) });
    expect(res.status).toBe(427);
    expect(JSON.parse(text)).toHaveProperty("error_msg");
  });

  it("never logs answers or tokens", async () => {
    const logs: string[] = [];
    for (const level of ["info", "warn", "error", "log"] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void logs.push(JSON.stringify(args)));
    }
    await call({ version: "3.0", action: "INIT", flow_token: FLOW_TOKEN });
    await call({
      version: "3.0",
      action: "data_exchange",
      screen: "DETAILS",
      flow_token: FLOW_TOKEN,
      data: { full_name: "Riya Secret", mobile: "9876543210", applicant_type: "self" },
    });
    const all = logs.join("\n");
    expect(all).not.toContain(FLOW_TOKEN);
    expect(all).not.toContain("Riya Secret");
    expect(all).not.toContain("9876543210");
  });
});
