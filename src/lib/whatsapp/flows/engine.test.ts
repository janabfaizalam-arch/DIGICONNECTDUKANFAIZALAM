import { describe, expect, it } from "vitest";

import { definitionFromRow } from "@/lib/whatsapp/flows/definition";
import { handleFlowRequest, type FlowEngineDeps, type FlowSession, type FlowSessionPatch } from "@/lib/whatsapp/flows/engine";
import { FLOW_TOKEN, sampleDefinitionRow } from "@/test/flow-fixtures";

function setup(sessionOverrides: Partial<FlowSession> = {}) {
  const session: FlowSession = {
    id: "s1",
    flowToken: FLOW_TOKEN,
    definitionId: "11111111-1111-4111-8111-111111111111",
    conversationId: null,
    status: "sent",
    currentScreen: null,
    answers: {},
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    ...sessionOverrides,
  };
  const saved: FlowSessionPatch[] = [];
  const deps: FlowEngineDeps = {
    loadSession: async (token) => (token === session.flowToken ? { ...session } : null),
    loadDefinition: async () => definitionFromRow(sampleDefinitionRow()),
    saveSession: async (_id, patch) => {
      saved.push(patch);
      Object.assign(session, patch);
    },
  };
  return { session, saved, deps };
}

const req = (action: string, extra: Record<string, unknown> = {}) => ({ version: "3.0", action, flow_token: FLOW_TOKEN, ...extra });

describe("Flow engine", () => {
  it("answers the health check and acknowledges client errors", async () => {
    const { deps } = setup();
    expect(await handleFlowRequest({ version: "3.0", action: "ping" }, deps)).toMatchObject({
      kind: "respond",
      response: { data: { status: "active" } },
    });
    expect(await handleFlowRequest(req("data_exchange", { data: { error: "INVALID_SCREEN", error_message: "x" } }), deps)).toMatchObject({
      kind: "respond",
      response: { data: { acknowledged: true } },
    });
  });

  it("opens the first screen on INIT with its options", async () => {
    const { deps, session } = setup();
    const result = await handleFlowRequest(req("INIT"), deps);
    expect(result).toMatchObject({ kind: "respond", event: "init", response: { screen: "DETAILS" } });
    if (result.kind === "respond") {
      expect((result.response.data as Record<string, unknown>).applicant_type_options).toEqual([
        { id: "self", title: "Khud ke liye" },
        { id: "other", title: "Kisi aur ke liye" },
      ]);
    }
    expect(session.status).toBe("in_progress");
  });

  it("keeps the customer on the screen with messages when answers are wrong", async () => {
    const { deps, saved } = setup({ status: "in_progress" });
    const result = await handleFlowRequest(req("data_exchange", { screen: "DETAILS", data: { full_name: "R", mobile: "1" } }), deps);
    expect(result).toMatchObject({ kind: "respond", event: "validation_error", response: { screen: "DETAILS" } });
    if (result.kind === "respond") {
      const data = result.response.data as Record<string, unknown>;
      expect(data.error_message).toBeTruthy();
      expect(Object.keys(data.error_messages as object).sort()).toEqual(["applicant_type", "mobile"]);
    }
    expect(saved).toHaveLength(0);
  });

  it("walks the branch, keeps answers, masks Aadhaar and completes with only the token", async () => {
    const { deps, session } = setup({ status: "in_progress" });
    const step1 = await handleFlowRequest(
      req("data_exchange", { screen: "DETAILS", data: { full_name: "Riya", mobile: "9876543210", applicant_type: "other" } }),
      deps,
    );
    expect(step1).toMatchObject({ response: { screen: "OTHER_PERSON" } });

    const step2 = await handleFlowRequest(req("data_exchange", { screen: "OTHER_PERSON", data: { other_name: "Amit" } }), deps);
    expect(step2).toMatchObject({ response: { screen: "ADDRESS" } });
    if (step2.kind === "respond") {
      // review screen gets the answers so far
      expect((step2.response.data as Record<string, unknown>).answers).toMatchObject({ full_name: "Riya", other_name: "Amit" });
    }

    const done = await handleFlowRequest(
      req("data_exchange", { screen: "ADDRESS", data: { city: "Patna", pincode: "800001", aadhaar_number: "123456789012" } }),
      deps,
    );
    expect(done).toEqual({
      kind: "respond",
      event: "complete",
      response: { screen: "SUCCESS", data: { extension_message_response: { params: { flow_token: FLOW_TOKEN } } } },
    });
    expect(session.status).toBe("completed");
    expect(session.answers).toMatchObject({ full_name: "Riya", other_name: "Amit", city: "Patna", aadhaar_number: "XXXXXXXX9012" });
  });

  it("re-opens the requested screen on BACK", async () => {
    const { deps } = setup({ status: "in_progress", currentScreen: "ADDRESS" });
    expect(await handleFlowRequest(req("BACK", { screen: "DETAILS" }), deps)).toMatchObject({ response: { screen: "DETAILS" } });
    const fresh = setup({ status: "in_progress", currentScreen: "ADDRESS" });
    expect(await handleFlowRequest(req("BACK"), fresh.deps)).toMatchObject({ response: { screen: "ADDRESS" } });
  });

  it.each([
    ["unknown token", {}, { flow_token: "b".repeat(40) }, "unknown"],
    ["malformed token", {}, { flow_token: "short" }, "malformed"],
    ["used token", { status: "completed" as const }, {}, "completed"],
    ["expired token", { expiresAt: new Date(Date.now() - 1000).toISOString() }, {}, "expired"],
  ])("rejects a %s with 427", async (_n, sessionOverrides, reqOverrides, reason) => {
    const { deps } = setup(sessionOverrides);
    expect(await handleFlowRequest(req("INIT", reqOverrides), deps)).toEqual({ kind: "invalid_token", reason });
  });

  it("marks an expired session expired", async () => {
    const { deps, session } = setup({ expiresAt: new Date(Date.now() - 1000).toISOString() });
    await handleFlowRequest(req("INIT"), deps);
    expect(session.status).toBe("expired");
  });

  it("refuses unknown actions and screens", async () => {
    const { deps } = setup({ status: "in_progress" });
    expect(await handleFlowRequest(req("DELETE"), deps)).toEqual({ kind: "bad_request", reason: "unknown_action" });
    expect(await handleFlowRequest(req("data_exchange", { screen: "NOPE", data: {} }), deps)).toEqual({
      kind: "bad_request",
      reason: "unknown_screen",
    });
  });
});
