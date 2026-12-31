import { describe, expect, it } from "vitest";

import {
  applyBrainTurn,
  brainSystemPrompt,
  isBrainEnabledFor,
  readBrainState,
  readBrainTurn,
  type BrainTurn,
} from "./brain-core";

const CATALOG = [
  { slug: "msme-certificate", title: "MSME Certificate" },
  { slug: "itr-filing", title: "ITR Filing" },
];
const NOW = new Date("2026-12-31T10:00:00+05:30");

const turn = (over: Partial<BrainTurn> = {}): BrainTurn => ({
  reply: "Ji 😊",
  customerName: null,
  applySlug: null,
  wantsStatus: false,
  wantsTeam: false,
  teamNote: null,
  startKamal: false,
  ...over,
});

describe("brain: who gets it", () => {
  it("is off by default, on for listed numbers or all", () => {
    expect(isBrainEnabledFor("919876543210", {})).toBe(false);
    expect(isBrainEnabledFor("919876543210", { WHATSAPP_BRAIN: "off" })).toBe(false);
    expect(isBrainEnabledFor("919876543210", { WHATSAPP_BRAIN: "9876543210, 9000000000" })).toBe(true);
    expect(isBrainEnabledFor("919111111111", { WHATSAPP_BRAIN: "9876543210" })).toBe(false);
    expect(isBrainEnabledFor("919111111111", { WHATSAPP_BRAIN: "all" })).toBe(true);
  });
});

describe("brain: reading the model", () => {
  it("drops links, OTP asks, unknown slugs and sentence 'names'", () => {
    expect(readBrainTurn({ reply: "Ye lo https://x.y" }, CATALOG)).toBeNull();
    expect(readBrainTurn({ reply: "Apna OTP bhej dijiye" }, CATALOG)).toBeNull();
    const t = readBrainTurn({ reply: "Ji", applySlug: "nope", customerName: "Msme banwana hai yaar" }, CATALOG);
    expect(t?.applySlug).toBeNull();
    expect(t?.customerName).toBeNull();
    expect(readBrainTurn({ reply: "Ji", customerName: "faiz alam" }, CATALOG)?.customerName).toBe("Faiz Alam");
  });

  it("reads its memory from conversation metadata", () => {
    expect(readBrainState({ brain: { name: "Faiz", pendingSlug: "msme-certificate", updatedAt: "x" } })).toEqual({
      name: "Faiz",
      pendingSlug: "msme-certificate",
      updatedAt: "x",
    });
    expect(readBrainState({})).toBeNull();
  });
});

describe("brain: deciding the next step", () => {
  it("wants MSME but no name yet: asks, remembers the service, no link", () => {
    const d = applyBrainTurn({ ai: turn({ applySlug: "msme-certificate" }), state: null, catalog: CATALOG, text: "msme banwana hai", now: NOW });
    expect(d.effects.createJourney).toBeUndefined();
    expect(d.state.pendingSlug).toBe("msme-certificate");
    expect(d.intent).toBe("brain:ask_name");
  });

  it("gives the name next: link for the remembered service, with that name", () => {
    const state = { pendingSlug: "msme-certificate", updatedAt: "" };
    const d = applyBrainTurn({ ai: turn({ customerName: "Faiz Alam" }), state, catalog: CATALOG, text: "Faiz Alam", now: NOW });
    expect(d.effects.createJourney).toEqual({ slug: "msme-certificate", title: "MSME Certificate", name: "Faiz Alam", lang: "hinglish" });
    expect(d.state).toMatchObject({ name: "Faiz Alam", pendingSlug: undefined });
  });

  it("name already known: a second service gets its link at once", () => {
    const d = applyBrainTurn({ ai: turn({ applySlug: "itr-filing" }), state: { name: "Faiz Alam", updatedAt: "" }, catalog: CATALOG, text: "ITR bhi", now: NOW });
    expect(d.effects.createJourney?.slug).toBe("itr-filing");
    expect(d.effects.createJourney?.name).toBe("Faiz Alam");
  });

  it("status, team and KAMAL become work for the code", () => {
    expect(applyBrainTurn({ ai: turn({ wantsStatus: true }), state: null, catalog: CATALOG, text: "status?", now: NOW }).effects.lookupStatus).toEqual({ lang: "hinglish" });
    expect(applyBrainTurn({ ai: turn({ wantsTeam: true, teamNote: "call chahiye" }), state: null, catalog: CATALOG, text: "call karo", now: NOW }).notifyTeam).toBe("call chahiye");
    expect(applyBrainTurn({ ai: turn({ startKamal: true }), state: null, catalog: CATALOG, text: "कमल फॉर्म", now: NOW }).startKamal).toBe(true);
  });

  it("the prompt carries the memory", () => {
    const p = brainSystemPrompt({ services: "", profileName: null, state: { name: "Faiz", pendingSlug: "msme-certificate", updatedAt: "" }, catalog: CATALOG, now: NOW });
    expect(p).toMatch(/Customer name: Faiz/);
    expect(p).toMatch(/Waiting to apply for: MSME Certificate/);
    expect(p).toMatch(/ONLY ASSISTANT/);
  });
});
