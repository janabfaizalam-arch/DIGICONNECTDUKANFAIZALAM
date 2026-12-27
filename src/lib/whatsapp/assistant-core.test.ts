import { describe, expect, it } from "vitest";

import {
  applyAssistantTurn,
  assistantSystemPrompt,
  readAssistantTurn,
  serviceFacts,
  shouldAskAssistant,
  type AssistantTurn,
} from "@/lib/whatsapp/assistant-core";
import { decideBotReply, type BotInput, type BotState } from "@/lib/whatsapp/vle-bot-core";

const NOW = new Date("2026-12-27T10:00:00+05:30");
const CATALOG = [
  { slug: "pan-card", title: "PAN Card" },
  { slug: "voter-id", title: "Voter ID" },
];
const handoff: BotState = { step: "handoff", unknownCount: 0, startedAt: NOW.toISOString(), updatedAt: NOW.toISOString() };

function input(over: Partial<BotInput> = {}): BotInput {
  return {
    type: "text", text: null, replyId: null, profileName: "Bharti", isNewConversation: false, fromAd: false,
    staffRepliedRecently: false, optedOut: false, isFlowSubmission: false, state: null, now: NOW, catalog: CATALOG, ...over,
  };
}
const ai = (over: Partial<AssistantTurn> = {}): AssistantTurn => ({
  reply: "Ji bilkul 😊", applySlug: null, wantsStatus: false, wantsTeam: false, teamNote: null, wantsMenu: false, ...over,
});
const ask = (over: Partial<BotInput>) => {
  const i = input(over);
  return shouldAskAssistant(i, decideBotReply(i));
};

describe("when the assistant answers", () => {
  it("answers a question in a chat handed to the team that nobody answered", () => {
    expect(ask({ text: "Pan ka charge kya hai", state: handoff })).toBe(true);
  });

  it("answers an old chat the bot never joined", () => {
    expect(ask({ text: "Otp ki jarurat toh hai?" })).toBe(true);
  });

  it("stays out while the team is talking, for opt-outs, buttons and media", () => {
    expect(ask({ text: "Pan ka charge kya hai", state: handoff, staffRepliedRecently: true })).toBe(false);
    expect(ask({ text: "stop", optedOut: true })).toBe(false);
    expect(ask({ type: "interactive", text: "PAN Card", replyId: "svc_pan-card" })).toBe(false);
    expect(ask({ type: "image", text: null, state: handoff })).toBe(false);
  });

  it("leaves clear menu answers to the rules", () => {
    expect(ask({ text: "menu" })).toBe(false);
    expect(ask({ text: "Hi", isNewConversation: true })).toBe(false);
  });
});

describe("reading the assistant", () => {
  it("rejects links and OTP asks, and unknown slugs", () => {
    expect(readAssistantTurn({ ...ai(), reply: "Yahan jaiye https://x.example" }, CATALOG)).toBeNull();
    expect(readAssistantTurn({ ...ai(), reply: "Apna OTP yahan bhej dijiye" }, CATALOG)).toBeNull();
    expect(readAssistantTurn({ ...ai(), applySlug: "moon-visa" }, CATALOG)?.applySlug).toBeNull();
    expect(readAssistantTurn({ ...ai(), applySlug: "pan-card" }, CATALOG)?.applySlug).toBe("pan-card");
  });
});

describe("applying the assistant turn", () => {
  it("sends the reply and the apply link for a clear request", () => {
    const i = input({ text: "pan card banwana hai" });
    const d = applyAssistantTurn(i, decideBotReply(i), ai({ applySlug: "pan-card" }), CATALOG);
    if (d.action !== "send") throw new Error("expected send");
    expect(d.messages[0]).toEqual({ kind: "text", body: "Ji bilkul 😊" });
    expect(d.effects?.createJourney?.slug).toBe("pan-card");
  });

  it("looks up the status when asked", () => {
    const i = input({ text: "mera form ka kya hua" });
    const d = applyAssistantTurn(i, decideBotReply(i), ai({ wantsStatus: true }), CATALOG);
    if (d.action !== "send") throw new Error("expected send");
    expect(d.effects?.lookupStatus).toBeTruthy();
  });

  it("tells the team once, and keeps a handed-off chat handed off", () => {
    const fresh = input({ text: "call karo" });
    const d1 = applyAssistantTurn(fresh, decideBotReply(fresh), ai({ wantsTeam: true }), CATALOG);
    if (d1.action !== "send") throw new Error("expected send");
    expect(d1.handoff).toBe(true);
    expect(d1.nextState.step).toBe("handoff");
    const again = input({ text: "call karo na", state: handoff });
    const d2 = applyAssistantTurn(again, decideBotReply(again), ai({ wantsTeam: true }), CATALOG);
    if (d2.action !== "send") throw new Error("expected send");
    expect(d2.handoff).toBe(false);
  });
});

describe("the prompt", () => {
  it("carries the live services and the owner voice", () => {
    const services = serviceFacts([{ slug: "pan-card", title: "PAN Card", price: "₹199", documents: ["Aadhaar", "Photo"] }]);
    const p = assistantSystemPrompt({ services, profileName: "Bharti", handedOff: true, now: NOW });
    expect(p).toMatch(/PAN Card \[pan-card\] \| fee: ₹199/);
    expect(p).toMatch(/owner/);
    expect(p).toMatch(/hasn't replied yet/);
  });
});
