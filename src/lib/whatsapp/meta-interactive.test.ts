import { describe, expect, it } from "vitest";

import {
  buildMetaButtonsPayload,
  buildMetaFlowPayload,
  buildMetaListPayload,
  MetaPayloadError,
  parseMetaInboundMessages,
} from "@/lib/whatsapp/meta-cloud";

const TO = "919876543210";

describe("buildMetaButtonsPayload", () => {
  it("builds Meta's reply-button shape", () => {
    const payload = buildMetaButtonsPayload({
      to: TO,
      body: "Kaunsi service chahiye?",
      header: "DigiConnect",
      buttons: [
        { id: "svc_pan", title: "PAN Card" },
        { id: "svc_itr", title: "ITR Filing" },
      ],
    });
    expect(payload).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: TO,
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: "Kaunsi service chahiye?" },
        header: { type: "text", text: "DigiConnect" },
        action: {
          buttons: [
            { type: "reply", reply: { id: "svc_pan", title: "PAN Card" } },
            { type: "reply", reply: { id: "svc_itr", title: "ITR Filing" } },
          ],
        },
      },
    });
  });

  it("enforces Meta's limits before any network call", () => {
    const four = [1, 2, 3, 4].map((n) => ({ id: `b${n}`, title: `B${n}` }));
    expect(() => buildMetaButtonsPayload({ to: TO, body: "x", buttons: four })).toThrow(MetaPayloadError);
    expect(() => buildMetaButtonsPayload({ to: TO, body: "x", buttons: [] })).toThrow(MetaPayloadError);
    expect(() =>
      buildMetaButtonsPayload({ to: TO, body: "x", buttons: [{ id: "a", title: "A" }, { id: "a", title: "B" }] }),
    ).toThrow(/Duplicate/);
    expect(() => buildMetaButtonsPayload({ to: TO, body: " ", buttons: [{ id: "a", title: "A" }] })).toThrow(/body/);
    const clipped = buildMetaButtonsPayload({
      to: TO,
      body: "x",
      buttons: [{ id: "a", title: "A very long button title indeed" }],
    });
    expect(clipped.interactive.action.buttons[0].reply.title).toHaveLength(20);
  });
});

describe("buildMetaListPayload", () => {
  it("builds a single-section list", () => {
    const payload = buildMetaListPayload({
      to: TO,
      body: "Service chuniye",
      buttonText: "Services",
      sections: [{ rows: [{ id: "svc_gst", title: "GST Registration", description: "Naya GSTIN" }] }],
    });
    expect(payload.interactive).toEqual({
      type: "list",
      body: { text: "Service chuniye" },
      action: {
        button: "Services",
        sections: [{ rows: [{ id: "svc_gst", title: "GST Registration", description: "Naya GSTIN" }] }],
      },
    });
  });

  it("rejects more than 10 rows and untitled sections when there are several", () => {
    const rows = Array.from({ length: 11 }, (_, i) => ({ id: `r${i}`, title: `Row ${i}` }));
    expect(() => buildMetaListPayload({ to: TO, body: "x", buttonText: "Go", sections: [{ rows }] })).toThrow(/10 rows/);
    expect(() =>
      buildMetaListPayload({
        to: TO,
        body: "x",
        buttonText: "Go",
        sections: [{ rows: [{ id: "a", title: "A" }] }, { rows: [{ id: "b", title: "B" }] }],
      }),
    ).toThrow(/section needs a title/);
  });
});

describe("buildMetaFlowPayload", () => {
  const base = {
    to: TO,
    body: "Form bhariye",
    flowId: "1616611156369254",
    flowToken: "ft_0123456789abcdef",
    ctaText: "Open form",
  };

  it("builds a navigate Flow message", () => {
    const payload = buildMetaFlowPayload({ ...base, screen: "WELCOME", data: { service: "pan" } });
    expect(payload.interactive.action).toEqual({
      name: "flow",
      parameters: {
        flow_message_version: "3",
        flow_id: "1616611156369254",
        flow_token: "ft_0123456789abcdef",
        flow_cta: "Open form",
        flow_action: "navigate",
        flow_action_payload: { screen: "WELCOME", data: { service: "pan" } },
      },
    });
  });

  it("omits the screen for data_exchange and marks draft mode only when asked", () => {
    const params = buildMetaFlowPayload({ ...base, action: "data_exchange", mode: "draft" }).interactive.action.parameters;
    expect(params).not.toHaveProperty("flow_action_payload");
    expect(params).toMatchObject({ flow_action: "data_exchange", mode: "draft" });
  });

  it("rejects a non-numeric flow id, a short token, and navigate without a screen", () => {
    expect(() => buildMetaFlowPayload({ ...base, flowId: "abc", screen: "S" })).toThrow(/flowId/);
    expect(() => buildMetaFlowPayload({ ...base, flowToken: "short", screen: "S" })).toThrow(/flowToken/);
    expect(() => buildMetaFlowPayload(base)).toThrow(/screen/);
  });
});

describe("parseMetaInboundMessages reply ids", () => {
  function message(m: Record<string, unknown>) {
    return {
      object: "whatsapp_business_account",
      entry: [{ changes: [{ value: { metadata: { phone_number_id: "1" }, messages: [{ id: "w1", from: TO, ...m }] } }] }],
    };
  }

  it("reads button, list and template quick-reply ids", () => {
    const [button] = parseMetaInboundMessages(
      message({ type: "interactive", interactive: { type: "button_reply", button_reply: { id: "b1", title: "Yes" } } }),
    );
    expect(button).toMatchObject({ text: "Yes", replyId: "b1" });

    const [list] = parseMetaInboundMessages(
      message({ type: "interactive", interactive: { type: "list_reply", list_reply: { id: "svc_gst", title: "GST" } } }),
    );
    expect(list).toMatchObject({ text: "GST", replyId: "svc_gst" });

    const [quick] = parseMetaInboundMessages(message({ type: "button", button: { text: "Stop", payload: "STOP_PROMO" } }));
    expect(quick).toMatchObject({ text: "Stop", replyId: "STOP_PROMO" });
  });

  it("has no reply id for plain text", () => {
    const [text] = parseMetaInboundMessages(message({ type: "text", text: { body: "hi" } }));
    expect(text.replyId).toBeNull();
  });
});
