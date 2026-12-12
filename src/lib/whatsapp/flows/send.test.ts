import { describe, expect, it, vi } from "vitest";

import { sendFlowToConversation } from "@/lib/whatsapp/flows/send";
import { FakeSupabase } from "@/test/fake-supabase";
import { sampleDefinitionRow } from "@/test/flow-fixtures";

const CONV = "33333333-3333-4333-8333-333333333333";
const ENV = { META_WHATSAPP_PHONE_NUMBER_ID: "1303931342795977", META_WHATSAPP_ACCESS_TOKEN: "EAAG_TEST" } as unknown as NodeJS.ProcessEnv;

function makeDb(extra: Record<string, Record<string, unknown>[]> = {}) {
  return new FakeSupabase({
    whatsapp_flow_definitions: [sampleDefinitionRow()],
    whatsapp_flow_sessions: [],
    whatsapp_conversations: [{ id: CONV, customer_id: null, wa_id: "919876543210", phone_number: "9876543210" }],
    whatsapp_messages: [],
    whatsapp_contact_consents: [],
    ...extra,
  });
}

const okFetch = () =>
  vi.fn<(url: string | URL | Request, init?: RequestInit) => Promise<Response>>(async () => new Response(JSON.stringify({ messages: [{ id: "wamid.F1" }] }), { status: 200 }));

describe("sendFlowToConversation", () => {
  it("creates a session with an unguessable token and sends a data_exchange Flow", async () => {
    const db = makeDb();
    const fetchImpl = okFetch();
    const result = await sendFlowToConversation({
      flowKey: "pan_card_apply",
      conversationId: CONV,
      requestedBy: "staff:u1",
      supabase: db as never,
      env: ENV,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.ok).toBe(true);

    const session = db.tables.whatsapp_flow_sessions[0];
    expect(session).toMatchObject({ status: "sent", conversation_id: CONV, definition_id: "11111111-1111-4111-8111-111111111111" });
    expect(String(session.flow_token)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(session.sent_message_id).toBeTruthy();

    const sent = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(sent).toMatchObject({
      to: "919876543210",
      type: "interactive",
      interactive: {
        type: "flow",
        action: { parameters: { flow_id: "123456789012345", flow_token: session.flow_token, flow_action: "data_exchange" } },
      },
    });

    const msg = db.tables.whatsapp_messages[0];
    expect(msg).toMatchObject({ status: "sent", sender_type: "system", message_body: "[Form] PAN Card Apply", event_type: "flow_sent" });
    expect(JSON.stringify(msg)).not.toContain(String(session.flow_token));
  });

  it("refuses an unpublished Flow, an unknown conversation and an opted-out number", async () => {
    const base = { conversationId: CONV, requestedBy: "staff:u1", env: ENV, fetchImpl: okFetch() as unknown as typeof fetch };
    expect(await sendFlowToConversation({ ...base, flowKey: "nope", supabase: makeDb() as never })).toMatchObject({
      ok: false,
      status: 404,
      reason: "flow_not_published",
    });
    expect(
      await sendFlowToConversation({
        ...base,
        flowKey: "pan_card_apply",
        supabase: makeDb({ whatsapp_flow_definitions: [sampleDefinitionRow({ status: "draft" })] }) as never,
      }),
    ).toMatchObject({ ok: false, reason: "flow_not_published" });
    expect(
      await sendFlowToConversation({ ...base, flowKey: "pan_card_apply", conversationId: "44444444-4444-4444-8444-444444444444", supabase: makeDb() as never }),
    ).toMatchObject({ ok: false, reason: "conversation_not_found" });

    const optedOut = makeDb({ whatsapp_contact_consents: [{ id: "c1", phone_number: "9876543210", consent_status: "opted_out", consent_scope: "marketing" }] });
    expect(await sendFlowToConversation({ ...base, flowKey: "pan_card_apply", supabase: optedOut as never })).toMatchObject({
      ok: false,
      status: 409,
      reason: "opted_out",
    });
    expect(optedOut.tables.whatsapp_flow_sessions).toHaveLength(0);
  });

  it("marks the session failed when Meta rejects the send (e.g. outside 24 h)", async () => {
    const db = makeDb();
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: { code: 131047, message: "Re-engagement message" } }), { status: 400 }));
    const result = await sendFlowToConversation({
      flowKey: "pan_card_apply",
      conversationId: CONV,
      requestedBy: "staff:u1",
      supabase: db as never,
      env: ENV,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toMatchObject({ ok: false, status: 502 });
    expect(db.tables.whatsapp_flow_sessions[0].status).toBe("failed");
    expect(db.tables.whatsapp_messages[0].status).toBe("failed");
  });
});
