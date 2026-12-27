import { describe, expect, it } from "vitest";

import {
  KAMAL_IDS,
  KAMAL_SHEET_HEADERS,
  aadhaarProblem,
  epicProblem,
  kamalReminder,
  fillTrackId,
  kamalTrackId,
  parsePersonName,
  remapKamalRows,
  decideKamalReply,
  isKamalTrigger,
  kamalSheetRow,
  maskAadhaar,
  parseAadhaar,
  parseEpic,
  parseMobile,
  parsePincode,
  paymentToCheck,
  pinToLookUp,
  readKamalState,
  summaryText,
  tehsilOptions,
  type KamalDecision,
  type KamalInput,
  type KamalState,
} from "@/lib/whatsapp/kamal-bot-core";

// A checksum-valid, made-up Aadhaar number.
const AADHAAR = "234567890124";
const NOW = new Date("2026-12-21T06:00:00Z");

function input(partial: Partial<KamalInput>): KamalInput {
  return {
    type: "text",
    text: null,
    replyId: null,
    profileName: null,
    waNumber: "919876543210",
    staffRepliedRecently: false,
    optedOut: false,
    isFlowSubmission: false,
    state: null,
    now: NOW,
    ...partial,
  };
}

function sent(decision: KamalDecision) {
  if (decision.action !== "send") throw new Error(`expected send, got ${decision.reason}`);
  return decision;
}

/** Feed answers one after another, as WhatsApp would. */
function walk(answers: Array<Partial<KamalInput>>, from: KamalState | null = null): { state: KamalState; last: ReturnType<typeof sent> } {
  let state = from;
  let last: ReturnType<typeof sent> | null = null;
  for (const answer of answers) {
    last = sent(decideKamalReply(input({ ...answer, state })));
    state = last.nextState;
  }
  return { state: state!, last: last! };
}

const UP_PIN = { ok: true as const, state: "Uttar Pradesh", district: "Lucknow", blocks: ["Chinhat", "Sarojini Nagar"], postOffices: ["Chinhat"] };

describe("reading answers", () => {
  it("turns away words that are not names", () => {
    expect(parsePersonName("Okay But")).toBeNull();
    expect(parsePersonName("Kkkk")).toBeNull();
    expect(parsePersonName("test")).toBeNull();
    expect(parsePersonName("Aayesha Bano")).toBe("Aayesha Bano");
    expect(parsePersonName("सुनीता देवी")).toBe("सुनीता देवी");
  });

  it("accepts a checksum-valid Aadhaar number, with spaces", () => {
    expect(parseAadhaar("2345 6789 0124")).toBe(AADHAAR);
    expect(parseAadhaar("234567890125")).toBeNull();
    expect(parseAadhaar("034567890124")).toBeNull();
    expect(parseAadhaar("12345")).toBeNull();
  });

  it("masks Aadhaar to the last four digits", () => {
    expect(maskAadhaar(AADHAAR)).toBe("XXXX XXXX 0124");
  });

  it("reads mobile numbers with +91 or 0", () => {
    expect(parseMobile("+91 98765 43210")).toBe("9876543210");
    expect(parseMobile("09876543210")).toBe("9876543210");
    expect(parseMobile("1234567890")).toBeNull();
  });

  it("reads both EPIC formats", () => {
    expect(parseEpic("abc 1234567")).toBe("ABC1234567");
    expect(parseEpic("UP/12/345/678901")).toBe("UP/12/345/678901");
    expect(parseEpic("AB12345")).toBeNull();
  });

  it("reads PIN codes, Hindi digits too", () => {
    expect(parsePincode("226001")).toBe("226001");
    expect(parsePincode("२२६००१")).toBe("226001");
    expect(parsePincode("026001")).toBeNull();
  });

  it("starts on the ad's typed message or the menu row", () => {
    expect(isKamalTrigger("CM Kamal Yojna form bharna hai", null)).toBe(true);
    expect(isKamalTrigger("कमल योजना", null)).toBe(true);
    expect(isKamalTrigger(null, KAMAL_IDS.start)).toBe(true);
    expect(isKamalTrigger("pan card", null)).toBe(false);
  });
});

describe("the form", () => {
  it("does nothing for an unrelated message with no form under way", () => {
    expect(decideKamalReply(input({ text: "pan card banwana hai" }))).toEqual({ action: "none", reason: "not_in_form" });
  });

  it("starts for a chat from the Kamal ad, whatever its first message", () => {
    const d = sent(decideKamalReply(input({ text: "Hi", adText: "CM KAMAL योजना: फ़्री फ़ॉर्म आवेदन" })));
    expect(d.nextState.step).toBe("name");
    expect(decideKamalReply(input({ text: "Hi", adText: "35+ Digital & Government Services" })).action).toBe("none");
  });

  it("stays quiet while staff are in the chat", () => {
    expect(decideKamalReply(input({ text: "kamal" })).action).toBe("send");
    expect(decideKamalReply(input({ text: "kamal", staffRepliedRecently: true })).action).toBe("none");
  });

  it("walks the whole form to a saved lead, with no fees", () => {
    const { state, last } = walk([
      { text: "CM Kamal Yojna form bharna hai" },
      { text: "Sunita Devi" },
      { replyId: KAMAL_IDS.sameMobile, type: "interactive" },
      { text: "2345 6789 0124" },
      { text: "ABC1234567" },
      { replyId: KAMAL_IDS.epicSkip, type: "interactive" },
      { text: "226028", pin: UP_PIN },
      { replyId: `${KAMAL_IDS.blockPrefix}0`, type: "interactive" },
      { text: "Chinhat" },
      { replyId: `${KAMAL_IDS.maritalPrefix}married`, type: "interactive" },
      { text: "Ramesh Kumar" },
      { replyId: `${KAMAL_IDS.categoryPrefix}obc`, type: "interactive" },
      { replyId: KAMAL_IDS.dbtSkip, type: "interactive" },
    ]);
    expect(state.step).toBe("done");
    expect(last.effects?.saveLead).toBe(true);
    expect(state.data).toMatchObject({
      name: "Sunita Devi",
      mobile: "9876543210",
      aadhaar: AADHAAR,
      epic: "ABC1234567",
      pincode: "226028",
      district: "Lucknow",
      block: "Sarojini Nagar",
      address: "Chinhat",
      marital: "married",
      husband: "Ramesh Kumar",
      category: "obc",
      epicVerify: { status: "skipped" },
      dbtCheck: { status: "skipped" },
    });
    // The summary never shows the full Aadhaar number, and gives the callers.
    const body = last.messages.map((m) => (m.kind === "text" ? m.body : m.preview)).join("\n");
    expect(body).toContain("XXXX XXXX 0124");
    expect(body).not.toContain(AADHAAR);
    for (const phone of ["7458968947", "9455062648", "7007890402"]) expect(body).toContain(phone);
  });

  it("offers the whole district's tehsils, this PIN's first", () => {
    expect(tehsilOptions("Jalaun", ["Orai"])).toEqual(["Orai", "Jalaun", "Kalpi", "Konch", "Madhogarh"]);
    expect(tehsilOptions("Jalaun", ["Konch"])[0]).toBe("Konch");
    expect(tehsilOptions("Allahabad", [])).toContain("Meja");
    expect(tehsilOptions("Somewhere", ["Block A", "Block A **"])).toEqual(["Block A"]);
  });

  it("asks the husband's name only when married, and opens more choices in one tap", () => {
    const at = (step: KamalState["step"]): KamalState => ({ step, retries: 0, data: {}, startedAt: NOW.toISOString(), updatedAt: NOW.toISOString() });
    const unmarried = sent(decideKamalReply(input({ replyId: `${KAMAL_IDS.maritalPrefix}unmarried`, type: "interactive", state: at("marital") })));
    expect(unmarried.nextState.step).toBe("category");
    const more = sent(decideKamalReply(input({ replyId: KAMAL_IDS.maritalMore, type: "interactive", state: at("marital") })));
    expect(more.nextState.step).toBe("marital");
    const widow = sent(decideKamalReply(input({ replyId: `${KAMAL_IDS.maritalPrefix}widow`, type: "interactive", state: more.nextState })));
    expect(widow.nextState.data.marital).toBe("widow");
    const ews = sent(decideKamalReply(input({ replyId: `${KAMAL_IDS.categoryPrefix}ews`, type: "interactive", state: at("category") })));
    expect(ews.nextState.step).toBe("dbt_offer");
  });

  it("keeps every message free of greetings", () => {
    const d = sent(decideKamalReply(input({ text: "kamal" })));
    expect(d.messages).toHaveLength(1);
    const body = d.messages[0].kind === "text" ? d.messages[0].body : "";
    expect(body).not.toMatch(/नमस्ते|namaste|🙏/i);
  });

  it("asks for a payment link when the person wants EPIC verification", () => {
    const { state } = walk([
      { text: "kamal" },
      { text: "Sunita" },
      { text: "9876543210" },
      { text: AADHAAR },
      { text: "ABC1234567" },
    ]);
    const pay = sent(decideKamalReply(input({ replyId: KAMAL_IDS.epicPay, type: "interactive", state })));
    expect(pay.effects?.createPaymentLink).toEqual({ kind: "epic", amount: 5 });
    expect(pay.nextState.step).toBe("epic_pay");

    const withLink: KamalState = { ...pay.nextState, data: { ...pay.nextState.data, epicVerify: { status: "unpaid", linkId: "plink_ABC123", url: "https://rzp.io/x" } } };
    expect(paymentToCheck(withLink, null, KAMAL_IDS.paid)).toEqual({ kind: "epic", linkId: "plink_ABC123" });

    const notYet = sent(decideKamalReply(input({ replyId: KAMAL_IDS.paid, type: "interactive", state: withLink, payment: "unpaid" })));
    expect(notYet.nextState.step).toBe("epic_pay");

    const paid = sent(decideKamalReply(input({ replyId: KAMAL_IDS.paid, type: "interactive", state: withLink, payment: "paid" })));
    expect(paid.nextState.step).toBe("pincode");
    expect(paid.nextState.data.epicVerify?.status).toBe("paid");

    // Skipping a sent link keeps it "unpaid" so the team can ask about it.
    const skipped = sent(decideKamalReply(input({ replyId: KAMAL_IDS.payLater, type: "interactive", state: withLink })));
    expect(skipped.nextState.step).toBe("pincode");
    expect(skipped.nextState.data.epicVerify?.status).toBe("unpaid");
  });

  it("asks to confirm a PIN code outside Uttar Pradesh", () => {
    const state: KamalState = { step: "pincode", retries: 0, data: {}, startedAt: NOW.toISOString(), updatedAt: NOW.toISOString() };
    expect(pinToLookUp(state, "110001")).toBe("110001");
    const decision = sent(
      decideKamalReply(input({ text: "110001", state, pin: { ok: true, state: "Delhi", district: "New Delhi", blocks: [], postOffices: [] } })),
    );
    expect(decision.nextState.step).toBe("pin_confirm");
  });

  it("asks for the district when the PIN service is down", () => {
    const state: KamalState = { step: "pincode", retries: 0, data: {}, startedAt: NOW.toISOString(), updatedAt: NOW.toISOString() };
    const decision = sent(decideKamalReply(input({ text: "226028", state, pin: { ok: false, reason: "unavailable" } })));
    expect(decision.nextState.step).toBe("district");
  });

  it("re-asks a wrong answer, then hands the chat to the team", () => {
    let state: KamalState = { step: "aadhaar", retries: 0, data: {}, startedAt: NOW.toISOString(), updatedAt: NOW.toISOString() };
    for (const expected of ["aadhaar", "aadhaar"]) {
      const d = sent(decideKamalReply(input({ text: "1234", state })));
      expect(d.nextState.step).toBe(expected);
      expect(d.handoff).toBe(false);
      state = d.nextState;
    }
    const last = sent(decideKamalReply(input({ text: "1234", state })));
    expect(last.handoff).toBe(true);
    expect(last.nextState.step).toBe("stopped");
  });

  it("does not restart when a name contains 'Kamala'", () => {
    const state: KamalState = { step: "name", retries: 0, data: {}, startedAt: NOW.toISOString(), updatedAt: NOW.toISOString() };
    const d = sent(decideKamalReply(input({ text: "Kamala Devi", state })));
    expect(d.nextState.step).toBe("mobile");
    expect(d.nextState.data.name).toBe("Kamala Devi");
  });

  it("leaves the form for the menu", () => {
    const state: KamalState = { step: "epic", retries: 0, data: {}, startedAt: NOW.toISOString(), updatedAt: NOW.toISOString() };
    expect(decideKamalReply(input({ text: "menu", state }))).toEqual({ action: "none", reason: "exit_to_menu" });
  });

});

describe("stored state and the sheet", () => {
  it("reads only a well-formed state", () => {
    expect(readKamalState({ kamal_yojana: { step: "bogus" } })).toBeNull();
    expect(readKamalState({ kamal_yojana: { step: "name", retries: 1, data: { name: "A" } } })?.step).toBe("name");
    // Chats left mid-way in the first version of the form carry on.
    expect(readKamalState({ kamal_yojana: { step: "vidhan_sabha", data: {} } })?.step).toBe("village");
    expect(readKamalState({ kamal_yojana: { step: "eligible", data: {} } })?.step).toBe("name");
  });

  it("writes a sheet row in header order, with a short Track ID", () => {
    const leadId = "1a2b3c4d-0000-4000-8000-000000000000";
    const row = kamalSheetRow({ name: "Sunita Devi", aadhaar: AADHAAR, marital: "married", husband: "Ramesh", address: "Chinhat", category: "sc" }, "919876543210", leadId, NOW);
    const cell = (h: (typeof KAMAL_SHEET_HEADERS)[number]) => row[KAMAL_SHEET_HEADERS.indexOf(h)];
    expect(row).toHaveLength(KAMAL_SHEET_HEADERS.length);
    expect(cell("Date")).toBe("21-12-2026 11:30");
    expect(cell("Track ID")).toBe("KMY-1A2B3C");
    expect(cell("Status")).toBe("New");
    expect(cell("Aadhaar")).toBe(AADHAAR);
    expect(cell("Pati ka naam")).toBe("Ramesh");
    expect(cell("Gaon / Mohalla")).toBe("Chinhat");
    expect(cell("Vaivahik")).toBe("Married");
    expect(cell("Varg")).toBe("SC");
    expect(cell("EPIC check ₹5")).toBe("Nahi");
    expect(cell("WhatsApp")).toBe("9876543210");
  });

  it("makes a readable Track ID from any lead id", () => {
    expect(kamalTrackId("c11d24bd-787a-4387-a7e3-70a3aad52860")).toBe("KMY-C11D24");
    expect(kamalTrackId("KMY-C11D24")).toBe("KMY-C11D24");
    expect(kamalTrackId("wa-abcd1234-1797835000000")).toMatch(/^KMY-[0-9A-Z]{6}$/);
  });

  it("puts the Track ID into the final message", () => {
    const { last } = walk([
      { text: "kamal" }, { text: "Sunita Devi" }, { text: "9876543210" }, { text: AADHAAR }, { text: "ABC1234567" },
      { replyId: KAMAL_IDS.epicSkip, type: "interactive" }, { text: "226028", pin: UP_PIN },
      { replyId: `${KAMAL_IDS.blockPrefix}0`, type: "interactive" }, { text: "Chinhat" },
      { replyId: `${KAMAL_IDS.maritalPrefix}unmarried`, type: "interactive" },
      { replyId: `${KAMAL_IDS.categoryPrefix}sc`, type: "interactive" }, { replyId: KAMAL_IDS.dbtSkip, type: "interactive" },
    ]);
    const filled = fillTrackId(last.messages[0], "KMY-1A2B3C");
    expect(filled.kind === "text" && filled.body).toContain("Track ID: *KMY-1A2B3C*");
    const none = fillTrackId(last.messages[0], null);
    expect(none.kind === "text" && none.body).not.toContain("Track ID");
  });

  it("moves rows from the old columns into the new ones", () => {
    const oldHeader = ["Date (IST)", "Name", "Mobile", "WhatsApp", "Aadhaar", "EPIC", "EPIC verify (₹5)", "PIN code", "District",
      "Tehsil / Block", "Vidhan Sabha", "Address", "Marital status", "Category", "DBT check (₹20)", "Status", "Lead ID"];
    const old = ["2026-12-21 12:05", "Mahila", "7007595931", "917007595931", "387653126224", "ZJU7686547", "Paid", "285123", "Jalaun",
      "Orai", "", "Jalaun orai", "Married", "OBC", "Unpaid (link sent)", "New (WhatsApp bot)", "c11d24bd-787a-4387-a7e3-70a3aad52860"];
    const [row] = remapKamalRows(oldHeader, [old, ["", ""]]);
    const cell = (h: (typeof KAMAL_SHEET_HEADERS)[number]) => row[KAMAL_SHEET_HEADERS.indexOf(h)];
    expect(cell("Date")).toBe("21-12-2026 12:05");
    expect(cell("Track ID")).toBe("KMY-C11D24");
    expect(cell("Naam")).toBe("Mahila");
    expect(cell("Tehsil")).toBe("Orai");
    expect(cell("Gaon / Mohalla")).toBe("Jalaun orai");
    expect(cell("EPIC check ₹5")).toBe("Paid");
    expect(cell("DBT check ₹20")).toBe("Link bheja, unpaid");
    expect(cell("Status")).toBe("New");
    expect(cell("WhatsApp")).toBe("7007595931");
    // Empty rows are dropped.
    expect(remapKamalRows(oldHeader, [old, ["", ""]])).toHaveLength(1);
  });

  it("summarises fees", () => {
    expect(summaryText({ epicVerify: { status: "paid" }, dbtCheck: { status: "unpaid" } })).toMatch(/फ़ीस भरी[\s\S]*फ़ीस बाकी/);
  });
});

describe("helping her through", () => {
  const bodies = (d: ReturnType<typeof sent>) =>
    d.messages.map((m) => (m.kind === "text" ? m.body : m.preview)).join("\n");
  const atAadhaar = () => walk([{ text: "kamal" }, { text: "Sunita Devi" }, { replyId: KAMAL_IDS.sameMobile }]).state;

  it("says what is wrong with an Aadhaar number", () => {
    expect(aadhaarProblem("12345")).toMatch(/5\*? अंक/);
    expect(aadhaarProblem("748481938774")).toMatch(/कोई एक अंक गलत/);
    const d = sent(decideKamalReply(input({ text: "748481938774", state: atAadhaar() })));
    expect(bodies(d)).toMatch(/कोई एक अंक गलत/);
    expect(d.nextState.step).toBe("aadhaar");
  });

  it("explains it is not a loan, without counting a wrong answer", () => {
    const state = walk([{ text: "kamal" }]).state;
    const d = sent(decideKamalReply(input({ text: "लोन", state })));
    expect(bodies(d)).toMatch(/लोन नहीं/);
    expect(bodies(d)).toMatch(/पूरा नाम/);
    expect(d.nextState).toMatchObject({ step: "name", retries: 0 });
  });

  it("tells her to link her mobile to Aadhaar first", () => {
    const d = sent(decideKamalReply(input({ text: "आधार नंबर pr  मोबाइल नंबर लिंक नहीं है", state: atAadhaar() })));
    expect(bodies(d)).toMatch(/आधार केंद्र या पोस्ट ऑफ़िस/);
    expect(d.nextState.step).toBe("stopped");
    // A real number is still read as one.
    expect(sent(decideKamalReply(input({ text: AADHAAR, state: atAadhaar() }))).nextState.step).toBe("epic");
  });

  it("nudges once after 15 quiet minutes, twice per form at most", () => {
    const state = walk([{ text: "kamal" }]).state;
    const at = (min: number) => new Date(NOW.getTime() + min * 60_000);
    expect(kamalReminder(state, "919876543210", at(10))).toBeNull();
    const first = kamalReminder(state, "919876543210", at(16));
    expect(first?.messages[0]).toMatchObject({ kind: "text" });
    expect(JSON.stringify(first?.messages)).toMatch(/अधूरा[\s\S]*पूरा नाम/);
    expect(first?.nextState).toMatchObject({ reminders: 1, updatedAt: state.updatedAt });
    // Same pause: no second nudge.
    expect(kamalReminder(first!.nextState, "919876543210", at(40))).toBeNull();
    // She answers, goes quiet again: one more, then no more.
    const later = sent(decideKamalReply(input({ text: "Sunita Devi", state: first!.nextState, now: at(50) }))).nextState;
    expect(later.reminders).toBe(1);
    const second = kamalReminder(later, "919876543210", at(70));
    expect(second?.nextState.reminders).toBe(2);
    const after = sent(decideKamalReply(input({ replyId: KAMAL_IDS.sameMobile, state: second!.nextState, now: at(80) }))).nextState;
    expect(kamalReminder(after, "919876543210", at(120))).toBeNull();
    // Never after a day, and never on a finished or stopped form.
    expect(kamalReminder(state, "919876543210", at(21 * 60))).toBeNull();
    expect(kamalReminder({ ...state, step: "stopped" }, "919876543210", at(30))).toBeNull();
  });

  it("keeps the reminder count in the stored state", () => {
    const stored = { kamal_yojana: { step: "aadhaar", retries: 0, data: {}, startedAt: "x", updatedAt: "y", reminders: 1, remindedAt: "z" } };
    expect(readKamalState(stored)).toMatchObject({ reminders: 1, remindedAt: "z" });
  });
});

describe("what real chats from the ad needed", () => {
  const bodies = (d: ReturnType<typeof sent>) =>
    d.messages.map((m) => (m.kind === "text" ? m.body : m.preview)).join("\n");
  const at = (answers: Array<Partial<KamalInput>>) => walk([{ text: "kamal" }, ...answers]).state;
  const atMobile = () => at([{ text: "Sunita Devi" }]);
  const atEpic = () => at([{ text: "Sunita Devi" }, { replyId: KAMAL_IDS.sameMobile }, { text: AADHAAR }]);

  it("does not take a sentence for her name", () => {
    for (const s of ["Free machine ka Yojana", "Form ho Gaya H", "RB grade D ka form  bharna hai", "Cmkamalyojna ka DBT  kaise check kre"]) {
      expect(parsePersonName(s), s).toBeNull();
    }
    for (const s of ["Ichha Devi", "Soni devi", "Shubhangini tiwari", "Saniya fatima", "Bharti Devi", "Kalavati"]) {
      expect(parsePersonName(s), s).not.toBeNull();
    }
  });

  it("reads a typed 'yes, this number' and a 'no'", () => {
    expect(sent(decideKamalReply(input({ text: "Yhi nb h", state: atMobile() }))).nextState.step).toBe("aadhaar");
    const no = sent(decideKamalReply(input({ text: "Nahi", state: atMobile() })));
    expect(bodies(no)).toMatch(/दूसरा मोबाइल नंबर/);
    expect(no.nextState).toMatchObject({ step: "mobile", retries: 0 });
  });

  it("goes on without a voter ID, marked for the team", () => {
    for (const s of ["Nah h", "Nahi hai", "Wobji nahi hai", "Vo to nhi hai"]) {
      const d = sent(decideKamalReply(input({ text: s, state: atEpic() })));
      expect(d.nextState.step, s).toBe("pincode");
      expect(d.nextState.data.noEpic, s).toBe(true);
      expect(bodies(d)).toMatch(/वोटर ID/);
    }
  });

  it("says what is wrong with an EPIC number", () => {
    expect(epicProblem("AAC 123456")).toMatch(/\*3\* अक्षर और \*6\* अंक/);
    expect(epicProblem("आशय123456")).toMatch(/अंग्रेज़ी/);
  });

  it("picks the form up again when the right answer comes just after it stopped", () => {
    let state = atEpic();
    for (const s of ["AAC 123456", "xyz", "abc"]) state = sent(decideKamalReply(input({ text: s, state }))).nextState;
    expect(state).toMatchObject({ step: "stopped", resumeStep: "epic" });
    expect(sent(decideKamalReply(input({ text: "ABC1234567", state }))).nextState.step).toBe("epic_offer");
    // Not once the team is in the chat.
    expect(decideKamalReply(input({ text: "ABC1234567", state, staffRepliedRecently: true })).action).toBe("none");
  });

  it("hands status questions and other schemes to the team", () => {
    for (const s of ["Mera from bhar chuka hai mujhe stutas check Krna hai", "Form ho Gaya H", "Reject bta diya h", "Ab paise milenge", "Cmkamalyojna ka DBT  kaise check kre"]) {
      const d = sent(decideKamalReply(input({ text: s, state: at([]) })));
      expect(d.nextState.step, s).toBe("stopped");
      expect(d.handoff, s).toBe(true);
      expect(bodies(d)).toMatch(/आवेदन संख्या/);
    }
    for (const s of ["RB grade D ka form  bharna hai", "Shadi anudan yojana ke bare me jankari", "Selae masen ka faram bharna hai", "Railway ka form fill karna hai"]) {
      const d = sent(decideKamalReply(input({ text: s, state: atEpic() })));
      expect(bodies(d), s).toMatch(/सिर्फ़ \*CM KAMAL/);
      expect(d.handoff).toBe(true);
    }
    // A mohalla called "Kisan Nagar" is an answer, not a scheme.
    const village = at([{ text: "Sunita Devi" }, { replyId: KAMAL_IDS.sameMobile }, { text: AADHAAR }, { text: "ABC1234567" }]);
    expect(village.step).toBe("epic_offer");
  });

  it("waits quietly when she will send it later", () => {
    const state = at([{ text: "Sunita Devi" }, { replyId: KAMAL_IDS.sameMobile }]);
    const d = sent(decideKamalReply(input({ text: "Kl dengy bhaiya", state })));
    expect(bodies(d)).toMatch(/जब जानकारी पास हो/);
    expect(d.nextState).toMatchObject({ step: "aadhaar", reminders: 2 });
    expect(kamalReminder(d.nextState, "919876543210", new Date(NOW.getTime() + 30 * 60_000))).toBeNull();
  });

  it("re-asks on the ad's greeting, a voice note or a photo, without counting a wrong answer", () => {
    const greeting = sent(decideKamalReply(input({ text: "Hello! Can I get more info on this?", state: atMobile() })));
    expect(greeting.nextState).toMatchObject({ step: "mobile", retries: 0 });
    const voice = sent(decideKamalReply(input({ type: "audio", text: "[Voice message]", state: atEpic() })));
    expect(bodies(voice)).toMatch(/आवाज़[\s\S]*वोटर ID/);
    const photo = sent(decideKamalReply(input({ type: "image", text: "[Image]", state: atEpic() })));
    expect(bodies(photo)).toMatch(/फ़ोटो/);
    expect(photo.nextState.retries).toBe(0);
  });

  it("writes a missing voter ID into the sheet and the summary", () => {
    expect(summaryText({ noEpic: true })).toMatch(/EPIC नहीं है/);
    const row = kamalSheetRow({ noEpic: true }, "919876543210", "lead-1", NOW);
    expect(row[KAMAL_SHEET_HEADERS.indexOf("EPIC")]).toBe("Nahi hai (naya banwana)");
  });
});

describe("a status request is not a new form", () => {
  it("answers 'Kamal yojna status check' with the status help, not the form", () => {
    const d = sent(decideKamalReply(input({ text: "Kamal yojna status check" })));
    const body = d.messages.map((m) => (m.kind === "text" ? m.body : "")).join("\n");
    expect(body).toMatch(/Track ID/);
    expect(body).not.toMatch(/पूरा नाम/);
  });

  it("still starts the form for 'kamal yojana form bharna hai'", () => {
    const d = sent(decideKamalReply(input({ text: "kamal yojana form bharna hai" })));
    expect(d.nextState.step).not.toBe("stopped");
  });
});
