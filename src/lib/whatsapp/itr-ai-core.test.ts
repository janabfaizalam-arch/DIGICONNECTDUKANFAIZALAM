import { describe, expect, it } from "vitest";

import {
  applyItrAiTurn,
  decideItrReply,
  itrAiSystemPrompt,
  readItrAiTurn,
  shouldAskItrAi,
  type ItrAiTurn,
  type ItrInput,
  type ItrState,
} from "./itr-bot-core";

const NOW = new Date("2026-12-26T10:00:00+05:30");

const state = (over: Partial<ItrState> = {}): ItrState => ({
  step: "name", retries: 0, lang: "hinglish", data: {}, startedAt: NOW.toISOString(), updatedAt: NOW.toISOString(), ...over,
});
const input = (over: Partial<ItrInput> = {}): ItrInput => ({
  type: "text", text: null, replyId: null, profileName: null, staffRepliedRecently: false, optedOut: false, state: state(), now: NOW, ...over,
});
const ai = (over: Partial<ItrAiTurn> = {}): ItrAiTurn => ({
  reply: "Bilkul ji 😊", name: null, income: null, hasPan: null, wantsCall: false, needsTeam: false,
  teamNote: null, otherService: false, notInterested: false, hindiScript: false, ...over,
});
const ask = (over: Partial<ItrInput>) => {
  const i = input(over);
  return shouldAskItrAi(i, decideItrReply(i));
};

describe("when the AI answers", () => {
  it("takes questions and sentences, in any language", () => {
    expect(ask({ text: "mera naam Suresh hai aur main teacher hoon, kitna lagega?" })).toBe(true);
    expect(ask({ text: "मला ITR भरायचा आहे, काय कागदपत्रे लागतील?" })).toBe(true);
    expect(ask({ text: "bhai tum log fraud to nahi ho na 😂" })).toBe(true);
  });

  it("leaves clean short answers, buttons and greetings to the rules", () => {
    expect(ask({ text: "Ramesh Kumar" })).toBe(false);
    expect(ask({ text: "Hi" })).toBe(false);
    expect(ask({ text: "menu" })).toBe(false);
    expect(ask({ type: "interactive", text: "Naukri / Salary", replyId: "itr_inc_salary" })).toBe(false);
    expect(ask({ text: "kya kya chahiye?", staffRepliedRecently: true })).toBe(false);
  });

  it("answers after the link too, but not a chat that never started", () => {
    expect(ask({ text: "payment kaise karu samajh nahi aa raha", state: state({ step: "done", data: { name: "A B", income: "salary", hasPan: true } }) })).toBe(true);
    expect(ask({ text: "itr ke baare mein batao", state: null })).toBe(false);
  });
});

describe("reading the AI", () => {
  it("rejects replies with links or OTP asks, and empty ones", () => {
    expect(readItrAiTurn({ ...ai(), reply: "Yahan bhariye https://evil.example" })).toBeNull();
    expect(readItrAiTurn({ ...ai(), reply: "Apna OTP yahan bhej dijiye" })).toBeNull();
    expect(readItrAiTurn({ ...ai(), reply: "" })).toBeNull();
    expect(readItrAiTurn("nope")).toBeNull();
  });

  it("drops unknown income values", () => {
    expect(readItrAiTurn({ ...ai(), income: "lottery" })?.income).toBeNull();
  });
});

describe("applying the AI turn", () => {
  it("keeps the reply and asks the next missing thing with buttons", () => {
    const d = applyItrAiTurn(input({ text: "Suresh Yadav, teacher hoon" }), ai({ name: "Suresh Yadav", income: "salary" }));
    if (d.action !== "send") throw new Error("expected send");
    expect(d.messages[0]).toEqual({ kind: "text", body: "Bilkul ji 😊" });
    expect(d.nextState.step).toBe("pan");
    expect(d.nextState.data).toMatchObject({ name: "Suresh Yadav", income: "salary" });
  });

  it("sends the link once name, income and PAN are known", () => {
    const d = applyItrAiTurn(input({ text: "haan pan hai, pension aati hai", state: state({ data: { name: "Ram Lal" } }) }), ai({ income: "pension", hasPan: true }));
    if (d.action !== "send") throw new Error("expected send");
    expect(d.sendApplyLink).toBe(true);
    expect(d.nextState.step).toBe("done");
  });

  it("tells the team about a call request and about no PAN", () => {
    const call = applyItrAiTurn(input({ text: "mujhe call karo" }), ai({ wantsCall: true }));
    if (call.action !== "send") throw new Error("expected send");
    expect(call.notify).toBe("ITR: call chahiye");
    const noPan = applyItrAiTurn(input({ text: "pan nahi hai", state: state({ step: "pan", data: { name: "A B", income: "salary" } }) }), ai({ hasPan: false }));
    if (noPan.action !== "send") throw new Error("expected send");
    expect(noPan.nextState.step).toBe("stopped");
    expect(noPan.notify).toMatch(/PAN/);
  });

  it("hands another service to the general menu", () => {
    expect(applyItrAiTurn(input({ text: "driving licence banwana hai" }), ai({ otherService: true })).action).toBe("none");
  });

  it("does not take a shop name as the customer's name", () => {
    const d = applyItrAiTurn(input({ text: "Pan card nahi hai" }), ai({ name: "Pan Card" }));
    if (d.action !== "send") throw new Error("expected send");
    expect(d.nextState.data.name).toBeUndefined();
    expect(d.nextState.step).toBe("name");
  });
});

describe("the prompt", () => {
  it("carries the offer while it is on, and the waiting question", () => {
    expect(itrAiSystemPrompt(state({ step: "income" }), NOW)).toMatch(/₹75/);
    expect(itrAiSystemPrompt(state({ step: "income" }), NOW)).toMatch(/where their income comes from/);
    expect(itrAiSystemPrompt(state(), new Date("2027-01-02T10:00:00+05:30"))).not.toMatch(/for \*₹75\*/);
  });
});

describe("after the team has the chat", () => {
  it("lets the AI answer a question about another service", () => {
    const stopped = state({ step: "stopped", data: { name: "Faiz" } });
    expect(ask({ text: "pan card kitne din mein banjayega", state: stopped })).toBe(true);
  });
});
