/**
 * CM KAMAL Yojana WhatsApp form — the pure part: what to ask next, how to read
 * each answer, and the next state.
 *
 * A woman (or someone for her) taps the Kamal Yojana ad, lands on WhatsApp
 * with a typed message, and the bot collects the details the team needs to
 * fill her form: name, mobile, Aadhaar, Voter ID (EPIC), address by PIN code,
 * marital status and category. Two optional paid checks (EPIC verification ₹5,
 * DBT bank check ₹20) go through a Razorpay link; saying no never stops the
 * form, because filling the form itself is free.
 *
 * Nothing here talks to Meta, Razorpay, the PIN code service or the database
 * (see kamal-bot.ts). The IO layer looks things up first and passes the
 * answers in (`pin`, `payment`), then carries out the decision's effects.
 */

import { parseCustomerName } from "@/lib/whatsapp/journey-core";

/* ── Constants ─────────────────────────────────────────────────────────── */

export const KAMAL_FEES = { epic: 5, dbt: 20 } as const;
export type KamalFeeKind = keyof typeof KAMAL_FEES;

/** The team members who call the applicant for the OTP. */
export const KAMAL_CALLERS = [
  { name: "Saloni", phone: "7458968947" },
  { name: "Affan", phone: "9455062648" },
  { name: "Megha", phone: "7007890402" },
] as const;

/** Reply ids on our buttons / list rows. */
export const KAMAL_IDS = {
  start: "km_start",
  eligibleYes: "km_elig_yes",
  eligibleNo: "km_elig_no",
  sameMobile: "km_mob_same",
  epicPay: "km_epic_pay",
  epicSkip: "km_epic_skip",
  dbtPay: "km_dbt_pay",
  dbtSkip: "km_dbt_skip",
  paid: "km_paid",
  payLater: "km_pay_skip",
  pinOk: "km_pin_ok",
  pinRetry: "km_pin_retry",
  blockPrefix: "km_blk_",
  blockOther: "km_blk_other",
  acUnknown: "km_ac_unknown",
  maritalPrefix: "km_mar_",
  categoryPrefix: "km_cat_",
  confirm: "km_confirm",
  restart: "km_restart",
} as const;

export const MARITAL_OPTIONS = [
  { id: "married", title: "विवाहित", label: "Married" },
  { id: "unmarried", title: "अविवाहित", label: "Unmarried" },
  { id: "widow", title: "विधवा", label: "Widow" },
  { id: "divorced", title: "तलाकशुदा / परित्यक्ता", label: "Divorced/Separated" },
] as const;

export const CATEGORY_OPTIONS = [
  { id: "general", title: "General (सामान्य)", label: "General" },
  { id: "ews", title: "EWS", label: "EWS" },
  { id: "obc", title: "OBC (पिछड़ा वर्ग)", label: "OBC" },
  { id: "sc", title: "SC (अनुसूचित जाति)", label: "SC" },
  { id: "st", title: "ST (अनुसूचित जनजाति)", label: "ST" },
] as const;

const FOOTER = "DigiConnect Dukan · RNoS India";

/* ── Types ─────────────────────────────────────────────────────────────── */

export type KamalStep =
  | "eligible"
  | "name"
  | "mobile"
  | "aadhaar"
  | "epic"
  | "epic_offer"
  | "epic_pay"
  | "pincode"
  | "pin_confirm"
  | "district"
  | "block"
  | "block_text"
  | "vidhan_sabha"
  | "address"
  | "marital"
  | "category"
  | "dbt_offer"
  | "dbt_pay"
  | "confirm"
  | "done"
  | "stopped";

export type KamalFeeState = {
  /** "unpaid" until paid; "skipped" when the person chose not to pay. */
  status: "offered" | "unpaid" | "paid" | "skipped";
  linkId?: string;
  url?: string;
};

export type KamalData = {
  name?: string;
  mobile?: string;
  aadhaar?: string;
  epic?: string;
  pincode?: string;
  state?: string;
  district?: string;
  /** Tehsil / block offered by the PIN code lookup. */
  blocks?: string[];
  block?: string;
  postOffice?: string;
  vidhanSabha?: string;
  address?: string;
  marital?: string;
  category?: string;
  epicVerify?: KamalFeeState;
  dbtCheck?: KamalFeeState;
};

/** Kept on whatsapp_conversations.metadata.kamal_yojana. */
export type KamalState = {
  step: KamalStep;
  /** Wrong answers in a row at this step. */
  retries: number;
  data: KamalData;
  startedAt: string;
  updatedAt: string;
  /** Set once the lead is saved, so a repeat "confirm" does not save twice. */
  leadId?: string;
};

export type KamalMessage =
  | { kind: "text"; body: string }
  | { kind: "interactive"; interactive: Record<string, unknown>; preview: string };

/** What the PIN code service said, looked up by the IO layer before deciding. */
export type PinLookup =
  | { ok: true; state: string; district: string; blocks: string[]; postOffices: string[] }
  | { ok: false; reason: "not_found" | "unavailable" };

export type KamalInput = {
  type: string;
  text: string | null;
  replyId: string | null;
  profileName: string | null;
  /** The WhatsApp number the person writes from (digits). */
  waNumber: string;
  staffRepliedRecently: boolean;
  optedOut: boolean;
  isFlowSubmission: boolean;
  state: KamalState | null;
  now: Date;
  /** PIN code lookup for the 6 digits in this message, when at the PIN step. */
  pin?: PinLookup | null;
  /** Live status of the pending fee link, when the person says they paid. */
  payment?: "paid" | "unpaid" | "unknown" | null;
  /** Headline and text of the Click-to-WhatsApp ad that opened the chat. */
  adText?: string | null;
};

export type KamalDecision =
  | { action: "none"; reason: string }
  | {
      action: "send";
      messages: KamalMessage[];
      nextState: KamalState;
      /** Tell the team: this person needs a human. */
      handoff: boolean;
      effects?: {
        /** Create a Razorpay link for this fee, send it, keep its id in state. */
        createPaymentLink?: { kind: KamalFeeKind; amount: number };
        /** Save the finished form (database, team sheet, admin bell). */
        saveLead?: true;
      };
    };

/* ── Reading answers ───────────────────────────────────────────────────── */

const RE_TRIGGER = /(kamal|kamala|कमल)/i;
const RE_EXIT = /^\s*(menu|मेनू|cancel|band karo|बंद|stop form)\s*[.!]*\s*$/i;
const RE_HUMAN = /(team se baat|baat karni|call karo|human|agent|insaan|टीम से बात)/i;
const RE_YES = /^\s*(haan|han|ha|haa|yes|y|ji|ji haan|hanji|ok|okay|theek|हाँ|हां|जी|जी हाँ)\s*[.!]*\s*$/i;
const RE_NO = /^\s*(nahi|nahin|na|no|n|नहीं|ना)\s*[.!]*\s*$/i;
const RE_PAID = /(paid|pay kar diya|payment ho gaya|payment kar diya|bhej diya|ho gaya|kar diya|पेमेंट|भुगतान)/i;

/** The message opens or names the Kamal Yojana form. */
export function isKamalTrigger(text: string | null, replyId: string | null): boolean {
  if (replyId === KAMAL_IDS.start) return true;
  return RE_TRIGGER.test(String(text ?? ""));
}

/** Verhoeff checksum, which every Aadhaar number carries in its last digit. */
const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

function verhoeffValid(digits: string): boolean {
  let c = 0;
  const reversed = digits.split("").reverse();
  for (let i = 0; i < reversed.length; i += 1) {
    c = VERHOEFF_D[c][VERHOEFF_P[i % 8][Number(reversed[i])]];
  }
  return c === 0;
}

/** Hindi (Devanagari) digits to ASCII, so "१२३" reads as "123". */
function asciiDigits(text: string): string {
  return text.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));
}

/** A 12-digit Aadhaar number with a valid checksum, or null. */
export function parseAadhaar(text: string | null): string | null {
  const digits = asciiDigits(String(text ?? "")).replace(/[\s-]/g, "");
  if (!/^[2-9]\d{11}$/.test(digits)) return null;
  return verhoeffValid(digits) ? digits : null;
}

/** "XXXX XXXX 1234": the only form of an Aadhaar number the bot shows back. */
export function maskAadhaar(aadhaar: string): string {
  return `XXXX XXXX ${aadhaar.slice(-4)}`;
}

/** An Indian mobile number as 10 digits, or null. */
export function parseMobile(text: string | null): string | null {
  const digits = asciiDigits(String(text ?? "")).replace(/[^\d]/g, "");
  const ten = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits.length === 11 && digits.startsWith("0") ? digits.slice(1) : digits;
  return /^[6-9]\d{9}$/.test(ten) ? ten : null;
}

/**
 * A Voter ID (EPIC) number: three letters and seven digits (ABC1234567), or
 * the older state format such as UP/12/345/678901.
 */
export function parseEpic(text: string | null): string | null {
  const t = asciiDigits(String(text ?? "")).toUpperCase().replace(/\s+/g, "");
  if (/^[A-Z]{3}\d{7}$/.test(t)) return t;
  if (/^[A-Z]{2}\/\d{2}\/\d{3}\/\d{6,7}$/.test(t)) return t;
  return null;
}

/** A 6-digit Indian PIN code, or null. */
export function parsePincode(text: string | null): string | null {
  const digits = asciiDigits(String(text ?? "")).replace(/\s/g, "");
  return /^[1-9]\d{5}$/.test(digits) ? digits : null;
}

/** Free text such as a place or address: trimmed, one line, within limits. */
function parsePlace(text: string | null, min: number, max: number): string | null {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  if (t.length < min || t.length > max) return null;
  if (!/\p{L}/u.test(t)) return null;
  return t;
}

/* ── Copy ──────────────────────────────────────────────────────────────── */

const text = (body: string): KamalMessage => ({ kind: "text", body });

function buttons(body: string, items: Array<{ id: string; title: string }>): KamalMessage {
  return {
    kind: "interactive",
    preview: `${body}\n[${items.map((b) => b.title).join(" | ")}]`,
    interactive: {
      type: "button",
      body: { text: body },
      footer: { text: FOOTER },
      action: { buttons: items.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id, title: b.title.slice(0, 20) } })) },
    },
  };
}

function list(body: string, button: string, rows: Array<{ id: string; title: string; description?: string }>): KamalMessage {
  return {
    kind: "interactive",
    preview: `${body}\n[${rows.map((r) => r.title).join(" | ")}]`,
    interactive: {
      type: "list",
      body: { text: body },
      footer: { text: FOOTER },
      action: {
        button: button.slice(0, 20),
        sections: [
          {
            title: "विकल्प",
            rows: rows.slice(0, 10).map((r) => ({
              id: r.id.slice(0, 200),
              title: r.title.length <= 24 ? r.title : `${r.title.slice(0, 23)}…`,
              ...(r.description ? { description: r.description.slice(0, 72) } : {}),
            })),
          },
        ],
      },
    },
  };
}

const HINT_EXIT = "\n\nबीच में रुकना हो तो *menu* लिखें, टीम से बात के लिए *team* लिखें।";

function introMessages(): KamalMessage[] {
  return [
    text(
      "🙏 नमस्ते! *CM KAMAL योजना* का फ़ॉर्म यहीं WhatsApp पर भरिए।\n\n" +
        "✅ फ़ॉर्म भरवाना *बिल्कुल FREE* है।\n" +
        "📋 तैयार रखें: आधार नंबर, आधार से जुड़ा मोबाइल, वोटर ID (EPIC) नंबर, पिन कोड और पता।\n\n" +
        "🔒 आपकी जानकारी सिर्फ़ फ़ॉर्म भरने के लिए है। हम कभी बैंक PIN, ATM PIN या पासवर्ड नहीं माँगते।\n\n" +
        "_DigiConnect Dukan एक निजी सेवा केंद्र है, सरकारी विभाग नहीं। योजना की आख़िरी जानकारी सरकारी पोर्टल से ही मानें।_",
    ),
    buttons("यह योजना उत्तर प्रदेश की *18 से 60 साल की महिलाओं* के लिए है।\n\nक्या आवेदक महिला UP की रहने वाली हैं और उम्र 18–60 साल है?", [
      { id: KAMAL_IDS.eligibleYes, title: "हाँ" },
      { id: KAMAL_IDS.eligibleNo, title: "नहीं" },
    ]),
  ];
}

const askName = () => text("1️⃣ आवेदक महिला का *पूरा नाम* लिखें (जैसा आधार कार्ड पर है)।" + HINT_EXIT);

function askMobile(waNumber: string): KamalMessage {
  const mobile = parseMobile(waNumber);
  const body =
    "2️⃣ आवेदक का *मोबाइल नंबर* जो *आधार से जुड़ा* है और चालू है (इसी पर OTP आएगा)।\n\n" +
    (mobile ? `अगर यही नंबर (${mobile}) है तो नीचे बटन दबाएँ, वरना 10 अंकों का नंबर लिखें।` : "10 अंकों का नंबर लिखें।");
  return mobile ? buttons(body, [{ id: KAMAL_IDS.sameMobile, title: "यही नंबर है" }]) : text(body);
}

const askAadhaar = () => text("3️⃣ आवेदक का *12 अंकों का आधार नंबर* लिखें।\n\n🔒 हम इसे सिर्फ़ फ़ॉर्म में भरेंगे और आगे कहीं नहीं दिखाएँगे।");

const askEpic = () =>
  text("4️⃣ *वोटर ID (EPIC) नंबर* लिखें। यह वोटर कार्ड के ऊपर लिखा होता है, जैसे *ABC1234567*।");

function epicOffer(): KamalMessage {
  return buttons(
    "क्या आप अपना *EPIC (वोटर ID) वेरिफ़ाई* करवाना चाहती हैं? इससे पक्का हो जाता है कि आपका नाम वोटर लिस्ट में चालू है।\n\n" +
      `फ़ीस: *₹${KAMAL_FEES.epic}* (वैकल्पिक)। अगर आपको पता है कि EPIC चालू है तो बिना फ़ीस आगे बढ़ें।`,
    [
      { id: KAMAL_IDS.epicPay, title: `हाँ, ₹${KAMAL_FEES.epic} में वेरिफ़ाई` },
      { id: KAMAL_IDS.epicSkip, title: "नहीं, EPIC चालू है" },
    ],
  );
}

function dbtOffer(): KamalMessage {
  return buttons(
    "योजना का पैसा *DBT* से उसी बैंक खाते में आता है जो *आधार से जुड़ा (seeded)* हो।\n\n" +
      `क्या आप अपना *DBT बैंक खाता चेक* करवाना चाहती हैं? फ़ीस: *₹${KAMAL_FEES.dbt}* (वैकल्पिक)।`,
    [
      { id: KAMAL_IDS.dbtPay, title: `हाँ, ₹${KAMAL_FEES.dbt} में चेक` },
      { id: KAMAL_IDS.dbtSkip, title: "नहीं, अभी नहीं" },
    ],
  );
}

/** After a link is sent: tap when paid, or carry on without it. */
export function paymentWaitMessage(kind: KamalFeeKind, url: string): KamalMessage {
  const what = kind === "epic" ? "EPIC वेरिफ़िकेशन" : "DBT खाता चेक";
  return buttons(
    `💳 ${what} की फ़ीस *₹${KAMAL_FEES[kind]}* इस लिंक से भरें (UPI / कार्ड):\n${url}\n\n` +
      "पेमेंट के बाद नीचे *पेमेंट हो गया* दबाएँ। फ़ीस नहीं भरनी तो *बिना फ़ीस आगे* दबाएँ, फ़ॉर्म फिर भी FREE भरा जाएगा।",
    [
      { id: KAMAL_IDS.paid, title: "पेमेंट हो गया" },
      { id: KAMAL_IDS.payLater, title: "बिना फ़ीस आगे" },
    ],
  );
}

export function paymentLinkFailedMessage(): KamalMessage {
  return text("माफ़ कीजिए, अभी पेमेंट लिंक नहीं बन पाया। कोई बात नहीं, फ़ॉर्म बिना फ़ीस आगे बढ़ रहा है। टीम कॉल पर यह चेक कर देगी।");
}

const askPincode = () => text("5️⃣ अपने घर का *6 अंकों का पिन कोड* लिखें।");

function pinConfirm(lookup: Extract<PinLookup, { ok: true }>, pin: string): KamalMessage {
  return buttons(
    `पिन कोड *${pin}*: ज़िला *${lookup.district}*, राज्य *${lookup.state}*।\n\n` +
      "⚠️ यह योजना सिर्फ़ उत्तर प्रदेश के लिए है। क्या यह पिन कोड सही है?",
    [
      { id: KAMAL_IDS.pinOk, title: "हाँ, सही है" },
      { id: KAMAL_IDS.pinRetry, title: "दूसरा पिन कोड" },
    ],
  );
}

const askDistrict = () => text("पिन कोड से ज़िला नहीं मिल पाया। कृपया अपने *ज़िले (District)* का नाम लिखें।");

function askBlock(data: KamalData): KamalMessage {
  const blocks = data.blocks ?? [];
  if (!blocks.length) return askBlockText(data);
  return list(
    `ज़िला: *${data.district}*\n\n6️⃣ अपनी *तहसील / ब्लॉक* चुनें। सूची में न हो तो *दूसरा* चुनें।`,
    "ब्लॉक चुनें",
    [
      ...blocks.slice(0, 9).map((b, i) => ({ id: `${KAMAL_IDS.blockPrefix}${i}`, title: b })),
      { id: KAMAL_IDS.blockOther, title: "दूसरा (लिखकर बताएँ)" },
    ],
  );
}

const askBlockText = (data: KamalData) =>
  text(`${data.district ? `ज़िला: *${data.district}*\n\n` : ""}6️⃣ अपनी *तहसील और ब्लॉक* का नाम लिखें।`);

const askVidhanSabha = () =>
  buttons(
    "7️⃣ आपकी *विधानसभा (Assembly) सीट* का नाम लिखें। यह वोटर कार्ड के पीछे या वोटर स्लिप पर लिखा होता है।\n\nपता न हो तो नीचे बटन दबाएँ, टीम EPIC से देख लेगी।",
    [{ id: KAMAL_IDS.acUnknown, title: "पता नहीं" }],
  );

const askAddress = () => text("8️⃣ पूरा *पता* लिखें: मकान नंबर / गाँव / मोहल्ला, डाकघर।");

const askMarital = () =>
  list(
    "9️⃣ *वैवाहिक स्थिति* चुनें।",
    "स्थिति चुनें",
    MARITAL_OPTIONS.map((o) => ({ id: `${KAMAL_IDS.maritalPrefix}${o.id}`, title: o.title })),
  );

const askCategory = () =>
  list(
    "🔟 *वर्ग (Category)* चुनें।",
    "वर्ग चुनें",
    CATEGORY_OPTIONS.map((o) => ({ id: `${KAMAL_IDS.categoryPrefix}${o.id}`, title: o.title })),
  );

function feeLine(label: string, fee: KamalFeeState | undefined): string {
  const status =
    fee?.status === "paid" ? "✅ फ़ीस भरी" : fee?.status === "unpaid" ? "⏳ फ़ीस बाकी (टीम पूछेगी)" : "नहीं चाहिए";
  return `${label}: ${status}`;
}

/** The answers in one message, Aadhaar masked, for the person to check. */
export function summaryText(data: KamalData): string {
  const marital = MARITAL_OPTIONS.find((o) => o.id === data.marital)?.title ?? "-";
  const category = CATEGORY_OPTIONS.find((o) => o.id === data.category)?.title ?? "-";
  return (
    "📋 *आपकी जानकारी*\n\n" +
    `नाम: ${data.name ?? "-"}\n` +
    `मोबाइल: ${data.mobile ?? "-"}\n` +
    `आधार: ${data.aadhaar ? maskAadhaar(data.aadhaar) : "-"}\n` +
    `EPIC: ${data.epic ?? "-"}\n` +
    `पिन कोड: ${data.pincode ?? "-"}\n` +
    `ज़िला: ${data.district ?? "-"}\n` +
    `तहसील / ब्लॉक: ${data.block ?? "-"}\n` +
    `विधानसभा: ${data.vidhanSabha ?? "पता नहीं"}\n` +
    `पता: ${data.address ?? "-"}\n` +
    `वैवाहिक स्थिति: ${marital}\n` +
    `वर्ग: ${category}\n` +
    `${feeLine("EPIC वेरिफ़िकेशन", data.epicVerify)}\n` +
    `${feeLine("DBT खाता चेक", data.dbtCheck)}`
  );
}

function confirmMessage(data: KamalData): KamalMessage {
  return buttons(`${summaryText(data)}\n\nसब सही है तो *जमा करें* दबाएँ। कुछ गलत है तो *फिर से भरें*।`, [
    { id: KAMAL_IDS.confirm, title: "जमा करें" },
    { id: KAMAL_IDS.restart, title: "फिर से भरें" },
  ]);
}

function doneMessage(name: string | undefined): KamalMessage {
  const callers = KAMAL_CALLERS.map((c) => `📞 ${c.name}: ${c.phone}`).join("\n");
  return text(
    `🎉 धन्यवाद${name ? ` ${name}` : ""}! आपकी जानकारी हमारी टीम को मिल गई है।\n\n` +
      "*अब आगे क्या:* फ़ॉर्म भरने के लिए हमारी टीम में से कोई आपको *इन्हीं नंबरों से कॉल* करेगा:\n" +
      `${callers}\n\n` +
      "कॉल पर आपके आधार से जुड़े मोबाइल पर आया *OTP* बताना होगा, वह सिर्फ़ इस फ़ॉर्म के लिए है।\n\n" +
      "⚠️ इन 3 नंबरों के अलावा कोई और कॉल करके OTP, बैंक PIN या पैसे माँगे तो *बिल्कुल न दें*।\n\n" +
      "कोई सवाल हो तो यहीं *team* लिखें।",
  );
}

const ineligibleMessage = () =>
  text(
    "जानकारी के लिए धन्यवाद 🙏 CM KAMAL योजना सिर्फ़ उत्तर प्रदेश की 18–60 साल की महिलाओं के लिए है।\n\n" +
      "अगर आप घर की किसी महिला का फ़ॉर्म भरवाना चाहते हैं तो *kamal* लिखकर फिर से शुरू करें। दूसरी सेवाओं के लिए *menu* लिखें।",
  );

const handoffMessage = () =>
  text("ठीक है 👍 हमारी टीम जल्दी ही आपको यहीं WhatsApp पर जवाब देगी। फ़ॉर्म फिर से शुरू करने के लिए *kamal* लिखें।");

const alreadyDoneMessage = () =>
  text(
    "आपकी जानकारी पहले ही टीम को मिल चुकी है 👍 टीम जल्दी कॉल करेगी।\n\n" +
      "किसी और महिला का फ़ॉर्म भरना हो तो *kamal* लिखें। सवाल हो तो *team* लिखें।",
  );

function retryMessage(step: KamalStep, data: KamalData, waNumber: string): KamalMessage[] {
  const prefix = (hint: string) => text(`⚠️ ${hint}`);
  switch (step) {
    case "eligible":
      return [introMessages()[1]];
    case "name":
      return [prefix("नाम समझ नहीं आया। सिर्फ़ नाम लिखें, जैसे *Sunita Devi*।")];
    case "mobile":
      return [prefix("मोबाइल नंबर सही नहीं लगा। 10 अंकों का नंबर लिखें, जैसे *9876543210*।"), askMobile(waNumber)];
    case "aadhaar":
      return [prefix("आधार नंबर सही नहीं है। 12 अंक दोबारा ध्यान से लिखें (बीच में स्पेस हो तो चलेगा)।")];
    case "epic":
      return [prefix("EPIC नंबर सही नहीं लगा। वोटर कार्ड पर लिखा नंबर वैसा ही लिखें, जैसे *ABC1234567*।")];
    case "epic_offer":
      return [epicOffer()];
    case "dbt_offer":
      return [dbtOffer()];
    case "epic_pay":
    case "dbt_pay": {
      const fee = step === "epic_pay" ? data.epicVerify : data.dbtCheck;
      return fee?.url ? [paymentWaitMessage(step === "epic_pay" ? "epic" : "dbt", fee.url)] : [];
    }
    case "pincode":
      return [prefix("पिन कोड 6 अंकों का होता है, जैसे *226001*। दोबारा लिखें।")];
    case "pin_confirm":
      return [askPincode()];
    case "district":
      return [prefix("ज़िले का नाम लिखें, जैसे *Lucknow*।")];
    case "block":
      return [askBlock(data)];
    case "block_text":
      return [prefix("तहसील / ब्लॉक का नाम लिखें।")];
    case "vidhan_sabha":
      return [askVidhanSabha()];
    case "address":
      return [prefix("पूरा पता थोड़ा और विस्तार से लिखें (कम से कम गाँव / मोहल्ला और डाकघर)।")];
    case "marital":
      return [askMarital()];
    case "category":
      return [askCategory()];
    case "confirm":
      return [confirmMessage(data)];
    default:
      return [];
  }
}

/* ── Decision ──────────────────────────────────────────────────────────── */

function next(input: KamalInput, step: KamalStep, data: KamalData, retries = 0): KamalState {
  const iso = input.now.toISOString();
  return {
    step,
    retries,
    data,
    startedAt: input.state?.startedAt ?? iso,
    updatedAt: iso,
    ...(input.state?.leadId && step === "done" ? { leadId: input.state.leadId } : {}),
  };
}

function send(
  input: KamalInput,
  messages: KamalMessage[],
  step: KamalStep,
  data: KamalData,
  extra: { handoff?: boolean; effects?: Extract<KamalDecision, { action: "send" }>["effects"] } = {},
): KamalDecision {
  return { action: "send", messages, nextState: next(input, step, data), handoff: extra.handoff ?? false, ...(extra.effects ? { effects: extra.effects } : {}) };
}

function start(input: KamalInput): KamalDecision {
  const iso = input.now.toISOString();
  return {
    action: "send",
    messages: introMessages(),
    nextState: { step: "eligible", retries: 0, data: {}, startedAt: iso, updatedAt: iso },
    handoff: false,
  };
}

/** A wrong answer: ask again once, then hand the chat to the team. */
function retry(input: KamalInput, state: KamalState): KamalDecision {
  if (state.retries >= 2) {
    return {
      action: "send",
      messages: [text("लगता है कुछ दिक्कत आ रही है 🙏 हमारी टीम जल्दी ही आपको यहीं जवाब देगी।")],
      nextState: { ...next(input, state.step, state.data, state.retries + 1), step: "stopped" },
      handoff: true,
    };
  }
  return {
    action: "send",
    messages: retryMessage(state.step, state.data, input.waNumber),
    nextState: next(input, state.step, state.data, state.retries + 1),
    handoff: false,
  };
}

/** Where the form goes after the EPIC question. */
const afterEpic = (input: KamalInput, data: KamalData) => send(input, [askPincode()], "pincode", data);
/** Where the form goes after the DBT question. */
const afterDbt = (input: KamalInput, data: KamalData) => send(input, [confirmMessage(data)], "confirm", data);

function feeAnswer(input: KamalInput, state: KamalState, kind: KamalFeeKind): KamalDecision {
  const t = String(input.text ?? "");
  const wantsPay = input.replyId === (kind === "epic" ? KAMAL_IDS.epicPay : KAMAL_IDS.dbtPay) || RE_YES.test(t);
  const skips = input.replyId === (kind === "epic" ? KAMAL_IDS.epicSkip : KAMAL_IDS.dbtSkip) || RE_NO.test(t);
  const key = kind === "epic" ? "epicVerify" : "dbtCheck";
  if (wantsPay) {
    const data = { ...state.data, [key]: { status: "offered" } satisfies KamalFeeState };
    return send(input, [], kind === "epic" ? "epic_pay" : "dbt_pay", data, {
      effects: { createPaymentLink: { kind, amount: KAMAL_FEES[kind] } },
    });
  }
  if (skips) {
    const data = { ...state.data, [key]: { status: "skipped" } satisfies KamalFeeState };
    return kind === "epic" ? afterEpic(input, data) : afterDbt(input, data);
  }
  return retry(input, state);
}

function paymentAnswer(input: KamalInput, state: KamalState, kind: KamalFeeKind): KamalDecision {
  const key = kind === "epic" ? "epicVerify" : "dbtCheck";
  const fee = state.data[key];
  const goOn = (status: KamalFeeState["status"]) => {
    const data = { ...state.data, [key]: { ...fee, status } };
    return kind === "epic" ? afterEpic(input, data) : afterDbt(input, data);
  };
  if (input.replyId === KAMAL_IDS.payLater || RE_NO.test(String(input.text ?? ""))) {
    // A link that was sent but not paid stays "unpaid" so the team can ask.
    return goOn(fee?.linkId ? "unpaid" : "skipped");
  }
  if (input.replyId === KAMAL_IDS.paid || RE_PAID.test(String(input.text ?? ""))) {
    if (input.payment === "paid") {
      const after = goOn("paid");
      return after.action === "send" ? { ...after, messages: [text("✅ पेमेंट मिल गया, धन्यवाद!"), ...after.messages] } : after;
    }
    if (input.payment === "unknown") {
      // Razorpay could not be asked: trust the person, the team checks the payment.
      return goOn("unpaid");
    }
    return {
      action: "send",
      messages: [
        text("⏳ अभी पेमेंट नहीं दिखा। पेमेंट पूरा होने में 1–2 मिनट लग सकते हैं, फिर *पेमेंट हो गया* दबाएँ।"),
        ...(fee?.url ? [paymentWaitMessage(kind, fee.url)] : []),
      ],
      nextState: next(input, state.step, state.data, state.retries + 1),
      handoff: false,
    };
  }
  return retry(input, state);
}

function pincodeAnswer(input: KamalInput, state: KamalState): KamalDecision {
  const pin = parsePincode(input.text);
  if (!pin) return retry(input, state);
  const lookup = input.pin;
  if (!lookup || !lookup.ok) {
    if (lookup && lookup.reason === "not_found") {
      const again = retry(input, state);
      return again.action === "send" && again.nextState.step === "pincode"
        ? { ...again, messages: [text("⚠️ यह पिन कोड नहीं मिला। दोबारा ध्यान से लिखें।")] }
        : again;
    }
    return send(input, [askDistrict()], "district", { ...state.data, pincode: pin });
  }
  const data: KamalData = {
    ...state.data,
    pincode: pin,
    state: lookup.state,
    district: lookup.district,
    blocks: lookup.blocks,
    postOffice: lookup.postOffices[0],
  };
  if (!/uttar\s*pradesh/i.test(lookup.state)) return send(input, [pinConfirm(lookup, pin)], "pin_confirm", data);
  return send(input, [askBlock(data)], data.blocks?.length ? "block" : "block_text", data);
}

function blockAnswer(input: KamalInput, state: KamalState): KamalDecision {
  const blocks = state.data.blocks ?? [];
  if (input.replyId === KAMAL_IDS.blockOther) return send(input, [askBlockText(state.data)], "block_text", state.data);
  if (input.replyId?.startsWith(KAMAL_IDS.blockPrefix)) {
    const chosen = blocks[Number(input.replyId.slice(KAMAL_IDS.blockPrefix.length))];
    if (chosen) return send(input, [askVidhanSabha()], "vidhan_sabha", { ...state.data, block: chosen });
  }
  const typed = parsePlace(input.text, 2, 80);
  if (typed) return send(input, [askVidhanSabha()], "vidhan_sabha", { ...state.data, block: typed });
  return retry(input, state);
}

function optionAnswer<T extends { id: string; title: string }>(
  input: KamalInput,
  options: readonly T[],
  prefix: string,
): T | null {
  if (input.replyId?.startsWith(prefix)) return options.find((o) => o.id === input.replyId!.slice(prefix.length)) ?? null;
  const t = String(input.text ?? "").trim().toLowerCase();
  if (!t) return null;
  return options.find((o) => o.id === t || o.title.toLowerCase().startsWith(t) || o.title.toLowerCase() === t) ?? null;
}

function stepAnswer(input: KamalInput, state: KamalState): KamalDecision {
  const t = input.text;
  const data = state.data;
  switch (state.step) {
    case "eligible":
      if (input.replyId === KAMAL_IDS.eligibleYes || RE_YES.test(String(t ?? ""))) return send(input, [askName()], "name", data);
      if (input.replyId === KAMAL_IDS.eligibleNo || RE_NO.test(String(t ?? ""))) return send(input, [ineligibleMessage()], "stopped", data);
      return retry(input, state);
    case "name": {
      const name = parseCustomerName(t);
      return name ? send(input, [askMobile(input.waNumber)], "mobile", { ...data, name }) : retry(input, state);
    }
    case "mobile": {
      const mobile = input.replyId === KAMAL_IDS.sameMobile ? parseMobile(input.waNumber) : parseMobile(t);
      return mobile ? send(input, [askAadhaar()], "aadhaar", { ...data, mobile }) : retry(input, state);
    }
    case "aadhaar": {
      const aadhaar = parseAadhaar(t);
      return aadhaar ? send(input, [askEpic()], "epic", { ...data, aadhaar }) : retry(input, state);
    }
    case "epic": {
      const epic = parseEpic(t);
      return epic ? send(input, [epicOffer()], "epic_offer", { ...data, epic }) : retry(input, state);
    }
    case "epic_offer":
      return feeAnswer(input, state, "epic");
    case "epic_pay":
      return paymentAnswer(input, state, "epic");
    case "pincode":
      return pincodeAnswer(input, state);
    case "pin_confirm":
      if (input.replyId === KAMAL_IDS.pinOk || RE_YES.test(String(t ?? ""))) {
        return send(input, [askBlock(data)], data.blocks?.length ? "block" : "block_text", data);
      }
      if (input.replyId === KAMAL_IDS.pinRetry || RE_NO.test(String(t ?? ""))) {
        return send(input, [askPincode()], "pincode", { ...data, pincode: undefined, state: undefined, district: undefined, blocks: undefined });
      }
      if (parsePincode(t)) return pincodeAnswer(input, { ...state, step: "pincode" });
      return retry(input, state);
    case "district": {
      const district = parsePlace(t, 3, 40);
      return district ? send(input, [askBlockText({ ...data, district })], "block_text", { ...data, district }) : retry(input, state);
    }
    case "block":
    case "block_text":
      return blockAnswer(input, state);
    case "vidhan_sabha": {
      if (input.replyId === KAMAL_IDS.acUnknown || /^(pata nahi|nahi pata|पता नहीं)/i.test(String(t ?? "").trim())) {
        return send(input, [askAddress()], "address", { ...data, vidhanSabha: undefined });
      }
      const ac = parsePlace(t, 2, 60);
      return ac ? send(input, [askAddress()], "address", { ...data, vidhanSabha: ac }) : retry(input, state);
    }
    case "address": {
      const address = parsePlace(t, 8, 300);
      return address ? send(input, [askMarital()], "marital", { ...data, address }) : retry(input, state);
    }
    case "marital": {
      const chosen = optionAnswer(input, MARITAL_OPTIONS, KAMAL_IDS.maritalPrefix);
      return chosen ? send(input, [askCategory()], "category", { ...data, marital: chosen.id }) : retry(input, state);
    }
    case "category": {
      const chosen = optionAnswer(input, CATEGORY_OPTIONS, KAMAL_IDS.categoryPrefix);
      return chosen ? send(input, [dbtOffer()], "dbt_offer", { ...data, category: chosen.id }) : retry(input, state);
    }
    case "dbt_offer":
      return feeAnswer(input, state, "dbt");
    case "dbt_pay":
      return paymentAnswer(input, state, "dbt");
    case "confirm":
      if (input.replyId === KAMAL_IDS.confirm || RE_YES.test(String(t ?? "")) || /^(jama|submit|जमा)/i.test(String(t ?? "").trim())) {
        if (state.leadId) return send(input, [alreadyDoneMessage()], "done", data);
        return send(input, [doneMessage(data.name)], "done", data, { effects: { saveLead: true } });
      }
      if (input.replyId === KAMAL_IDS.restart || /^(phir se|dobara|restart|फिर से)/i.test(String(t ?? "").trim())) {
        return send(input, [askName()], "name", {});
      }
      return retry(input, state);
    case "done":
      return send(input, [alreadyDoneMessage()], "stopped", data);
    case "stopped":
      return { action: "none", reason: "kamal_stopped" };
  }
}

/** The form is under way (not finished, not stopped). */
export function isKamalActive(state: KamalState | null): boolean {
  return Boolean(state && state.step !== "stopped");
}

/**
 * Decide the bot's reply for the Kamal Yojana form, or `none` when this
 * message is not part of it (then the regular WhatsApp bot answers).
 */
export function decideKamalReply(input: KamalInput): KamalDecision {
  if (input.isFlowSubmission) return { action: "none", reason: "flow_submission" };
  if (input.optedOut) return { action: "none", reason: "opted_out" };
  if (input.staffRepliedRecently) return { action: "none", reason: "staff_active" };

  const state = input.state;
  const t = input.text;
  // The Kamal ad itself counts, whatever the first message says ("Hi").
  const trigger = isKamalTrigger(t, input.replyId) || (!isKamalActive(state) && RE_TRIGGER.test(String(input.adText ?? "")));

  // A fresh "kamal" always starts (again), unless the form is mid-way and
  // the person simply mentions the scheme name in an answer.
  if (trigger && (!isKamalActive(state) || state?.step === "done" || input.replyId === KAMAL_IDS.start)) {
    return start(input);
  }
  if (!isKamalActive(state) || !state) return { action: "none", reason: "not_in_form" };

  // Leaving the form: menu goes back to the regular bot, team hands over.
  if (RE_EXIT.test(String(t ?? ""))) {
    return { action: "none", reason: "exit_to_menu" };
  }
  if (RE_HUMAN.test(String(t ?? "")) || /^\s*team\s*$/i.test(String(t ?? ""))) {
    return send(input, [handoffMessage()], "stopped", state.data, { handoff: true });
  }
  if (input.type !== "text" && input.type !== "interactive" && input.type !== "button") {
    return {
      action: "send",
      messages: [text("कृपया जवाब *लिखकर* भेजें 🙏 (फ़ोटो / आवाज़ वाला मैसेज यहाँ नहीं पढ़ा जाता)।"), ...retryMessage(state.step, state.data, input.waNumber)],
      nextState: next(input, state.step, state.data, state.retries),
      handoff: false,
    };
  }
  return stepAnswer(input, state);
}

/** The step whose answer needs a PIN code lookup first, and the PIN to look up. */
export function pinToLookUp(state: KamalState | null, text: string | null): string | null {
  if (!state || (state.step !== "pincode" && state.step !== "pin_confirm")) return null;
  return parsePincode(text);
}

/** The fee link to ask Razorpay about, when the person says they paid. */
export function paymentToCheck(state: KamalState | null, text: string | null, replyId: string | null): { kind: KamalFeeKind; linkId: string } | null {
  if (!state || (state.step !== "epic_pay" && state.step !== "dbt_pay")) return null;
  if (replyId !== KAMAL_IDS.paid && !RE_PAID.test(String(text ?? ""))) return null;
  const kind: KamalFeeKind = state.step === "epic_pay" ? "epic" : "dbt";
  const linkId = (kind === "epic" ? state.data.epicVerify : state.data.dbtCheck)?.linkId;
  return linkId ? { kind, linkId } : null;
}

/** Read a stored form state, tolerating anything malformed. */
export function readKamalState(metadata: unknown): KamalState | null {
  const raw = metadata && typeof metadata === "object" ? (metadata as Record<string, unknown>).kamal_yojana : null;
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const steps: KamalStep[] = [
    "eligible", "name", "mobile", "aadhaar", "epic", "epic_offer", "epic_pay", "pincode", "pin_confirm",
    "district", "block", "block_text", "vidhan_sabha", "address", "marital", "category", "dbt_offer",
    "dbt_pay", "confirm", "done", "stopped",
  ];
  if (!steps.includes(r.step as KamalStep)) return null;
  const data = r.data && typeof r.data === "object" ? (r.data as KamalData) : {};
  return {
    step: r.step as KamalStep,
    retries: Number.isFinite(Number(r.retries)) ? Math.max(0, Number(r.retries)) : 0,
    data,
    startedAt: typeof r.startedAt === "string" ? r.startedAt : new Date(0).toISOString(),
    updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : new Date(0).toISOString(),
    ...(typeof r.leadId === "string" ? { leadId: r.leadId } : {}),
  };
}

/** One row for the team's Google Sheet (full Aadhaar: the team fills the form). */
export const KAMAL_SHEET_HEADERS = [
  "Date (IST)", "Name", "Mobile", "WhatsApp", "Aadhaar", "EPIC", "EPIC verify (₹5)", "PIN code", "District",
  "Tehsil / Block", "Vidhan Sabha", "Address", "Marital status", "Category", "DBT check (₹20)", "Status", "Lead ID",
];

export function kamalSheetRow(data: KamalData, waNumber: string, leadId: string, now: Date): string[] {
  const ist = new Date(now.getTime() + 330 * 60 * 1000).toISOString().replace("T", " ").slice(0, 16);
  const fee = (f?: KamalFeeState) => (f?.status === "paid" ? "Paid" : f?.status === "unpaid" ? "Unpaid (link sent)" : "No");
  return [
    ist,
    data.name ?? "",
    data.mobile ?? "",
    waNumber,
    data.aadhaar ?? "",
    data.epic ?? "",
    fee(data.epicVerify),
    data.pincode ?? "",
    data.district ?? "",
    data.block ?? "",
    data.vidhanSabha ?? "",
    data.address ?? "",
    MARITAL_OPTIONS.find((o) => o.id === data.marital)?.label ?? "",
    CATEGORY_OPTIONS.find((o) => o.id === data.category)?.label ?? "",
    fee(data.dbtCheck),
    "New (WhatsApp bot)",
    leadId,
  ];
}
