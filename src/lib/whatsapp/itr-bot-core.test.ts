import { describe, expect, it } from "vitest";

import {
  ITR_IDS,
  decideItrReply,
  isItrTrigger,
  itrFaq,
  readItrState,
  shouldAskItrAi,
  type ItrDecision,
  type ItrInput,
  type ItrState,
} from "./itr-bot-core";

const NOW = new Date("2026-12-24T10:00:00+05:30");
const AFTER = new Date("2027-01-02T10:00:00+05:30");

const input = (over: Partial<ItrInput> = {}): ItrInput => ({
  type: "text",
  text: null,
  replyId: null,
  profileName: null,
  staffRepliedRecently: false,
  optedOut: false,
  state: null,
  now: NOW,
  ...over,
});

function sent(d: ItrDecision) {
  if (d.action !== "send") throw new Error(`expected send, got ${d.reason}`);
  return d;
}
const bodies = (d: ItrDecision) =>
  sent(d)
    .messages.map((m) => (m.kind === "text" ? m.body : m.preview))
    .join("\n");

/** Walk the chat from the ad: each answer goes in with the last state. */
function walk(answers: Array<Partial<ItrInput>>, start: Partial<ItrInput> = { text: "ITR file karna hai" }) {
  let d = sent(decideItrReply(input(start)));
  for (const a of answers) d = sent(decideItrReply(input({ ...a, state: d.nextState })));
  return d;
}

describe("starting", () => {
  it("starts on ITR words in Hindi, Hinglish and English", () => {
    for (const t of ["ITR", "itr bharna hai", "income tax return", "आयकर रिटर्न", "आईटीआर भरवाना है", "Income Tax file karwana"]) {
      expect(isItrTrigger(t, null), t).toBe(true);
    }
    expect(isItrTrigger("Kamal yojana", null)).toBe(false);
  });

  it("starts from the ITR ad's ready-made hello, warmly and with the offer", () => {
    const d = decideItrReply(input({ text: "Hello! Can I get more info on this?", adText: "ITR sirf ₹75 – 31 Dec tak" }));
    const text = bodies(d);
    expect(text).toMatch(/chinta mat kijiye/);
    expect(text).toMatch(/₹75/);
    expect(text).toMatch(/naam/);
    expect(sent(d).nextState.step).toBe("name");
  });

  it("starts from a WhatsApp Status ad, which sends no ad text, by the ad ID", () => {
    const d = decideItrReply(input({ text: "Hello! Can I get more info on this?", adText: "Status ad DigiConnect Dukan", adId: "120253870547880116" }));
    expect(bodies(d)).toMatch(/₹75/);
    expect(sent(d).nextState.step).toBe("name");
  });

  it("leaves a chat from another ad to the menu", () => {
    const d = decideItrReply(input({ text: "Hello! Can I get more info on this?", adText: "Status ad", adId: "999" }));
    expect(d.action).toBe("none");
  });

  it("does not start on other chats", () => {
    expect(decideItrReply(input({ text: "Driving licence banwana hai" })).action).toBe("none");
  });

  it("answers in Hindi when written in Hindi", () => {
    expect(bodies(decideItrReply(input({ text: "आयकर रिटर्न भरना है" })))).toMatch(/चिंता मत कीजिए/);
  });

  it("answers a question asked in the very first message", () => {
    expect(bodies(decideItrReply(input({ text: "ITR kitne ka hai?" })))).toMatch(/sirf ₹75/);
  });

  it("offers the WhatsApp name to confirm", () => {
    const d = sent(decideItrReply(input({ text: "itr", profileName: "Ramesh Kumar" })));
    expect(bodies(d)).toMatch(/Ramesh Kumar/);
    const next = sent(decideItrReply(input({ replyId: "itr_name_yes", text: "Haan, sahi hai", state: d.nextState })));
    expect(next.nextState.step).toBe("income");
  });

  it("stays quiet when staff are in the chat or the person opted out", () => {
    expect(decideItrReply(input({ text: "ITR", staffRepliedRecently: true })).action).toBe("none");
    expect(decideItrReply(input({ text: "ITR", optedOut: true })).action).toBe("none");
  });
});

describe("the chat", () => {
  it("goes name → income → PAN → apply link", () => {
    const income = walk([{ text: "Sunita Devi" }]);
    expect(income.nextState.step).toBe("income");
    expect(bodies(income)).toMatch(/Sunita ji/);
    const pan = walk([{ text: "Sunita Devi" }, { replyId: ITR_IDS.income.salary, text: "Naukri / Salary" }]);
    expect(pan.nextState).toMatchObject({ step: "pan", data: { income: "salary" } });
    const done = walk([{ text: "Sunita Devi" }, { text: "dukaan hai meri" }, { replyId: ITR_IDS.panYes, text: "Haan, hai" }]);
    expect(done.nextState.step).toBe("done");
    expect(done.sendApplyLink).toBe(true);
    expect(bodies(done)).toMatch(/personal link[\s\S]*₹75/);
  });

  it("no PAN: says it kindly and hands to the team", () => {
    const d = walk([{ text: "Sunita Devi" }, { text: "salary" }, { replyId: ITR_IDS.panNo, text: "Nahi hai" }]);
    expect(d.nextState.step).toBe("stopped");
    expect(d.notify).toMatch(/PAN/);
    expect(bodies(d)).toMatch(/PAN card bhi hum hi bana dete/);
  });

  it("asks again kindly, then hands over after three tries", () => {
    let d = walk([]);
    for (const t of ["123", "@@", "!!"]) d = sent(decideItrReply(input({ text: t, state: d.nextState })));
    expect(d.nextState.step).toBe("stopped");
    expect(d.notify).toBeTruthy();
  });

  it("re-asks on a voice note or photo without counting it as wrong", () => {
    const start = walk([]);
    const voice = sent(decideItrReply(input({ type: "audio", text: "[Voice message]", state: start.nextState })));
    expect(bodies(voice)).toMatch(/voice message/);
    expect(voice.nextState.retries).toBe(0);
    const photo = sent(decideItrReply(input({ type: "image", text: "[Image]", state: start.nextState })));
    expect(bodies(photo)).toMatch(/Photo mil gayi/);
  });

  it("menu leaves the chat", () => {
    expect(decideItrReply(input({ text: "menu", state: walk([]).nextState }))).toEqual({ action: "none", reason: "exit_to_menu" });
  });
});

describe("questions on the way", () => {
  const atIncome = () => walk([{ text: "Sunita Devi" }]).nextState;

  it.each([
    ["Kitne ka hai?", "price", /₹75/],
    ["kya kya document lagega", "documents", /PAN card[\s\S]*IFSC/],
    ["Kitne din mein ho jayega", "time", /24–48 ghante/],
    ["Refund kab aayega", "refund", /bank khate/],
    ["Kya ye sahi hai? bharosa kaise karein", "trust", /private online seva kendra/],
    ["last date kya hai", "late", /31 December/],
    ["ghar baithe hoga kya", "process", /ghar baithe/],
    ["meri income nahi hai", "no_income", /NIL ITR/],
    ["payment kaise karein, phonepe chalega?", "payment", /UPI/],
  ])("%s → %s", (text, id, answer) => {
    expect(itrFaq(text)).toBe(id);
    const d = sent(decideItrReply(input({ text, state: atIncome() })));
    expect(bodies(d)).toMatch(answer);
    // …and the open question comes again, the step is unchanged.
    expect(d.nextState.step).toBe("income");
    expect(d.nextState.retries).toBe(0);
  });

  it("an angry 'fraud' gets an apology and a person", () => {
    const d = sent(decideItrReply(input({ text: "ye sab fraud hai", state: atIncome() })));
    expect(bodies(d)).toMatch(/Maaf kijiye/);
    expect(d.nextState.step).toBe("stopped");
    expect(d.notify).toMatch(/angry/);
  });

  it("'call karo' hands to the team", () => {
    const d = sent(decideItrReply(input({ text: "mujhe call karo", state: atIncome() })));
    expect(bodies(d)).toMatch(/call/);
    expect(d.notify).toBeTruthy();
  });

  it("tells the team only once", () => {
    const first = sent(decideItrReply(input({ text: "notice aaya hai", state: atIncome() })));
    expect(first.notify).toBeTruthy();
    const second = sent(decideItrReply(input({ text: "purane saal ka bhi bharna hai", state: first.nextState })));
    expect(second.notify).toBeNull();
  });

  it("an unknown question is answered honestly and passed on", () => {
    const d = sent(decideItrReply(input({ text: "kya aap GST ka bhi kaam karte ho?", state: atIncome() })));
    expect(bodies(d)).toMatch(/Achha sawaal/);
    expect(d.notify).toMatch(/GST/);
  });

  it("still answers questions after the link went out", () => {
    const done = walk([{ text: "Sunita Devi" }, { text: "salary" }, { replyId: ITR_IDS.panYes }]).nextState;
    expect(bodies(decideItrReply(input({ text: "refund kab aayega?", state: done })))).toMatch(/bank khate/);
    expect(bodies(decideItrReply(input({ text: "Dhanyavaad", state: done })))).toMatch(/shukriya/);
    expect(bodies(decideItrReply(input({ replyId: ITR_IDS.call, text: "📞 Call karwa do", state: done })))).toMatch(/call/);
  });
});

describe("after the offer", () => {
  it("stops saying ₹75 after 31 December", () => {
    const d = decideItrReply(input({ text: "ITR kitne ka hai?", now: AFTER }));
    expect(bodies(d)).not.toMatch(/₹75/);
    expect(bodies(d)).toMatch(/case par depend/);
  });
});

describe("state", () => {
  it("reads back what it saved, and nothing else", () => {
    const s: ItrState = sent(decideItrReply(input({ text: "ITR" }))).nextState;
    expect(readItrState({ itr_bot: s })).toEqual(s);
    expect(readItrState({ itr_bot: { step: "weird" } })).toBeNull();
    expect(readItrState({})).toBeNull();
  });
});

describe("name step", () => {
  const atName = () => sent(decideItrReply(input({ text: "ITR" }))).nextState;

  it("does not take 'Pan card nahin hai' as a name, and remembers there is no PAN", () => {
    const d = sent(decideItrReply(input({ text: "Pan card nahin hai", state: atName() })));
    expect(bodies(d)).toMatch(/PAN card bhi hum bana denge/);
    expect(d.nextState.step).toBe("name");
    expect(d.nextState.data.name).toBeUndefined();
    expect(d.nextState.data.hasPan).toBe(false);
  });

  it("does not take a sentence as a name", () => {
    const d = sent(decideItrReply(input({ text: "kya kya chahiye", state: atName() })));
    expect(d.nextState.data.name).toBeUndefined();
  });

  it("still takes a real name", () => {
    const d = sent(decideItrReply(input({ text: "Ramesh Kumar", state: atName() })));
    expect(d.nextState.data.name).toBe("Ramesh Kumar");
    expect(d.nextState.step).toBe("income");
  });
});

describe("after the link", () => {
  const done = (): ItrState => ({
    step: "done", retries: 0, lang: "hinglish", data: { name: "Vijay Kumar", income: "other", hasPan: true },
    startedAt: NOW.toISOString(), updatedAt: NOW.toISOString(), notified: true,
  });

  it("tells the team about a Call button tap, which comes as a button reply", () => {
    const d = sent(decideItrReply(input({ type: "interactive", text: "📞 Call karwa do", replyId: ITR_IDS.call, state: done() })));
    expect(d.notify).toBe("ITR: call chahiye");
    expect(bodies(d)).toMatch(/team/i);
  });

  it("tells the team about every call request, even after an earlier note", () => {
    const d = sent(decideItrReply(input({ text: "call karo", state: done() })));
    expect(d.notify).toBe("ITR: human");
  });

  it("answers a hello in the ITR voice instead of sending the menu", () => {
    const d = sent(decideItrReply(input({ text: "Hi", state: done() })));
    expect(bodies(d)).toMatch(/Ji Vijay ji/);
    expect(bodies(d)).toMatch(/link upar/);
  });
});

describe("itr bot: a finished chat yields to another flow", () => {
  it("stays quiet, rules and AI, once the customer has moved on (e.g. MSME)", () => {
    const stopped = walk([{ text: "Sunita Devi" }, { text: "salary" }, { replyId: ITR_IDS.panNo, text: "Nahi hai" }]);
    expect(stopped.nextState.step).toBe("stopped");
    const moved = input({ text: "Faiz", state: stopped.nextState, otherFlowActive: true });
    const d = decideItrReply(moved);
    expect(d).toEqual({ action: "none", reason: "other_flow" });
    expect(shouldAskItrAi(moved, d)).toBe(false);
    // Asking for ITR again still starts the ITR chat.
    expect(decideItrReply(input({ text: "ITR file karna hai", state: stopped.nextState, otherFlowActive: true })).action).toBe("send");
  });
});
