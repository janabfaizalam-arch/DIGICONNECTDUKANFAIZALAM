import { describe, expect, it } from "vitest";

import {
  createJourneyToken,
  detectJourneyLang,
  hashJourneyToken,
  isWellFormedJourneyToken,
  journeyLinkMessage,
  journeyLinkUrl,
  matchCatalogService,
  parseCustomerName,
  serviceIdFor,
  slugFromServiceId,
  statusMessage,
} from "@/lib/whatsapp/journey-core";
import { BOT_IDS, decideBotReply, detectIntent, readBotState, type BotInput, type BotState } from "@/lib/whatsapp/vle-bot-core";

const CATALOG = [
  { slug: "driving-licence", title: "Driving Licence" },
  { slug: "voter-card", title: "Voter Card" },
  { slug: "passport", title: "Passport" },
  { slug: "itr-filing", title: "ITR Filing" },
  { slug: "mudra-loan", title: "Mudra Loan" },
];

const NOW = new Date("2026-12-13T10:00:00Z");

function input(overrides: Partial<BotInput> = {}): BotInput {
  return {
    type: "text",
    text: "Hi",
    replyId: null,
    profileName: "Ramesh Kumar",
    isNewConversation: false,
    fromAd: false,
    staffRepliedRecently: false,
    optedOut: false,
    isFlowSubmission: false,
    state: null,
    now: NOW,
    catalog: CATALOG,
    ...overrides,
  };
}

function st(step: BotState["step"], extra: Partial<BotState> = {}): BotState {
  return { step, unknownCount: 0, startedAt: "2026-12-13T09:00:00.000Z", updatedAt: "2026-12-13T09:00:00.000Z", ...extra };
}

describe("journey token", () => {
  it("is unguessable, URL-safe and stored only as a hash", () => {
    const a = createJourneyToken();
    const b = createJourneyToken();
    expect(a).not.toBe(b);
    expect(isWellFormedJourneyToken(a)).toBe(true);
    expect(hashJourneyToken(a)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashJourneyToken(a)).not.toContain(a);
    expect(journeyLinkUrl("https://www.rnos.in/", a)).toBe(`https://www.rnos.in/w/${a}`);
  });

  it("rejects malformed tokens", () => {
    expect(isWellFormedJourneyToken("short")).toBe(false);
    expect(isWellFormedJourneyToken(`${"a".repeat(42)}/`)).toBe(false);
    expect(isWellFormedJourneyToken(null)).toBe(false);
  });
});

describe("language, services and names", () => {
  it("detects Hindi, English and keeps Hinglish", () => {
    expect(detectJourneyLang("मुझे पासपोर्ट बनवाना है", null)).toBe("hi");
    expect(detectJourneyLang("I want to apply for a passport", null)).toBe("en");
    expect(detectJourneyLang("passport banwana hai", null)).toBe("hinglish");
    expect(detectJourneyLang("Ramesh", "hi")).toBe("hi");
  });

  it("matches typed service names against the live catalog only", () => {
    expect(matchCatalogService("DL banwana hai", CATALOG)?.slug).toBe("driving-licence");
    expect(matchCatalogService("वोटर कार्ड", CATALOG)?.slug).toBe("voter-card");
    expect(matchCatalogService("income tax return", CATALOG)?.slug).toBe("itr-filing");
    expect(matchCatalogService("GST registration", CATALOG)).toBeNull(); // not in this catalog
    expect(matchCatalogService("kuch bhi", CATALOG)).toBeNull();
    expect(matchCatalogService("kamal yojana", CATALOG)).toBeNull(); // taken off the portal
  });

  it("round-trips list row ids", () => {
    expect(slugFromServiceId(serviceIdFor("voter-card"))).toBe("voter-card");
    expect(slugFromServiceId("vb_svc:../../x")).toBeNull();
  });

  it("parses a name and refuses junk", () => {
    expect(parseCustomerName("mera naam ramesh kumar hai")).toBe("Ramesh Kumar");
    expect(parseCustomerName("सुनीता देवी")).toBe("सुनीता देवी");
    expect(parseCustomerName("12345")).toBeNull();
    expect(parseCustomerName("menu")).toBeNull();
    expect(parseCustomerName("https://x.y")).toBeNull();
    expect(parseCustomerName("Faiz")).toBe("Faiz");
    expect(parseCustomerName("Mohd Faiz Alam")).toBe("Mohd Faiz Alam");
    expect(parseCustomerName("Msme banwana hai yaar")).toBeNull();
    expect(parseCustomerName("Kia")).toBeNull();
    expect(parseCustomerName("udyam certificate chahiye")).toBeNull();
  });
});

describe("bot: customer application journey", () => {
  it("menu tap → service list → name → link effect", () => {
    const list = decideBotReply(input({ replyId: BOT_IDS.apply, text: "Service ke liye apply", state: st("menu") }));
    expect(list.action).toBe("send");
    if (list.action !== "send") return;
    expect(list.nextState.step).toBe("apply_service");
    const m = list.messages[0];
    expect(m.kind).toBe("interactive");
    if (m.kind === "interactive") {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rows = (m.interactive as any).action.sections[0].rows;
      expect(rows.length).toBeLessThanOrEqual(10);
      for (const r of rows) expect(r.title.length).toBeLessThanOrEqual(24);
    }

    const name = decideBotReply(input({ replyId: serviceIdFor("passport"), text: "Passport", state: list.nextState }));
    expect(name.action === "send" && name.nextState.step).toBe("apply_name");
    if (name.action !== "send") return;
    expect(name.nextState.journey).toEqual({ slug: "passport", title: "Passport" });

    const link = decideBotReply(input({ text: "Ramesh Kumar", state: name.nextState }));
    expect(link.action).toBe("send");
    if (link.action !== "send") return;
    expect(link.nextState.step).toBe("apply_link");
    expect(link.effects?.createJourney).toEqual({ slug: "passport", title: "Passport", name: "Ramesh Kumar", lang: "hinglish" });
  });

  it("jumps straight to the name when the first message names the service", () => {
    const d = decideBotReply(input({ isNewConversation: true, text: "Mujhe driving licence banwana hai" }));
    expect(d.action === "send" && d.nextState.step).toBe("apply_name");
    if (d.action === "send") expect(d.nextState.journey?.slug).toBe("driving-licence");
  });

  it("answers in Hindi when the customer writes Hindi", () => {
    const d = decideBotReply(input({ isNewConversation: true, text: "मुझे वोटर कार्ड के लिए आवेदन करना है" }));
    expect(d.action).toBe("send");
    if (d.action !== "send") return;
    expect(d.nextState.lang).toBe("hi");
    expect(d.messages[0].kind === "text" && d.messages[0].body).toContain("पूरा नाम");
  });

  it("asks for the name again once, then falls back to the profile name", () => {
    const state = st("apply_name", { journey: { slug: "passport", title: "Passport" } });
    const retry = decideBotReply(input({ text: "123", state }));
    expect(retry.action === "send" && retry.nextState.unknownCount).toBe(1);
    if (retry.action !== "send") return;
    const fallback = decideBotReply(input({ text: "???", state: retry.nextState }));
    expect(fallback.action === "send" && fallback.effects?.createJourney?.name).toBe("Ramesh Kumar");
  });

  it("hands an unlisted service to the team", () => {
    const d = decideBotReply(input({ replyId: "vb_svc_other", text: "Koi aur service", state: st("apply_service") }));
    expect(d.action === "send" && d.handoff).toBe(true);
  });

  it("lets a different choice interrupt the journey", () => {
    const d = decideBotReply(input({ text: "team se baat karni hai", state: st("apply_name", { journey: { slug: "passport", title: "Passport" } }) }));
    expect(d.action === "send" && d.handoff).toBe(true);
  });

  it("resends a fresh link on request", () => {
    const state = st("apply_link", { journey: { slug: "passport", title: "Passport", name: "Ramesh Kumar" } });
    const d = decideBotReply(input({ text: "link dobara bhejo", state }));
    expect(d.action === "send" && d.effects?.createJourney?.slug).toBe("passport");
  });

  it("answers status questions, even after a handoff", () => {
    expect(detectIntent("meri application ka status", null)).toBe("status");
    const d = decideBotReply(input({ text: "status", state: st("handoff") }));
    expect(d.action === "send" && d.effects?.lookupStatus).toEqual({ lang: "hinglish" });
  });

  it("keeps partner questions on the partner path", () => {
    expect(detectIntent("Mujhe partner id chahiye", null)).toBe("partner");
    expect(detectIntent("PAN card banwana hai", null)).toBe("apply");
  });

  it("stores and reads the journey state", () => {
    const state = readBotState({ vle_bot: st("apply_name", { lang: "en", journey: { slug: "passport", title: "Passport" } }) });
    expect(state?.lang).toBe("en");
    expect(state?.journey?.slug).toBe("passport");
  });
});

describe("messages", () => {
  it("builds the link button inside Meta's limits", () => {
    for (const lang of ["hinglish", "hi", "en"] as const) {
      const m = journeyLinkMessage({ lang, name: "Ramesh Kumar", serviceTitle: "Passport", url: "https://www.rnos.in/w/x" });
      expect(m.kind).toBe("interactive");
      if (m.kind !== "interactive") continue;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const i = m.interactive as any;
      expect(i.action.parameters.display_text.length).toBeLessThanOrEqual(20);
      expect(i.body.text.length).toBeLessThanOrEqual(1024);
      expect(i.footer.text.length).toBeLessThanOrEqual(60);
    }
  });

  it("lists statuses, or says there are none", () => {
    const none = statusMessage({ lang: "en", applications: [], trackUrl: "https://x/track" });
    expect(none.kind === "text" && none.body).toContain("couldn't find");
    const some = statusMessage({
      lang: "hinglish",
      applications: [{ code: "DC-1", serviceName: "Passport", status: "under_review", paymentStatus: "verified" }],
      trackUrl: "https://x/track",
    });
    expect(some.kind === "text" && some.body).toContain("Jaanch mein");
  });
});
