import { beforeEach, describe, expect, it, vi } from "vitest";

import { FakeSupabase } from "@/test/fake-supabase";

let db: FakeSupabase;
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => db }));

const handle = vi.fn();
vi.mock("@/lib/whatsapp/webhook-handler", () => ({
  handleMetaWebhookPayload: (...args: unknown[]) => handle(...args),
}));

import {
  drainWebhookEvents,
  finishWebhookEvent,
  isWebhookQueueEnabled,
  payloadSha256,
  persistWebhookEvent,
} from "@/lib/whatsapp/webhook-queue";

const OK = { statuses: 0, statusesUpdated: 0, inboundTotal: 1, inbound: 1, outcomes: { lead_created: 1 }, failed: 0, failureReasons: [], botJobs: [] };
const FAIL = { ...OK, outcomes: { error: 1 }, failed: 1, failureReasons: ["inbox:message_insert_failed"] };

/** The claim RPC, as Postgres runs it: failed-and-due or lease-expired rows, under the attempt cap. */
function installClaimRpc() {
  (db as unknown as { rpc: unknown }).rpc = async (name: string, args: { p_worker_id: string; p_batch_size: number }) => {
    if (name !== "claim_whatsapp_webhook_events") return { data: null, error: { message: "unknown rpc" } };
    const now = Date.now();
    const rows = db.tables.whatsapp_webhook_events.filter((e) => {
      const attempts = Number(e.attempts);
      const max = Number(e.max_attempts ?? 8);
      if (attempts >= max) return false;
      if (e.status === "failed") return !e.next_attempt_at || Date.parse(String(e.next_attempt_at)) <= now;
      return e.status === "processing" && Date.parse(String(e.processing_lease_until)) < now;
    });
    const claimed = rows.slice(0, args.p_batch_size);
    for (const row of claimed) {
      Object.assign(row, {
        status: "processing",
        processing_owner: args.p_worker_id,
        attempts: Number(row.attempts) + 1,
        max_attempts: row.max_attempts ?? 8,
      });
    }
    return { data: structuredClone(claimed), error: null };
  };
}

beforeEach(() => {
  db = new FakeSupabase({ whatsapp_webhook_events: [], crm_ops_alerts: [] });
  handle.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("flag", () => {
  it("is off unless WHATSAPP_WEBHOOK_QUEUE is exactly on", () => {
    expect(isWebhookQueueEnabled({} as NodeJS.ProcessEnv)).toBe(false);
    expect(isWebhookQueueEnabled({ WHATSAPP_WEBHOOK_QUEUE: "true" } as NodeJS.ProcessEnv)).toBe(false);
    expect(isWebhookQueueEnabled({ WHATSAPP_WEBHOOK_QUEUE: " ON " } as NodeJS.ProcessEnv)).toBe(true);
  });
});

describe("persistWebhookEvent", () => {
  it("stores the payload under its body hash with an inline lease", async () => {
    const raw = '{"object":"whatsapp_business_account"}';
    const result = await persistWebhookEvent(raw, JSON.parse(raw), { supabase: db as never, owner: "inline:test" });
    expect(result).toMatchObject({ ok: true, duplicate: false });
    const row = db.tables.whatsapp_webhook_events[0];
    expect(row.payload_sha256).toBe(payloadSha256(raw));
    expect(row).toMatchObject({ status: "processing", attempts: 1, processing_owner: "inline:test" });
    expect(Date.parse(String(row.processing_lease_until))).toBeGreaterThan(Date.now());
  });

  it("reports a duplicate with the existing row's status", async () => {
    const raw = "{}";
    await persistWebhookEvent(raw, {}, { supabase: db as never });
    db.tables.whatsapp_webhook_events[0].status = "processed";
    expect(await persistWebhookEvent(raw, {}, { supabase: db as never })).toMatchObject({
      ok: true,
      duplicate: true,
      status: "processed",
    });
  });
});

describe("finishWebhookEvent", () => {
  beforeEach(() => {
    db.tables.whatsapp_webhook_events.push({ id: "e1", status: "processing", processing_owner: "me", attempts: 1 });
  });

  it("only the owner holding the lease can finish the row", async () => {
    await finishWebhookEvent(db as never, { id: "e1", owner: "someone-else", attempts: 1, result: OK });
    expect(db.tables.whatsapp_webhook_events[0].status).toBe("processing");
  });

  it("marks success processed and clears the lease", async () => {
    await finishWebhookEvent(db as never, { id: "e1", owner: "me", attempts: 1, result: OK });
    expect(db.tables.whatsapp_webhook_events[0]).toMatchObject({ status: "processed", processing_owner: null });
  });

  it("marks failure dead once attempts reach the cap", async () => {
    const out = await finishWebhookEvent(db as never, { id: "e1", owner: "me", attempts: 8, maxAttempts: 8, result: FAIL });
    expect(out.dead).toBe(true);
    expect(db.tables.whatsapp_webhook_events[0]).toMatchObject({ status: "dead", next_attempt_at: null });
  });
});

describe("drainWebhookEvents", () => {
  beforeEach(installClaimRpc);

  it("retries due failures and abandoned leases, and leaves future backoffs alone", async () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    const future = new Date(Date.now() + 600_000).toISOString();
    db.tables.whatsapp_webhook_events.push(
      { id: "due", status: "failed", attempts: 1, next_attempt_at: past, payload: { n: 1 } },
      { id: "later", status: "failed", attempts: 1, next_attempt_at: future, payload: { n: 2 } },
      { id: "abandoned", status: "processing", attempts: 1, processing_lease_until: past, payload: { n: 3 } },
      { id: "live", status: "processing", attempts: 1, processing_lease_until: future, payload: { n: 4 } },
    );
    handle.mockResolvedValue(OK);
    const summary = await drainWebhookEvents({ supabase: db as never });
    expect(summary).toMatchObject({ claimed: 2, processed: 2, failed: 0, dead: 0 });
    const byId = Object.fromEntries(db.tables.whatsapp_webhook_events.map((e) => [e.id, e.status]));
    expect(byId).toEqual({ due: "processed", later: "failed", abandoned: "processed", live: "processing" });
  });

  it("raises one critical ops alert when an event goes dead", async () => {
    db.tables.whatsapp_webhook_events.push({ id: "last", status: "failed", attempts: 7, max_attempts: 8, payload: {} });
    handle.mockResolvedValue(FAIL);
    const summary = await drainWebhookEvents({ supabase: db as never });
    expect(summary.dead).toBe(1);
    expect(db.tables.whatsapp_webhook_events[0].status).toBe("dead");
    expect(db.tables.crm_ops_alerts).toHaveLength(1);
    expect(db.tables.crm_ops_alerts[0]).toMatchObject({ alert_type: "whatsapp_webhook_dead", severity: "critical" });
  });

  it("purges processed events older than 30 days only", async () => {
    db.tables.whatsapp_webhook_events.push(
      { id: "old", status: "processed", processed_at: new Date(Date.now() - 31 * 86_400_000).toISOString() },
      { id: "recent", status: "processed", processed_at: new Date(Date.now() - 86_400_000).toISOString() },
      { id: "dead-old", status: "dead", processed_at: null },
    );
    await drainWebhookEvents({ supabase: db as never });
    expect(db.tables.whatsapp_webhook_events.map((e) => e.id).sort()).toEqual(["dead-old", "recent"]);
  });

  it("reports a claim failure instead of throwing", async () => {
    (db as unknown as { rpc: unknown }).rpc = async () => ({ data: null, error: { message: "function does not exist" } });
    expect(await drainWebhookEvents({ supabase: db as never })).toMatchObject({ error: "claim_failed", claimed: 0 });
  });
});
