import { describe, expect, it } from "vitest";

import { KAMAL_IDS } from "@/lib/whatsapp/kamal-bot-core";

import {
  BOT_IDS,
  VLE_BOT_SIGNUP_URL,
  decideBotReply,
  detectIntent,
  readBotState,
  type BotInput,
  type BotState,
} from "@/lib/whatsapp/vle-bot-core";

const NOW = new Date("2026-12-11T10:00:00Z");

function input(overrides: Partial<BotInput> = {}): BotInput {
  return {
    type: "text",
    text: "Hi",
    replyId: null,
    profileName: "Ramesh Kumar",
    isNewConversation: true,
    fromAd: false,
    staffRepliedRecently: false,
    optedOut: false,
    isFlowSubmission: false,
    state: null,
    now: NOW,
    ...overrides,
  };
}

function st(step: BotState["step"], unknownCount = 0): BotState {
  return { step, unknownCount, startedAt: "2026-12-11T09:00:00.000Z", updatedAt: "2026-12-11T09:00:00.000Z" };
}

function interactive(decision: ReturnType<typeof decideBotReply>, i = 0) {
  if (decision.action !== "send") throw new Error("expected a reply");
  const m = decision.messages[i];
  if (m.kind !== "interactive") throw new Error("expected interactive");
  // Meta's interactive object, read loosely in assertions.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return m.interactive as Record<string, any>;
}

describe("detectIntent", () => {
  it("maps button and list ids", () => {
    expect(detectIntent(null, BOT_IDS.partner)).toBe("partner");
    expect(detectIntent("anything", BOT_IDS.human)).toBe("human");
    expect(detectIntent(null, BOT_IDS.signup)).toBe("signup");
  });

  it("reads the ad's ice-breaker questions", () => {
    expect(detectIntent("DigiConnect Partner kaise banein?", null)).toBe("partner");
    expect(detectIntent("Aap kaun-kaun si services dete hain?", null)).toBe("services");
    expect(detectIntent("Kya Cyber Cafe aur VLE ke liye services hain?", null)).toBe("services");
    // Prices are for the team.
    expect(detectIntent("Services ki price list kaise milegi?", null)).toBe("human");
  });

  it("reads typed Hinglish and Hindi", () => {
    expect(detectIntent("Namaste", null)).toBe("menu");
    expect(detectIntent("menu", null)).toBe("menu");
    expect(detectIntent("QR software chahiye", null)).toBe("qr");
    expect(detectIntent("पार्टनर कैसे बने", null)).toBe("partner");
    expect(detectIntent("call kijiye", null)).toBe("human");
    expect(detectIntent("Ration card", null)).toBe("services");
    expect(detectIntent("asdfgh", null)).toBeNull();
  });
});

describe("decideBotReply", () => {
  it("greets a new chat with the menu list, by first name", () => {
    const d = decideBotReply(input());
    expect(d.action).toBe("send");
    const msg = interactive(d);
    expect(msg.type).toBe("list");
    expect(msg.body.text.startsWith("Hi Ramesh 👋")).toBe(true);
    expect(msg.body.text).not.toContain("Namaste");
    const rows = msg.action.sections[0].rows.map((r: { id: string }) => r.id);
    expect(rows).toEqual([KAMAL_IDS.start, BOT_IDS.apply, BOT_IDS.status, BOT_IDS.partner, BOT_IDS.services, BOT_IDS.qr, BOT_IDS.human]);
    if (d.action === "send") expect(d.nextState.step).toBe("menu");
  });

  it("keeps every list and button text inside Meta's limits", () => {
    const menu = interactive(decideBotReply(input()));
    expect(menu.action.button.length).toBeLessThanOrEqual(20);
    expect(menu.action.sections[0].title.length).toBeLessThanOrEqual(24);
    for (const row of menu.action.sections[0].rows) {
      expect(row.title.length).toBeLessThanOrEqual(24);
      expect(row.description.length).toBeLessThanOrEqual(72);
    }
    const services = interactive(decideBotReply(input({ replyId: BOT_IDS.services, state: st("menu") })));
    for (const b of services.action.buttons) expect(b.reply.title.length).toBeLessThanOrEqual(20);
    expect(services.body.text.length).toBeLessThanOrEqual(1024);
  });

  it("answers a question in the first message directly", () => {
    const d = decideBotReply(input({ text: "Partner kaise bane?" }));
    const msg = interactive(d);
    expect(msg.type).toBe("cta_url");
    expect(msg.action.parameters.url).toBe(VLE_BOT_SIGNUP_URL);
  });

  it("walks menu → services → signup", () => {
    const services = decideBotReply(input({ type: "interactive", replyId: BOT_IDS.services, state: st("menu") }));
    expect(interactive(services).type).toBe("button");
    const signup = decideBotReply(input({ type: "interactive", replyId: BOT_IDS.signup, state: st("services") }));
    const msg = interactive(signup);
    expect(msg.type).toBe("cta_url");
    expect(msg.action.parameters.display_text).toBe("Signup karein");
    if (signup.action === "send") expect(signup.nextState.startedAt).toBe("2026-12-11T09:00:00.000Z");
  });

  it("hands over to the team when asked, and then stays quiet", () => {
    const d = decideBotReply(input({ replyId: BOT_IDS.human, state: st("menu") }));
    expect(d.action).toBe("send");
    if (d.action === "send") {
      expect(d.handoff).toBe(true);
      expect(d.nextState.step).toBe("handoff");
      expect(d.messages[0].kind).toBe("text");
    }
    expect(decideBotReply(input({ text: "mera naam Ramesh, Mahoba", state: st("handoff") })).action).toBe("none");
    // …unless they ask for the menu again.
    expect(decideBotReply(input({ text: "menu", state: st("handoff") })).action).toBe("send");
  });

  it("shows the menu once for an unclear message, then hands over", () => {
    const first = decideBotReply(input({ text: "asdf", state: st("menu") }));
    expect(first.action).toBe("send");
    if (first.action === "send") {
      expect(first.handoff).toBe(false);
      expect(first.nextState.unknownCount).toBe(1);
    }
    const second = decideBotReply(input({ text: "qwerty", state: st("unknown", 1) }));
    expect(second.action === "send" && second.handoff).toBe(true);
  });

  it("sends the full QR print setup guide, then the signup button", () => {
    const d = decideBotReply(input({ type: "interactive", replyId: BOT_IDS.qr, state: st("menu") }));
    if (d.action !== "send") throw new Error("expected a reply");
    expect(d.messages).toHaveLength(2);
    const guide = d.messages[0];
    if (guide.kind !== "text") throw new Error("expected the guide as text");
    expect(guide.body).toContain("FREE");
    expect(guide.body).toContain("Print counter");
    expect(guide.body).toContain("Start Print Station");
    expect(guide.body).toContain("https://www.rnos.in/dc-partner/print");
    expect(guide.body.length).toBeLessThanOrEqual(4096);
    expect(interactive(d, 1).type).toBe("cta_url");
  });

  it("hands voice notes and photos to the team", () => {
    const d = decideBotReply(input({ type: "audio", text: "[Voice message]", state: st("menu") }));
    expect(d.action === "send" && d.handoff).toBe(true);
  });

  it("stays out of chats a person is handling, and of existing customers' chats", () => {
    expect(decideBotReply(input({ staffRepliedRecently: true })).action).toBe("none");
    expect(decideBotReply(input({ optedOut: true, text: "STOP" })).action).toBe("none");
    expect(decideBotReply(input({ isFlowSubmission: true })).action).toBe("none");
    expect(decideBotReply(input({ type: "reaction", text: "[Reaction: 👍]" })).action).toBe("none");
    // An existing customer writing mid-conversation: no bot.
    expect(decideBotReply(input({ isNewConversation: false, text: "kal aata hoon" })).action).toBe("none");
    expect(decideBotReply(input({ isNewConversation: false, type: "image", text: "[Image]" })).action).toBe("none");
  });

  it("starts for an ad chat or a greeting even on an old number", () => {
    expect(decideBotReply(input({ isNewConversation: false, fromAd: true, text: "[Ad se chat shuru]" })).action).toBe("send");
    expect(decideBotReply(input({ isNewConversation: false, text: "hello" })).action).toBe("send");
    expect(decideBotReply(input({ isNewConversation: false, type: "request_welcome", text: null })).action).toBe("send");
  });

  it("never echoes an odd profile name", () => {
    const msg = interactive(decideBotReply(input({ profileName: "https://spam.example" })));
    expect(msg.body.text.startsWith("Hi 👋")).toBe(true);
  });
});

describe("readBotState", () => {
  it("reads a stored state and rejects junk", () => {
    expect(readBotState({ vle_bot: st("partner") })?.step).toBe("partner");
    expect(readBotState({ vle_bot: { step: "nope" } })).toBeNull();
    expect(readBotState(null)).toBeNull();
    expect(readBotState({})).toBeNull();
  });
});

describe("isBareLink", () => {
  it("is true for a pasted link and false for words", async () => {
    const { isBareLink } = await import("./vle-bot-core");
    expect(isBareLink("https://digiconnectdukanfaizalam.vercel.app/services/itr-filing")).toBe(true);
    expect(isBareLink("  https://a.example/x https://b.example/y ")).toBe(true);
    expect(isBareLink("Ye link dekhiye https://a.example")).toBe(false);
    expect(isBareLink("")).toBe(false);
  });
});

describe("the MSME offer", () => {
  const catalog = [{ slug: "msme-certificate", title: "MSME Certificate" }, { slug: "pan-card", title: "PAN Card" }];
  const send = (d: ReturnType<typeof decideBotReply>) => {
    if (d.action !== "send") throw new Error(`expected send, got ${d.reason}`);
    return d;
  };

  it("an MSME ad chat gets the offer maths, then the name question", () => {
    const d = send(decideBotReply(input({ text: "Hi", fromAd: true, adText: "MSME FREE 100% cashback", catalog })));
    const body = d.messages.map((m) => (m.kind === "text" ? m.body : "")).join("\n");
    expect(body).toMatch(/₹250/);
    expect(body).toMatch(/wallet/i);
    expect(d.nextState.step).toBe("apply_name");
    expect(d.nextState.journey?.slug).toBe("msme-certificate");
  });

  it("'udyam registration karwana hai' starts it in an old chat, even a handed-off one", () => {
    const d = send(decideBotReply(input({ text: "udyam registration karwana hai", catalog, state: { step: "handoff", unknownCount: 0, startedAt: "", updatedAt: "" } })));
    expect(d.nextState.journey?.slug).toBe("msme-certificate");
  });

  it("after the name, the personal link is created", () => {
    const first = send(decideBotReply(input({ text: "msme", isNewConversation: true, catalog })));
    const d = send(decideBotReply(input({ text: "Ramesh Kumar", catalog, state: first.nextState })));
    expect(d.effects?.createJourney?.slug).toBe("msme-certificate");
  });

  it("stays quiet while staff talk", () => {
    expect(decideBotReply(input({ text: "msme", catalog, staffRepliedRecently: true })).action).toBe("none");
  });
});
