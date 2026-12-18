import { beforeEach, describe, expect, it, vi } from "vitest";

import { FakeSupabase } from "@/test/fake-supabase";

vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => null }));
vi.mock("@/lib/site-url", () => ({ getSiteUrl: () => "https://www.rnos.in" }));

import type { AiDecision } from "@/lib/whatsapp/bot/ai-responder";
import { runWhatsAppBot, type BotDeps } from "@/lib/whatsapp/bot/engine";
import type { BotService } from "@/lib/whatsapp/bot/replies";
import type { MetaInboundMessage } from "@/lib/whatsapp/meta-cloud";

const NOW = new Date("2026-12-11T06:00:00Z");
const TS = String(Math.floor(NOW.getTime() / 1000) - 30);
const ENV = {
  WHATSAPP_BOT_ENABLED: "on",
  META_WHATSAPP_PHONE_NUMBER_ID: "1303931342795977",
  META_WHATSAPP_ACCESS_TOKEN: "EAAG_TEST",
} as unknown as NodeJS.ProcessEnv;

const SERVICES: BotService[] = [
  {
    slug: "pan-card",
    title: "PAN Card",
    shortDescription: "Naya PAN ya correction",
    priceLabel: "₹499",
    amount: 499,
    documents: ["Aadhaar card", "Photo"],
  },
  { slug: "gst-registration", title: "GST Registration", shortDescription: "", priceLabel: "₹1,499", amount: 1499, documents: [] },
];

let db: FakeSupabase;
let sent: Array<Record<string, unknown>>;
let metaStatus: number;

function fetchImpl(_url: string | URL | Request, init?: RequestInit) {
  sent.push(JSON.parse(String(init?.body)));
  const ok = metaStatus < 300;
  const body = ok ? { messages: [{ id: `wamid.OUT${sent.length}` }] } : { error: { code: 131047, message: "window" } };
  return Promise.resolve(new Response(JSON.stringify(body), { status: metaStatus }));
}

function msg(over: Partial<MetaInboundMessage> = {}): MetaInboundMessage {
  return {
    messageId: `wamid.IN${Math.random().toString(36).slice(2)}`,
    from: "919876543210",
    profileName: "Riya Sharma",
    type: "text",
    text: "Hi",
    timestamp: TS,
    toPhoneNumberId: "1303931342795977",
    ...over,
  };
}

function deps(over: Partial<BotDeps> = {}): BotDeps {
  return {
    supabase: db as never,
    env: ENV,
    now: NOW,
    fetchImpl: fetchImpl as typeof fetch,
    loadServices: async () => SERVICES,
    ...over,
  };
}

const run = (m: MetaInboundMessage, d: Partial<BotDeps> = {}) => runWhatsAppBot({ message: m, conversationId: "conv-1" }, deps(d));
const conv = () => db.tables.whatsapp_conversations[0];
const botRows = () => db.tables.whatsapp_messages.filter((m) => m.sender_type === "bot");

beforeEach(() => {
  sent = [];
  metaStatus = 200;
  db = new FakeSupabase({
    whatsapp_conversations: [
      { id: "conv-1", wa_id: "919876543210", customer_id: null, customer_name: "Riya", status: "open", bot_state: "active", bot_context: {} },
    ],
    whatsapp_messages: [],
    whatsapp_bot_interactions: [],
    applications: [],
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("when it stays quiet", () => {
  it("does nothing at all while disabled", async () => {
    expect(await run(msg(), { env: { ...ENV, WHATSAPP_BOT_ENABLED: "" } })).toEqual({ status: "skipped", reason: "disabled" });
    expect(db.tables.whatsapp_bot_interactions).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it("only answers the test numbers when a list is set", async () => {
    const out = await run(msg(), { env: { ...ENV, WHATSAPP_BOT_TEST_NUMBERS: "919000000001" } });
    expect(out).toMatchObject({ reason: "not_in_test_numbers" });
    expect(await run(msg(), { env: { ...ENV, WHATSAPP_BOT_TEST_NUMBERS: "91 98765 43210" } })).toMatchObject({ status: "replied" });
  });

  it.each([
    [{ text: "STOP" }, "opt_out"],
    [{ type: "reaction", text: "[Reaction: 👍]" }, "type_reaction"],
    [{ flowResponse: { name: "f", responseJson: "{}", body: null } }, "flow_submission"],
    [{ timestamp: String(Math.floor(NOW.getTime() / 1000) - 20 * 60) }, "stale"],
  ])("skips %o", async (over, reason) => {
    expect(await run(msg(over as Partial<MetaInboundMessage>))).toMatchObject({ status: "skipped", reason });
    expect(sent).toHaveLength(0);
  });

  it("never answers the same inbound message twice", async () => {
    const m = msg();
    expect(await run(m)).toMatchObject({ status: "replied" });
    expect(await run(m)).toEqual({ status: "skipped", reason: "duplicate" });
    expect(sent).toHaveLength(1);
  });

  it("leaves a chat a person owns", async () => {
    conv().bot_state = "handed_over";
    expect(await run(msg())).toMatchObject({ reason: "human_owns" });
    expect(db.tables.whatsapp_bot_interactions[0]).toMatchObject({ status: "skipped", skip_reason: "human_owns" });
  });

  it("leaves a chat where staff replied in the last 12 hours", async () => {
    db.tables.whatsapp_messages.push({
      id: "s1",
      conversation_id: "conv-1",
      direction: "outbound",
      sender_type: "staff",
      created_at: new Date(NOW.getTime() - 3 * 3_600_000).toISOString(),
    });
    expect(await run(msg())).toMatchObject({ reason: "agent_active" });
  });

  it("stops after 8 bot messages in an hour", async () => {
    for (let i = 0; i < 8; i++) {
      db.tables.whatsapp_messages.push({
        id: `b${i}`,
        conversation_id: "conv-1",
        sender_type: "bot",
        created_at: new Date(NOW.getTime() - 60_000).toISOString(),
      });
    }
    expect(await run(msg())).toMatchObject({ reason: "rate_limited" });
  });
});

describe("rule replies", () => {
  it("greets with the main menu buttons and records the reply like any outbound message", async () => {
    expect(await run(msg({ text: "Hello" }))).toEqual({ status: "replied", intent: "greeting", source: "rule" });
    expect(sent[0]).toMatchObject({ type: "interactive", interactive: { type: "button" } });
    expect(JSON.stringify(sent[0])).toContain("Namaste Riya");
    expect(botRows()[0]).toMatchObject({
      direction: "outbound",
      status: "sent",
      message_status: "sent",
      meta_message_id: "wamid.OUT1",
      provider: "meta",
    });
    expect(String(botRows()[0].idempotency_key)).toMatch(/^bot_reply:wamid\.IN/);
    expect(conv().last_message_preview).toContain("Namaste");
    expect(db.tables.whatsapp_bot_interactions[0]).toMatchObject({ status: "replied", source: "rule", intent: "greeting" });
  });

  it("answers a tapped service with the catalogue's price and documents", async () => {
    await run(msg({ type: "interactive", text: "PAN Card", replyId: "svc:pan-card" }));
    const body = JSON.stringify(sent[0]);
    expect(body).toContain("₹499");
    expect(body).toContain("Aadhaar card");
    expect(body).toContain("https://www.rnos.in/services/pan-card");
  });

  it("recognises a service the customer names in their own words", async () => {
    expect(await run(msg({ text: "mujhe pan card banwana hai" }))).toMatchObject({ intent: "service_detail", source: "rule" });
  });

  it("shows application status for this WhatsApp number only", async () => {
    db.tables.applications.push(
      { service_name: "PAN Card", status: "submitted", customer_mobile_normalized: "9876543210", updated_at: "2026-12-10" },
      { service_name: "Passport", status: "completed", customer_mobile_normalized: "9000000001", updated_at: "2026-12-10" },
    );
    await run(msg({ text: "mera application ka status" }));
    const body = JSON.stringify(sent[0]);
    expect(body).toContain("PAN Card");
    expect(body).not.toContain("Passport");
  });

  it("hands over on request and marks the chat for a person", async () => {
    expect(await run(msg({ text: "team se baat karni hai" }))).toMatchObject({ status: "handed_over", intent: "human" });
    expect(conv()).toMatchObject({ bot_state: "handed_over", handover_reason: "customer_requested", status: "open" });
  });

  it("hands a complaint straight to a person", async () => {
    await run(msg({ text: "fraud hai, refund do" }));
    expect(conv()).toMatchObject({ bot_state: "handed_over", handover_reason: "complaint" });
  });

  it("offers the menu once when it does not understand, then hands over", async () => {
    expect(await run(msg({ text: "asdf qwerty" }))).toMatchObject({ status: "replied", source: "fallback" });
    expect(conv().bot_context).toMatchObject({ unknown_count: 1 });
    expect(await run(msg({ text: "zxcv" }))).toMatchObject({ status: "handed_over", source: "fallback" });
    expect(conv()).toMatchObject({ bot_state: "handed_over", handover_reason: "not_understood" });
  });

  it("records a failed send without throwing", async () => {
    metaStatus = 400;
    expect(await run(msg())).toMatchObject({ status: "failed" });
    expect(botRows()[0]).toMatchObject({ status: "failed", failure_code: "outside_service_window" });
    expect(db.tables.whatsapp_bot_interactions[0]).toMatchObject({ status: "failed" });
  });
});

describe("AI (Gemini)", () => {
  const AI_ENV = { ...ENV, WHATSAPP_AI_ENABLED: "on", GEMINI_API_KEY: "test-key" } as unknown as NodeJS.ProcessEnv;
  const reply = (over: Partial<Extract<AiDecision, { action: "reply" }>> = {}): AiDecision => ({
    ok: true,
    action: "reply",
    reply: "PAN ke liye Aadhaar aur photo chahiye.",
    intent: "documents_question",
    confidence: 0.9,
    model: "gemini-test",
    latencyMs: 120,
    flags: [],
    ...over,
  });

  it("is not called when the rules already know the answer", async () => {
    const ai = vi.fn();
    await run(msg({ text: "hi" }), { env: AI_ENV, ai });
    expect(ai).not.toHaveBeenCalled();
  });

  it("sends a checked answer and audits model, confidence and latency", async () => {
    const ai = vi.fn().mockResolvedValue(reply());
    expect(await run(msg({ text: "certificate ke liye kya lagta hai" }), { env: AI_ENV, ai })).toMatchObject({
      status: "replied",
      source: "ai",
    });
    expect(sent[0]).toMatchObject({ type: "text", text: { body: "PAN ke liye Aadhaar aur photo chahiye." } });
    expect(db.tables.whatsapp_bot_interactions[0]).toMatchObject({
      source: "ai",
      ai_model: "gemini-test",
      confidence: 0.9,
      latency_ms: 120,
    });
  });

  it("hands over when Gemini is unsure or a guardrail trips", async () => {
    const ai = vi.fn().mockResolvedValue({
      ok: true,
      action: "handover",
      reason: "guardrail",
      intent: "price_question",
      confidence: 0.8,
      model: "gemini-test",
      latencyMs: 90,
      flags: ["unknown_price"],
    } satisfies AiDecision);
    await run(msg({ text: "certificate ki fees" }), { env: AI_ENV, ai });
    expect(conv()).toMatchObject({ bot_state: "handed_over", handover_reason: "ai_guardrail" });
    expect(db.tables.whatsapp_bot_interactions[0].guardrail_flags).toEqual(["unknown_price"]);
    expect(JSON.stringify(sent[0])).not.toContain("fees");
  });

  it("falls back to the menu when Gemini fails", async () => {
    const ai = vi.fn().mockResolvedValue({ ok: false, failure: "timeout", latencyMs: 9000 } satisfies AiDecision);
    expect(await run(msg({ text: "certificate chahiye" }), { env: AI_ENV, ai })).toMatchObject({ source: "fallback" });
  });

  it("stops calling Gemini after the daily limit", async () => {
    db.tables.whatsapp_bot_interactions.push({ id: "x", source: "ai", inbound_meta_message_id: "old", created_at: NOW.toISOString() });
    const ai = vi.fn().mockResolvedValue(reply());
    await run(msg({ text: "certificate chahiye" }), { env: { ...AI_ENV, WHATSAPP_AI_DAILY_LIMIT: "1" }, ai });
    expect(ai).not.toHaveBeenCalled();
  });
});

describe("service Flows", () => {
  const svc = () => msg({ type: "interactive", text: "PAN Card", replyId: "svc:pan-card" });

  it("sends the published Flow instead of the text reply", async () => {
    const sendFlow = vi.fn().mockResolvedValue({ ok: true, sessionId: "s-1", messageId: "m-1" });
    const findServiceFlow = vi.fn().mockResolvedValue("pan_card_apply");
    expect(await run(svc(), { sendFlow, findServiceFlow })).toMatchObject({ status: "replied", intent: "service_flow" });
    expect(findServiceFlow).toHaveBeenCalledWith(expect.anything(), "pan-card");
    expect(sendFlow).toHaveBeenCalledWith(expect.objectContaining({ flowKey: "pan_card_apply", conversationId: "conv-1", requestedBy: "bot" }));
    expect(sent).toHaveLength(0);
    expect(db.tables.whatsapp_bot_interactions[0]).toMatchObject({ status: "replied", intent: "service_flow", reply_message_id: "m-1" });
  });

  it("falls back to the text reply when the Flow cannot be sent", async () => {
    const sendFlow = vi.fn().mockResolvedValue({ ok: false, status: 409, reason: "opted_out" });
    await run(svc(), { sendFlow, findServiceFlow: async () => "pan_card_apply" });
    expect(JSON.stringify(sent[0])).toContain("₹499");
  });

  it("uses the text reply when no Flow is published for the service", async () => {
    const sendFlow = vi.fn();
    await run(svc(), { sendFlow });
    expect(sendFlow).not.toHaveBeenCalled();
    expect(sent).toHaveLength(1);
  });

  it("finds a published Flow by service slug in the database", async () => {
    db.tables.whatsapp_flow_definitions = [
      { id: "d-0", key: "old_pan", service_slug: "pan-card", status: "archived" },
      { id: "d-1", key: "pan_card_apply", service_slug: "pan-card", status: "published" },
    ];
    const sendFlow = vi.fn().mockResolvedValue({ ok: true, sessionId: "s-1", messageId: "m-1" });
    await run(svc(), { sendFlow });
    expect(sendFlow).toHaveBeenCalledWith(expect.objectContaining({ flowKey: "pan_card_apply" }));
  });
});
