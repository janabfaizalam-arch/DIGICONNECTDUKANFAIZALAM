import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const drain = vi.fn();
vi.mock("@/lib/whatsapp/webhook-queue", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/whatsapp/webhook-queue")>();
  return { ...actual, drainWebhookEvents: (...args: unknown[]) => drain(...args) };
});
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => null }));

import { GET } from "@/app/api/cron/whatsapp-webhook-events/route";

const SECRET = "cron-secret-for-tests-0123456789";
const saved: Record<string, string | undefined> = {};

function req(auth?: string, query = "") {
  return new Request(`https://www.rnos.in/api/cron/whatsapp-webhook-events${query}`, {
    headers: auth ? { authorization: auth } : {},
  });
}

beforeEach(() => {
  for (const key of ["CRON_SECRET", "COMMS_CRON_SECRET", "WHATSAPP_WEBHOOK_QUEUE"]) saved[key] = process.env[key];
  process.env.CRON_SECRET = SECRET;
  delete process.env.COMMS_CRON_SECRET;
  process.env.WHATSAPP_WEBHOOK_QUEUE = "on";
  drain.mockReset();
  drain.mockResolvedValue({ claimed: 1, processed: 1, failed: 0, dead: 0, purged: 0 });
  vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  vi.restoreAllMocks();
});

describe("GET /api/cron/whatsapp-webhook-events", () => {
  it("rejects a missing or wrong bearer and a secret in the query", async () => {
    expect((await GET(req())).status).toBe(401);
    expect((await GET(req("Bearer wrong-secret-wrong-secret"))).status).toBe(401);
    expect((await GET(req(`Bearer ${SECRET}`, `?secret=${SECRET}`))).status).toBe(401);
    expect(drain).not.toHaveBeenCalled();
  });

  it("does nothing while the queue flag is off", async () => {
    process.env.WHATSAPP_WEBHOOK_QUEUE = "off";
    const res = await GET(req(`Bearer ${SECRET}`));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ skipped: "queue_disabled" });
    expect(drain).not.toHaveBeenCalled();
  });

  it("drains with the right bearer", async () => {
    const res = await GET(req(`Bearer ${SECRET}`));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, summary: { processed: 1 } });
  });

  it("is 500 when the claim fails, so the failure is visible in cron logs", async () => {
    drain.mockResolvedValue({ claimed: 0, processed: 0, failed: 0, dead: 0, purged: 0, error: "claim_failed" });
    expect((await GET(req(`Bearer ${SECRET}`))).status).toBe(500);
  });
});
