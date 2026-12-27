/**
 * CM KAMAL Yojana WhatsApp form — the pure part: what to ask next, how to read
 * each answer, and the next state.
 *
 * A woman (or someone for her) taps the Kamal Yojana ad, lands on WhatsApp
 * and the bot collects what the team needs to fill her form: name, mobile,
 * Aadhaar, Voter ID (EPIC), PIN code (gives the district), tehsil, village or
 * mohalla, marital status (and husband's name), and category. Two optional
 * paid checks (EPIC verification ₹5, DBT bank check ₹20) go through a
 * Razorpay link; saying no never stops the form, because filling it is free.
 *
 * Messages are short and most answers are one tap: buttons wherever three
 * choices are enough, a list only for tehsils.
 *
 * Nothing here talks to Meta, Razorpay, the PIN code service or the database
 * (see kamal-bot.ts). The IO layer looks things up first and passes the
 * answers in (`pin`, `payment`), then carries out the decision's effects.
 */

import { parseCustomerName } from "@/lib/whatsapp/journey-core";
import { upTehsils } from "@/lib/whatsapp/kamal-tehsils";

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
  maritalPrefix: "km_mar_",
  maritalMore: "km_mar_more",
  categoryPrefix: "km_cat_",
  categoryMore: "km_cat_more",
} as const;

export const MARITAL_OPTIONS = [
  { id: "married", title: "विवाहित", label: "Married" },
  { id: "unmarried", title: "अविवाहित", label: "Unmarried" },
  { id: "widow", title: "विधवा", label: "Widow" },
  { id: "divorced", title: "तलाकशुदा / परित्यक्ता", label: "Divorced/Separated" },
] as const;

export const CATEGORY_OPTIONS = [
  { id: "obc", title: "OBC", label: "OBC" },
  { id: "sc", title: "SC", label: "SC" },
  { id: "general", title: "General", label: "General" },
  { id: "ews", title: "EWS", label: "EWS" },
  { id: "st", title: "ST", label: "ST" },
] as const;

const FOOTER = "DigiConnect Dukan";

/* ── Types ─────────────────────────────────────────────────────────────── */

export type KamalStep =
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
  | "village"
  | "marital"
  | "husband"
  | "category"
  | "dbt_offer"
  | "dbt_pay"
  | "done"
  | "stopped";

const STEPS: KamalStep[] = [
  "name", "mobile", "aadhaar", "epic", "epic_offer", "epic_pay", "pincode", "pin_confirm", "district",
  "block", "block_text", "village", "marital", "husband", "category", "dbt_offer", "dbt_pay", "done", "stopped",
];

/** Steps of the first version of the form, read as the step that replaced them. */
const OLD_STEPS: Record<string, KamalStep> = {
  eligible: "name",
  vidhan_sabha: "village",
  address: "village",
  confirm: "dbt_offer",
};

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
  /** She has no voter ID yet: the team helps her get one before the form. */
  noEpic?: boolean;
  pincode?: string;
  state?: string;
  district?: string;
  /** Tehsils offered in the list, in order (reply ids point into this). */
  blocks?: string[];
  /** The tehsil. */
  block?: string;
  postOffice?: string;
  /** Village or mohalla. */
  address?: string;
  marital?: string;
  husband?: string;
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
  /** Set once the lead is saved, so it is never saved twice. */
  leadId?: string;
  /** Reminders sent for this form so far; there are at most KAMAL_MAX_REMINDERS. */
  reminders?: number;
  /** When the last reminder went out. */
  remindedAt?: string;
  /** Stopped after wrong answers at this step: a right answer next picks it up again. */
  resumeStep?: KamalStep;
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
/** "Is this a loan?": many people read the ad as one. */
const RE_LOAN = /(\bloan\b|\blon\b|लोन|ऋण|\bkarz|\bkarj|कर्ज|क़र्ज़)/i;
/** "My Aadhaar has no mobile linked": the OTP cannot reach her yet. */
const RE_NOT_LINKED = /(link|लिंक|जुड़ा|जुडा|जुड़|जुड|लगा|laga|chadh|चढ़|चढ)/i;
const RE_NOT = /(nahi|nahin|nhi|nai|नहीं|नही|नई|\bna\b|\bno\b|not)/i;
/** "No (voter card)": short, no number in it. */
const RE_NO_CARD = /^\s*(\S+\s+){0,4}?(nahi|nahin|nhi|nai|nah|nahi?n?|na|no|not|नहीं|नही|ना)\b[\s\S]{0,25}$/i;
/** Her form is already filled: she wants its status, or the money. */
const RE_STATUS =
  /(status|stutas|statas|स्थिति|स्टेटस|bhar (chuka|chuki|gaya|gya|diya|di)|bhara (ja )?chuka|fill ho|ho (gaya|gya|chuka)|हो गया|भर (चुका|दिया|गया)|reject|रिजेक्ट|paise?\s*(kab|milenge|aaye|aayega)|पैसे? (कब|मिलेंगे)|dbt[\s\S]{0,20}check|check[\s\S]{0,20}dbt|adhura (nhi|nahi)|kist|installment|किस्त)/i;
/** Another scheme or job form, not this one. */
const RE_OTHER_SERVICE =
  /(\b(railway|rrb|grade\s*d|shadi|anudan|silai|selai|selae|silae|machine|masen|pension|ration|ayushman|kisan|scholarship|chhatravriti|awas|naukri)\b|शादी अनुदान|सिलाई|मशीन|पेंशन|राशन कार्ड|आयुष्मान|छात्रवृत्ति|आवास योजना|नौकरी)/i;
/** "Tomorrow", "not with me now": she will answer later. */
const RE_LATER =
  /(\bkal\b|\bkl\b|\bkaal\b|कल|baad (me|mein|m)|बाद में|abhi (nahi|nhi|nai|na)\b|अभी नहीं|(pass|paas|pas) (nahi|nhi|nai)|पास नहीं|ghar (pe|pr|par) (nahi|nhi|nai)|घर पर नहीं)/i;
/** The Click-to-WhatsApp ad's ready-made first message, sent again. */
const RE_AD_GREETING = /^\s*(hello! can i get more info on this\?|नमस्ते! क्या मुझे इस बारे में और पता चल सकता है\?)\s*$/i;
/** "Yes, this number" typed instead of tapped. */
const RE_SAME_NUMBER = /^\s*(yahi|yhi|yehi|yahi\s*hai|same|isi|is\s*(par|pr|pe)|ispe|yeh?\s*(hi|wala)|haa?n?|han\s*ji|ji|ji\s*haan|yes|ok|okay)\b[\s\S]{0,20}$/i;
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

/** Why a typed Aadhaar number was not accepted, said so she can fix it. */
export function aadhaarProblem(text: string | null): string {
  const digits = asciiDigits(String(text ?? "")).replace(/\D/g, "");
  if (!digits) return "आधार कार्ड पर लिखा *12 अंकों* का नंबर लिखें।";
  if (digits.length !== 12) return `आधार नंबर *12 अंकों* का होता है, आपने *${digits.length}* अंक लिखे हैं। कार्ड देखकर दोबारा लिखें।`;
  return "लगता है *कोई एक अंक गलत* है। आधार कार्ड देखकर ध्यान से दोबारा लिखें।";
}

/** Why a typed EPIC number was not accepted, said so she can fix it. */
export function epicProblem(text: string | null): string {
  const t = asciiDigits(String(text ?? "")).replace(/\s+/g, "");
  const example = "3 अंग्रेज़ी अक्षर + 7 अंक, जैसे *ABC1234567*";
  if (/[\u0900-\u097F]/.test(t)) return `EPIC नंबर *अंग्रेज़ी* अक्षरों में लिखें: ${example}।`;
  const letters = t.match(/[A-Za-z]/g)?.length ?? 0;
  const digits = t.match(/\d/g)?.length ?? 0;
  if (!letters && !digits) return `वोटर कार्ड पर लिखा EPIC नंबर लिखें: ${example}।`;
  return `EPIC नंबर में ${example} होते हैं। आपने *${letters}* अक्षर और *${digits}* अंक लिखे हैं। कार्ड देखकर दोबारा लिखें।`;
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

/** Words people send that are not names ("ok", "test", "kkkk"). */
const NOT_A_NAME = /^(ok|okay|oky|but|test|testing|hello|hii+|hey|thik|theek|done|yes|no|haan|nahi|abc|xyz|asdf|name|naam|mahila|madam|sir)$/i;
/** Words of a sentence, not of a name: "Free machine ka Yojana", "Form ho Gaya H". */
const SENTENCE_WORD =
  /^(ka|ki|ke|ko|se|me|mein|par|pr|hai|h|he|hain|ho|hua|gaya|gya|kaise|kya|kab|kyu|mera|meri|mujhe|hum|form|from|faram|yojana|yojna|scheme|check|status|dbt|bharna|bhar|karna|krna|kare|kre|fill|free|machine|grade|railway|loan|apply|aadhar|aadhaar|adhar|number|card|chahiye|batao|bataye|jankari|info|wala|wali|liye|bhaiya|bhai|kamalyojna|cmkamalyojna)$/i;

/** A person's name for the form: a real-looking name, not "Okay But" or "Kkkk". */
export function parsePersonName(text: string | null): string | null {
  const name = parseCustomerName(text);
  if (!name) return null;
  const words = name.split(" ");
  if (words.some((w) => NOT_A_NAME.test(w.replace(/[.'-]/g, "")))) return null;
  if (words.length > 5 || words.some((w) => SENTENCE_WORD.test(w.replace(/[.'-]/g, "")))) return null;
  // The same letter over and over ("Kkkk", "aaaa") is not a name.
  if (words.some((w) => /^(\p{L})\1{2,}$/iu.test(w))) return null;
  if ((name.match(/\p{L}/gu)?.length ?? 0) < 3) return null;
  return name;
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
      action: {
        buttons: items.slice(0, 3).map((b) => ({
          type: "reply",
          reply: { id: b.id, title: b.title.length <= 20 ? b.title : `${b.title.slice(0, 19)}…` },
        })),
      },
    },
  };
}

function list(body: string, button: string, rows: Array<{ id: string; title: string }>): KamalMessage {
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
            })),
          },
        ],
      },
    },
  };
}

const askName = () =>
  text(
    "*CM KAMAL योजना* फ़ॉर्म, भरवाना *FREE* है।\n" +
      "_DigiConnect Dukan निजी सेवा केंद्र है, सरकारी विभाग नहीं।_\n\n" +
      "आवेदक महिला का *पूरा नाम* लिखें (आधार जैसा)।",
  );

function askMobile(waNumber: string): KamalMessage {
  const mobile = parseMobile(waNumber);
  if (!mobile) return text("आधार से जुड़ा *मोबाइल नंबर* लिखें (OTP इसी पर आएगा)।");
  return buttons(`आधार से जुड़ा *मोबाइल नंबर* (OTP इसी पर आएगा)।\n\n${mobile} है तो बटन दबाएँ, नहीं तो नंबर लिखें।`, [
    { id: KAMAL_IDS.sameMobile, title: "यही नंबर है" },
  ]);
}

const askAadhaar = () => text("*आधार नंबर* (12 अंक) लिखें।");

const askEpic = () => text("*वोटर ID (EPIC) नंबर* लिखें, जैसे ABC1234567।");

const epicOffer = () =>
  buttons(`EPIC चालू है या नहीं, चेक करवाएँ?\nफ़ीस *₹${KAMAL_FEES.epic}* (ज़रूरी नहीं)।`, [
    { id: KAMAL_IDS.epicPay, title: `हाँ, ₹${KAMAL_FEES.epic} में चेक` },
    { id: KAMAL_IDS.epicSkip, title: "नहीं, EPIC चालू है" },
  ]);

const dbtOffer = () =>
  buttons(`पैसा आधार से जुड़े (DBT) बैंक खाते में आता है। खाता चेक करवाएँ?\nफ़ीस *₹${KAMAL_FEES.dbt}* (ज़रूरी नहीं)।`, [
    { id: KAMAL_IDS.dbtPay, title: `हाँ, ₹${KAMAL_FEES.dbt} में चेक` },
    { id: KAMAL_IDS.dbtSkip, title: "नहीं" },
  ]);

/** After a link is sent: tap when paid, or carry on without it. */
export function paymentWaitMessage(kind: KamalFeeKind, url: string): KamalMessage {
  return buttons(`*₹${KAMAL_FEES[kind]}* यहाँ भरें (UPI):\n${url}\n\nभरने के बाद *पेमेंट हो गया* दबाएँ।`, [
    { id: KAMAL_IDS.paid, title: "पेमेंट हो गया" },
    { id: KAMAL_IDS.payLater, title: "बिना फ़ीस आगे" },
  ]);
}

export function paymentLinkFailedMessage(): KamalMessage {
  return text("पेमेंट लिंक अभी नहीं बना। फ़ॉर्म बिना फ़ीस आगे बढ़ रहा है, टीम कॉल पर देख लेगी।");
}

const askPincode = () => text("घर का *पिन कोड* लिखें।");

const pinConfirm = (lookup: Extract<PinLookup, { ok: true }>, pin: string) =>
  buttons(`पिन ${pin}: *${lookup.district}, ${lookup.state}*।\nयोजना सिर्फ़ UP के लिए है। पिन सही है?`, [
    { id: KAMAL_IDS.pinOk, title: "हाँ, सही है" },
    { id: KAMAL_IDS.pinRetry, title: "दूसरा पिन कोड" },
  ]);

const askDistrict = () => text("अपने *ज़िले* का नाम लिखें।");

/**
 * Tehsils to offer. A known UP district gives its full list, with the ones
 * India Post names for this PIN first; otherwise India Post's names alone.
 * At most 9, so the 10th row can be "other".
 */
export function tehsilOptions(district: string | undefined, pinBlocks: string[] = []): string[] {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
  const known = upTehsils(district);
  if (known.length) {
    const pins = pinBlocks.map(norm).filter((b) => b.length >= 4);
    const nearby = (t: string) => pins.some((b) => norm(t).startsWith(b.slice(0, 5)) || b.startsWith(norm(t).slice(0, 5)));
    return [...known.filter(nearby), ...known.filter((t) => !nearby(t))].slice(0, 9);
  }
  const seen = new Set<string>();
  return pinBlocks
    .map((b) => b.replace(/\s*\*+\s*$/, "").trim())
    .filter((b) => b && !seen.has(norm(b)) && seen.add(norm(b)))
    .slice(0, 9);
}

function askBlock(data: KamalData): KamalMessage {
  const blocks = data.blocks ?? [];
  if (!blocks.length) return askBlockText(data);
  const body = `ज़िला: *${data.district}*\nअपनी *तहसील* चुनें।`;
  const other = { id: KAMAL_IDS.blockOther, title: "दूसरी (लिखें)" };
  // Two choices or fewer: buttons, one tap.
  if (blocks.length <= 2) return buttons(body, [...blocks.map((b, i) => ({ id: `${KAMAL_IDS.blockPrefix}${i}`, title: b })), other]);
  return list(body, "तहसील चुनें", [...blocks.map((b, i) => ({ id: `${KAMAL_IDS.blockPrefix}${i}`, title: b })), other]);
}

const askBlockText = (data: KamalData) =>
  text(`${data.district ? `ज़िला: *${data.district}*\n` : ""}अपनी *तहसील* का नाम लिखें।`);

const askVillage = () => text("अपने *गाँव या मोहल्ले* का नाम लिखें।");

const askMarital = () =>
  buttons("*वैवाहिक स्थिति*?", [
    { id: `${KAMAL_IDS.maritalPrefix}married`, title: "विवाहित" },
    { id: `${KAMAL_IDS.maritalPrefix}unmarried`, title: "अविवाहित" },
    { id: KAMAL_IDS.maritalMore, title: "विधवा / अन्य" },
  ]);

const askMaritalMore = () =>
  buttons("*वैवाहिक स्थिति*?", [
    { id: `${KAMAL_IDS.maritalPrefix}widow`, title: "विधवा" },
    { id: `${KAMAL_IDS.maritalPrefix}divorced`, title: "तलाकशुदा/परित्यक्ता" },
  ]);

const askHusband = () => text("*पति का नाम* लिखें।");

const askCategory = () =>
  buttons("*वर्ग*?", [
    { id: `${KAMAL_IDS.categoryPrefix}obc`, title: "OBC" },
    { id: `${KAMAL_IDS.categoryPrefix}sc`, title: "SC" },
    { id: KAMAL_IDS.categoryMore, title: "General / EWS / ST" },
  ]);

const askCategoryMore = () =>
  buttons("*वर्ग*?", [
    { id: `${KAMAL_IDS.categoryPrefix}general`, title: "General" },
    { id: `${KAMAL_IDS.categoryPrefix}ews`, title: "EWS" },
    { id: `${KAMAL_IDS.categoryPrefix}st`, title: "ST" },
  ]);

function feeLine(fee: KamalFeeState | undefined): string {
  return fee?.status === "paid" ? "फ़ीस भरी ✅" : fee?.status === "unpaid" ? "फ़ीस बाकी" : "नहीं";
}

/** The answers in a few lines, Aadhaar masked. */
export function summaryText(data: KamalData): string {
  const marital = MARITAL_OPTIONS.find((o) => o.id === data.marital)?.title ?? "-";
  const category = CATEGORY_OPTIONS.find((o) => o.id === data.category)?.title ?? "-";
  return [
    `${data.name ?? "-"} · ${data.mobile ?? "-"}`,
    `आधार ${data.aadhaar ? maskAadhaar(data.aadhaar) : "-"} · EPIC ${data.epic ?? (data.noEpic ? "नहीं है" : "-")}`,
    `${data.address ?? "-"}, ${data.block ?? "-"}, ${data.district ?? "-"} ${data.pincode ?? ""}`.trim(),
    `${marital}${data.husband ? ` (पति: ${data.husband})` : ""} · ${category}`,
    `EPIC चेक: ${feeLine(data.epicVerify)} · DBT चेक: ${feeLine(data.dbtCheck)}`,
  ].join("\n");
}

/** Stands in the final message for the Track ID, known only once the form is saved. */
export const TRACK_ID_SLOT = "{{TRACK_ID}}";

/** Put the Track ID into the final message (or drop the slot if there is none). */
export function fillTrackId(message: KamalMessage, trackId: string | null): KamalMessage {
  if (message.kind !== "text" || !message.body.includes(TRACK_ID_SLOT)) return message;
  const body = trackId ? message.body.replace(TRACK_ID_SLOT, trackId) : message.body.replace(` Track ID: *${TRACK_ID_SLOT}*`, "");
  return { kind: "text", body };
}

function doneMessage(data: KamalData): KamalMessage {
  const callers = KAMAL_CALLERS.map((c) => `${c.name} ${c.phone}`).join("\n");
  return text(
    `✅ जानकारी मिल गई। Track ID: *${TRACK_ID_SLOT}*\n${summaryText(data)}\n\n` +
      `OTP के लिए इनमें से किसी नंबर से कॉल आएगी:\n${callers}\n\n` +
      "⚠️ इनके अलावा किसी को OTP या बैंक PIN न दें। कुछ गलत है तो *team* लिखें।",
  );
}

const handoffMessage = () => text("ठीक है, टीम जल्दी यहीं जवाब देगी। फ़ॉर्म फिर से भरने के लिए *kamal* लिखें।");

const alreadyDoneMessage = () =>
  text("आपका फ़ॉर्म टीम को मिल चुका है, कॉल जल्दी आएगी। दूसरी महिला का फ़ॉर्म: *kamal* लिखें। सवाल: *team* लिखें।");

function retryMessage(step: KamalStep, data: KamalData, waNumber: string): KamalMessage[] {
  const warn = (hint: string) => text(`⚠️ ${hint}`);
  switch (step) {
    case "name":
      return [warn("सिर्फ़ नाम लिखें, जैसे *Sunita Devi*।")];
    case "mobile":
      return [warn("10 अंकों का मोबाइल नंबर लिखें।"), askMobile(waNumber)];
    case "aadhaar":
      return [warn("आधार नंबर सही नहीं है। 12 अंक दोबारा लिखें।")];
    case "epic":
      return [warn("EPIC नंबर वोटर कार्ड जैसा लिखें, जैसे *ABC1234567*।")];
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
      return [warn("पिन कोड 6 अंकों का होता है, जैसे *285001*।")];
    case "pin_confirm":
      return [askPincode()];
    case "district":
      return [warn("ज़िले का नाम लिखें, जैसे *Jalaun*।")];
    case "block":
      return [askBlock(data)];
    case "block_text":
      return [warn("तहसील का नाम लिखें।")];
    case "village":
      return [warn("गाँव या मोहल्ले का नाम लिखें।")];
    case "marital":
      return [askMarital()];
    case "husband":
      return [warn("पति का नाम लिखें, जैसे *Ramesh Kumar*।")];
    case "category":
      return [askCategory()];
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
    ...(input.state?.reminders ? { reminders: input.state.reminders } : {}),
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
    messages: [askName()],
    nextState: { step: "name", retries: 0, data: {}, startedAt: iso, updatedAt: iso },
    handoff: false,
  };
}

/** A wrong answer: ask again twice, then hand the chat to the team. */
function retry(input: KamalInput, state: KamalState, messages?: KamalMessage[]): KamalDecision {
  if (state.retries >= 2) {
    return {
      action: "send",
      messages: [text("कुछ दिक्कत आ रही है, टीम जल्दी यहीं जवाब देगी।")],
      nextState: { ...next(input, state.step, state.data, state.retries + 1), step: "stopped", resumeStep: state.step },
      handoff: true,
    };
  }
  return {
    action: "send",
    messages: messages ?? retryMessage(state.step, state.data, input.waNumber),
    nextState: next(input, state.step, state.data, state.retries + 1),
    handoff: false,
  };
}

/** Where the form goes after the EPIC question. */
const afterEpic = (input: KamalInput, data: KamalData) => send(input, [askPincode()], "pincode", data);

/** The DBT question is the last one: save the form and say what happens next. */
function finish(input: KamalInput, data: KamalData): KamalDecision {
  if (input.state?.leadId) return send(input, [alreadyDoneMessage()], "done", data);
  return send(input, [doneMessage(data)], "done", data, { effects: { saveLead: true } });
}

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
    return kind === "epic" ? afterEpic(input, data) : finish(input, data);
  }
  return retry(input, state);
}

function paymentAnswer(input: KamalInput, state: KamalState, kind: KamalFeeKind): KamalDecision {
  const key = kind === "epic" ? "epicVerify" : "dbtCheck";
  const fee = state.data[key];
  const goOn = (status: KamalFeeState["status"]) => {
    const data = { ...state.data, [key]: { ...fee, status } };
    return kind === "epic" ? afterEpic(input, data) : finish(input, data);
  };
  if (input.replyId === KAMAL_IDS.payLater || RE_NO.test(String(input.text ?? ""))) {
    // A link that was sent but not paid stays "unpaid" so the team can ask.
    return goOn(fee?.linkId ? "unpaid" : "skipped");
  }
  if (input.replyId === KAMAL_IDS.paid || RE_PAID.test(String(input.text ?? ""))) {
    if (input.payment === "paid") {
      const after = goOn("paid");
      return after.action === "send" ? { ...after, messages: [text("✅ पेमेंट मिल गया।"), ...after.messages] } : after;
    }
    if (input.payment === "unknown") {
      // Razorpay could not be asked: trust the person, the team checks the payment.
      return goOn("unpaid");
    }
    return {
      action: "send",
      messages: [
        text("⏳ पेमेंट अभी नहीं दिखा। 1–2 मिनट बाद फिर *पेमेंट हो गया* दबाएँ।"),
        ...(fee?.url ? [paymentWaitMessage(kind, fee.url)] : []),
      ],
      nextState: next(input, state.step, state.data, state.retries + 1),
      handoff: false,
    };
  }
  return retry(input, state);
}

/** Ask for the tehsil, with the options for this district. */
function toTehsil(input: KamalInput, data: KamalData, pinBlocks: string[] = []): KamalDecision {
  const blocks = tehsilOptions(data.district, pinBlocks);
  const withBlocks = { ...data, blocks };
  return send(input, [askBlock(withBlocks)], blocks.length ? "block" : "block_text", withBlocks);
}

function pincodeAnswer(input: KamalInput, state: KamalState): KamalDecision {
  const pin = parsePincode(input.text);
  if (!pin) return retry(input, state);
  const lookup = input.pin;
  if (!lookup || !lookup.ok) {
    if (lookup && lookup.reason === "not_found") {
      const again = retry(input, state);
      return again.action === "send" && again.nextState.step === "pincode"
        ? { ...again, messages: [text("⚠️ यह पिन कोड नहीं मिला। दोबारा लिखें।")] }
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
  return toTehsil(input, data, lookup.blocks);
}

function blockAnswer(input: KamalInput, state: KamalState): KamalDecision {
  const blocks = state.data.blocks ?? [];
  const goOn = (block: string) => send(input, [askVillage()], "village", { ...state.data, block });
  if (input.replyId === KAMAL_IDS.blockOther) return send(input, [askBlockText(state.data)], "block_text", state.data);
  if (input.replyId?.startsWith(KAMAL_IDS.blockPrefix)) {
    const chosen = blocks[Number(input.replyId.slice(KAMAL_IDS.blockPrefix.length))];
    if (chosen) return goOn(chosen);
  }
  const typed = parsePlace(input.text, 2, 80);
  return typed ? goOn(typed) : retry(input, state);
}

function optionAnswer<T extends { id: string; title: string; label: string }>(
  input: KamalInput,
  options: readonly T[],
  prefix: string,
): T | null {
  if (input.replyId?.startsWith(prefix)) return options.find((o) => o.id === input.replyId!.slice(prefix.length)) ?? null;
  const t = String(input.text ?? "").trim().toLowerCase();
  if (!t) return null;
  return options.find((o) => o.id === t || o.label.toLowerCase() === t || o.title.toLowerCase().startsWith(t)) ?? null;
}

function stepAnswer(input: KamalInput, state: KamalState): KamalDecision {
  const t = input.text;
  const data = state.data;
  switch (state.step) {
    case "name": {
      const name = parsePersonName(t);
      return name ? send(input, [askMobile(input.waNumber)], "mobile", { ...data, name }) : retry(input, state);
    }
    case "mobile": {
      const typedSame = !input.replyId && RE_SAME_NUMBER.test(String(t ?? "")) && !parseMobile(t);
      const mobile =
        input.replyId === KAMAL_IDS.sameMobile || typedSame ? parseMobile(input.waNumber) : parseMobile(t);
      if (mobile) return send(input, [askAadhaar()], "aadhaar", { ...data, mobile });
      if (RE_NO.test(String(t ?? ""))) {
        return {
          action: "send",
          messages: [text("ठीक है, आधार से जुड़ा *दूसरा मोबाइल नंबर* (10 अंक) लिखें।")],
          nextState: next(input, state.step, data, state.retries),
          handoff: false,
        };
      }
      return retry(input, state);
    }
    case "aadhaar": {
      const aadhaar = parseAadhaar(t);
      return aadhaar
        ? send(input, [askEpic()], "epic", { ...data, aadhaar })
        : retry(input, state, [text(`⚠️ ${aadhaarProblem(t)}`)]);
    }
    case "epic": {
      const epic = parseEpic(t);
      if (epic) return send(input, [epicOffer()], "epic_offer", { ...data, epic });
      if (!/\d/.test(String(t ?? "")) && RE_NO_CARD.test(String(t ?? ""))) {
        return send(input, [noEpicMessage(), askPincode()], "pincode", { ...data, epic: undefined, noEpic: true });
      }
      return retry(input, state, [text(`⚠️ ${epicProblem(t)}`)]);
    }
    case "epic_offer":
      return feeAnswer(input, state, "epic");
    case "epic_pay":
      return paymentAnswer(input, state, "epic");
    case "pincode":
      return pincodeAnswer(input, state);
    case "pin_confirm":
      if (input.replyId === KAMAL_IDS.pinOk || RE_YES.test(String(t ?? ""))) return toTehsil(input, data, data.blocks);
      if (input.replyId === KAMAL_IDS.pinRetry || RE_NO.test(String(t ?? ""))) {
        return send(input, [askPincode()], "pincode", { ...data, pincode: undefined, state: undefined, district: undefined, blocks: undefined });
      }
      if (parsePincode(t)) return pincodeAnswer(input, { ...state, step: "pincode" });
      return retry(input, state);
    case "district": {
      const district = parsePlace(t, 3, 40);
      return district ? toTehsil(input, { ...data, district }) : retry(input, state);
    }
    case "block":
    case "block_text":
      return blockAnswer(input, state);
    case "village": {
      const address = parsePlace(t, 2, 120);
      return address ? send(input, [askMarital()], "marital", { ...data, address }) : retry(input, state);
    }
    case "marital": {
      if (input.replyId === KAMAL_IDS.maritalMore) return send(input, [askMaritalMore()], "marital", data);
      const chosen = optionAnswer(input, MARITAL_OPTIONS, KAMAL_IDS.maritalPrefix);
      if (!chosen) return retry(input, state);
      const updated = { ...data, marital: chosen.id, husband: chosen.id === "married" ? data.husband : undefined };
      return chosen.id === "married" ? send(input, [askHusband()], "husband", updated) : send(input, [askCategory()], "category", updated);
    }
    case "husband": {
      const husband = parsePersonName(t);
      return husband ? send(input, [askCategory()], "category", { ...data, husband }) : retry(input, state);
    }
    case "category": {
      if (input.replyId === KAMAL_IDS.categoryMore) return send(input, [askCategoryMore()], "category", data);
      const chosen = optionAnswer(input, CATEGORY_OPTIONS, KAMAL_IDS.categoryPrefix);
      return chosen ? send(input, [dbtOffer()], "dbt_offer", { ...data, category: chosen.id }) : retry(input, state);
    }
    case "dbt_offer":
      return feeAnswer(input, state, "dbt");
    case "dbt_pay":
      return paymentAnswer(input, state, "dbt");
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
  // "Kamal yojna status check": the form is already filled, she wants its status.
  if (trigger && !input.replyId && !isKamalActive(state) && RE_STATUS.test(String(t ?? ""))) {
    return send(input, [statusMessage()], "stopped", state?.data ?? {}, { handoff: true });
  }
  if (trigger && (!isKamalActive(state) || state?.step === "done" || input.replyId === KAMAL_IDS.start)) {
    return start(input);
  }
  const resumed = resumeAfterStop(input);
  if (resumed) return resumed;
  if (!isKamalActive(state) || !state) return { action: "none", reason: "not_in_form" };

  // Leaving the form: menu goes back to the regular bot, team hands over.
  if (RE_EXIT.test(String(t ?? ""))) {
    return { action: "none", reason: "exit_to_menu" };
  }
  if (RE_HUMAN.test(String(t ?? "")) || /^\s*team\s*$/i.test(String(t ?? ""))) {
    return send(input, [handoffMessage()], "stopped", state.data, { handoff: true });
  }
  if (input.type !== "text" && input.type !== "interactive" && input.type !== "button") {
    const ask =
      input.type === "audio" || input.type === "voice"
        ? "🎤 आवाज़ वाला मैसेज हम सुन नहीं पाते। कृपया *लिखकर* जवाब दें।"
        : input.type === "image" || input.type === "document"
          ? "📷 फ़ोटो से फ़ॉर्म नहीं भर पाते। कार्ड देखकर नंबर *लिखकर* भेजें।"
          : "कृपया *लिखकर* जवाब दें।";
    return {
      action: "send",
      messages: [text(ask), ...currentQuestion(state.step, state.data, input.waNumber)],
      nextState: next(input, state.step, state.data, state.retries),
      handoff: false,
    };
  }
  const side = sideQuestion(input, state);
  if (side) return side;
  return stepAnswer(input, state);
}

/**
 * Not an answer but a worry: "is this a loan?", "my Aadhaar has no mobile
 * linked". Answered plainly; the wrong-answer count is not touched.
 */
function sideQuestion(input: KamalInput, state: KamalState): KamalDecision | null {
  const t = String(input.text ?? "");
  if (!t || input.replyId || t.length > 120) return null;
  if (state.step === "mobile" || state.step === "aadhaar") {
    if (RE_NOT_LINKED.test(t) && RE_NOT.test(t) && asciiDigits(t).replace(/\D/g, "").length < 10) {
      return send(input, [notLinkedMessage()], "stopped", state.data);
    }
  }
  const askAgain = (lead: KamalMessage[], extra: Partial<KamalState> = {}): KamalDecision => ({
    action: "send",
    messages: [...lead, ...currentQuestion(state.step, state.data, input.waNumber)],
    nextState: { ...next(input, state.step, state.data, state.retries), ...extra },
    handoff: false,
  });
  if (RE_AD_GREETING.test(t)) return askAgain([]);
  if (RE_LOAN.test(t)) return askAgain([loanMessage()]);
  // Answers to the fee questions are buttons; leave their words alone.
  const midFees = state.step === "epic_offer" || state.step === "dbt_offer";
  // Names and places are free text: "Kisan Nagar" is a mohalla, not a scheme.
  const freeText = midFees || ["district", "block_text", "village", "husband"].includes(state.step);
  if (!freeText && RE_OTHER_SERVICE.test(t) && !RE_TRIGGER.test(t)) {
    return send(input, [otherServiceMessage()], "stopped", state.data, { handoff: true });
  }
  if (!freeText && RE_STATUS.test(t)) {
    return send(input, [statusMessage()], "stopped", state.data, { handoff: true });
  }
  const needsDocument = ["mobile", "aadhaar", "epic", "pincode"].includes(state.step);
  if (needsDocument && RE_LATER.test(t) && !/\d{6,}/.test(asciiDigits(t))) {
    return {
      action: "send",
      messages: [laterMessage()],
      // No reminders: she said when she will answer.
      nextState: { ...next(input, state.step, state.data, state.retries), reminders: KAMAL_MAX_REMINDERS },
      handoff: false,
    };
  }
  return null;
}

/**
 * The form stopped after wrong answers, and her next message is the right
 * answer to that question after all ("AAC1234567" just after the third try):
 * carry on from there, unless the team has taken over the chat.
 */
function resumeAfterStop(input: KamalInput): KamalDecision | null {
  const state = input.state;
  if (!state || state.step !== "stopped" || !state.resumeStep || input.staffRepliedRecently) return null;
  const decision = stepAnswer(input, { ...state, step: state.resumeStep, retries: 0 });
  if (decision.action !== "send" || decision.nextState.step === state.resumeStep) return null;
  return decision;
}

const noEpicMessage = () =>
  text(
    "कोई बात नहीं। योजना के लिए *वोटर ID* ज़रूरी है, टीम नया वोटर ID बनवाने में मदद करेगी। " +
      "अभी बाकी जानकारी भर लेते हैं।",
  );

const statusMessage = () =>
  text(
    "अगर फ़ॉर्म पहले भर चुका है, तो अपनी *आवेदन संख्या या Track ID* यहीं भेजें। टीम स्थिति देखकर बताएगी।\n\n" +
      "नया फ़ॉर्म भरना हो तो *kamal* लिखें।",
  );

const otherServiceMessage = () =>
  text(
    "यह फ़ॉर्म सिर्फ़ *CM KAMAL योजना* का है। आपकी सेवा के बारे में टीम यहीं जवाब देगी।\n\n" +
      "सारी सेवाएँ देखने के लिए *menu* लिखें।",
  );

const laterMessage = () =>
  text("ठीक है 🙏 जब जानकारी पास हो, तब यहीं भेज दें। फ़ॉर्म वहीं से आगे बढ़ेगा।");

const loanMessage = () =>
  text(
    "ℹ️ यह *लोन नहीं* है। यह *CM KAMAL योजना* का फ़ॉर्म है, जो हम *FREE* भरते हैं। " +
      "कोई पैसा उधार नहीं मिलता और कुछ लौटाना नहीं है।",
  );

const notLinkedMessage = () =>
  text(
    "फ़ॉर्म के लिए *आधार से मोबाइल लिंक* होना ज़रूरी है, क्योंकि OTP उसी पर आता है।\n\n" +
      "पहले नज़दीकी *आधार केंद्र या पोस्ट ऑफ़िस* जाकर मोबाइल लिंक कराएँ। " +
      "लिंक होने के बाद यहाँ *kamal* लिखें, फ़ॉर्म फिर से शुरू हो जाएगा।",
  );

/** The question the form is waiting on, asked again as it was first asked. */
function currentQuestion(step: KamalStep, data: KamalData, waNumber: string): KamalMessage[] {
  switch (step) {
    case "name":
      return [text("आवेदक महिला का *पूरा नाम* लिखें (आधार जैसा)।")];
    case "mobile":
      return [askMobile(waNumber)];
    case "aadhaar":
      return [askAadhaar()];
    case "epic":
      return [askEpic()];
    case "pincode":
      return [askPincode()];
    case "district":
      return [askDistrict()];
    case "block_text":
      return [askBlockText(data)];
    case "village":
      return [askVillage()];
    case "husband":
      return [askHusband()];
    default:
      return retryMessage(step, data, waNumber);
  }
}

/* ── Reminder ──────────────────────────────────────────────────────────── */

/** Quiet this long after the bot's last question, she gets one nudge. */
export const KAMAL_REMIND_AFTER_MS = 15 * 60 * 1000;
/** After this, WhatsApp's 24-hour window is too close: no nudge. */
export const KAMAL_REMIND_UNTIL_MS = 20 * 60 * 60 * 1000;
export const KAMAL_MAX_REMINDERS = 2;

const NO_REMINDER_STEPS: KamalStep[] = ["done", "stopped", "epic_pay", "dbt_pay"];

/**
 * The nudge for a form left half-way, or null when none is due: one per
 * pause, at most KAMAL_MAX_REMINDERS per form, never while a fee link waits.
 */
export function kamalReminder(
  state: KamalState | null,
  waNumber: string,
  now: Date,
): { messages: KamalMessage[]; nextState: KamalState } | null {
  if (!state || NO_REMINDER_STEPS.includes(state.step)) return null;
  const reminders = state.reminders ?? 0;
  if (reminders >= KAMAL_MAX_REMINDERS) return null;
  const quiet = now.getTime() - new Date(state.updatedAt).getTime();
  if (!Number.isFinite(quiet) || quiet < KAMAL_REMIND_AFTER_MS || quiet > KAMAL_REMIND_UNTIL_MS) return null;
  // Asked before for this pause: the bot only updates updatedAt on her reply.
  if (state.remindedAt && state.remindedAt >= state.updatedAt) return null;
  return {
    messages: [
      text("⏰ आपका *CM KAMAL* फ़ॉर्म अधूरा है। बस 2 मिनट और लगेंगे 🙏"),
      ...currentQuestion(state.step, state.data, waNumber),
    ],
    nextState: { ...state, reminders: reminders + 1, remindedAt: now.toISOString() },
  };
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

/** Read a stored form state, tolerating anything malformed or from the old form. */
export function readKamalState(metadata: unknown): KamalState | null {
  const raw = metadata && typeof metadata === "object" ? (metadata as Record<string, unknown>).kamal_yojana : null;
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const step = STEPS.includes(r.step as KamalStep) ? (r.step as KamalStep) : OLD_STEPS[String(r.step)];
  if (!step) return null;
  const data = r.data && typeof r.data === "object" ? (r.data as KamalData) : {};
  return {
    step,
    retries: Number.isFinite(Number(r.retries)) ? Math.max(0, Number(r.retries)) : 0,
    data,
    startedAt: typeof r.startedAt === "string" ? r.startedAt : new Date(0).toISOString(),
    updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : new Date(0).toISOString(),
    ...(typeof r.leadId === "string" ? { leadId: r.leadId } : {}),
    ...(Number(r.reminders) > 0 ? { reminders: Math.floor(Number(r.reminders)) } : {}),
    ...(typeof r.remindedAt === "string" ? { remindedAt: r.remindedAt } : {}),
    ...(STEPS.includes(r.resumeStep as KamalStep) ? { resumeStep: r.resumeStep as KamalStep } : {}),
  };
}

/* ── The team's Google Sheet ───────────────────────────────────────────── */

/** Bump when the columns or the look of the "WhatsApp Bot" tab change. */
export const KAMAL_SHEET_DESIGN = "3";

/** Dropdown for the team to track each form; the bot writes "New". */
export const KAMAL_SHEET_STATUSES = ["New", "Call kiya", "OTP mila", "Form bhara", "Reject"] as const;

/**
 * Columns, in the order the team works: who and what first, money checks
 * after, system ids last. Full Aadhaar: the team fills the form from it.
 */
export const KAMAL_SHEET_HEADERS = [
  "Date", "Track ID", "Status", "Naam", "Pati ka naam", "Mobile", "Aadhaar", "EPIC", "District", "Tehsil",
  "Gaon / Mohalla", "PIN", "Vaivahik", "Varg", "EPIC check ₹5", "DBT check ₹20", "Team note", "WhatsApp",
] as const;

/** Earlier header names, read as today's column (null: no longer kept). */
const OLD_HEADERS: Record<string, (typeof KAMAL_SHEET_HEADERS)[number] | null> = {
  "Date (IST)": "Date",
  Name: "Naam",
  "EPIC verify (₹5)": "EPIC check ₹5",
  "PIN code": "PIN",
  "Tehsil / Block": "Tehsil",
  "Vidhan Sabha": null,
  Address: "Gaon / Mohalla",
  "Marital status": "Vaivahik",
  Category: "Varg",
  "DBT check (₹20)": "DBT check ₹20",
  "Lead ID": "Track ID",
};

/**
 * A short id the team and the applicant can read out on a call, e.g.
 * KMY-1A2B3C (the first 6 characters of the database id, so it also finds
 * the row there).
 */
export function kamalTrackId(leadId: string): string {
  const v = leadId.trim();
  if (/^KMY-[0-9A-Z]{6}$/.test(v)) return v;
  const uuid = v.match(/^([0-9a-f]{6})[0-9a-f]{2}-/i);
  if (uuid) return `KMY-${uuid[1].toUpperCase()}`;
  // Fallback ids (wa-<conv>-<ms>): the time part, in base 36.
  const ms = v.match(/(\d{10,})$/);
  if (ms) return `KMY-${Number(ms[1]).toString(36).toUpperCase().slice(-6).padStart(6, "0")}`;
  return `KMY-${v.replace(/[^0-9a-z]/gi, "").toUpperCase().slice(0, 6).padEnd(6, "0")}`;
}

const feeCell = (f?: KamalFeeState) => (f?.status === "paid" ? "Paid" : f?.status === "unpaid" ? "Link bheja, unpaid" : "Nahi");

/** "21-12-2026 13:12" in India time. */
function istStamp(now: Date): string {
  const t = new Date(now.getTime() + 330 * 60 * 1000).toISOString();
  return `${t.slice(8, 10)}-${t.slice(5, 7)}-${t.slice(0, 4)} ${t.slice(11, 16)}`;
}

export function kamalSheetRow(data: KamalData, waNumber: string, leadId: string, now: Date): string[] {
  const byHeader: Record<(typeof KAMAL_SHEET_HEADERS)[number], string> = {
    Date: istStamp(now),
    Status: "New",
    Naam: data.name ?? "",
    "Pati ka naam": data.husband ?? "",
    Mobile: data.mobile ?? "",
    Aadhaar: data.aadhaar ?? "",
    EPIC: data.epic ?? (data.noEpic ? "Nahi hai (naya banwana)" : ""),
    District: data.district ?? "",
    Tehsil: data.block ?? "",
    "Gaon / Mohalla": data.address ?? "",
    PIN: data.pincode ?? "",
    Vaivahik: MARITAL_OPTIONS.find((o) => o.id === data.marital)?.label ?? "",
    Varg: CATEGORY_OPTIONS.find((o) => o.id === data.category)?.label ?? "",
    "EPIC check ₹5": feeCell(data.epicVerify),
    "DBT check ₹20": feeCell(data.dbtCheck),
    "Team note": "",
    WhatsApp: waNumber.replace(/^91(?=\d{10}$)/, ""),
    "Track ID": kamalTrackId(leadId),
  };
  return KAMAL_SHEET_HEADERS.map((h) => byHeader[h]);
}

/** One cell written by an earlier version, in today's wording. */
function tidyOldCell(header: string, value: string): string {
  const v = value.trim();
  if (header === "Date") {
    const m = v.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}:\d{2})/);
    return m ? `${m[3]}-${m[2]}-${m[1]} ${m[4]}` : v;
  }
  if (header === "Status" && /^new\b/i.test(v)) return "New";
  if (header === "EPIC check ₹5" || header === "DBT check ₹20") {
    if (/^unpaid/i.test(v)) return "Link bheja, unpaid";
    if (/^no$/i.test(v)) return "Nahi";
  }
  if (header === "WhatsApp") return v.replace(/^91(?=\d{10}$)/, "");
  if (header === "Track ID" && v) return kamalTrackId(v);
  return v;
}

/**
 * Rows written under an older header, rearranged into today's columns.
 * Cells the team typed under a column we still keep come along; a column we
 * dropped (Vidhan Sabha) is left out; unknown columns go into "Team note".
 */
export function remapKamalRows(oldHeader: string[], rows: string[][]): string[][] {
  const target = KAMAL_SHEET_HEADERS as readonly string[];
  return rows
    .filter((row) => row.some((cell) => String(cell ?? "").trim()))
    .map((row) => {
      const out = target.map(() => "");
      const extra: string[] = [];
      oldHeader.forEach((name, i) => {
        const value = String(row[i] ?? "");
        if (!value.trim()) return;
        const key = name.trim();
        const mapped = key in OLD_HEADERS ? OLD_HEADERS[key] : target.includes(key) ? key : undefined;
        if (mapped === null) return;
        if (mapped === undefined) {
          extra.push(`${key}: ${value.trim()}`);
          return;
        }
        out[target.indexOf(mapped)] = tidyOldCell(mapped, value);
      });
      const note = target.indexOf("Team note");
      if (extra.length) out[note] = [out[note], ...extra].filter(Boolean).join(" · ");
      return out;
    });
}
