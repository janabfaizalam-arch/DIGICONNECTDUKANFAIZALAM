/**
 * WhatsApp → website application journey — the pure part.
 *
 * A customer tells the bot which service they want and their name; the bot
 * answers with a personal link to the existing /apply/<service> page. This
 * file holds everything that needs no database or network: the link token,
 * service matching, language detection and every line of copy the customer
 * reads (Hinglish, Hindi, English). The IO lives in journey.ts.
 */

import { createHash, randomBytes, randomInt } from "node:crypto";

export type JourneyLang = "hinglish" | "hi" | "en";

export type CatalogService = { slug: string; title: string };

/** The link keeps working for prefill this long. */
export const JOURNEY_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Opening the link signs the customer in only once, and only this soon. */
export const JOURNEY_SIGNIN_TTL_MS = 48 * 60 * 60 * 1000;

/* ── Token ─────────────────────────────────────────────────────────────── */

/** 32 random bytes, base64url: unguessable, and short enough for WhatsApp. */
export function createJourneyToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Only this is stored, so a database read never yields a working link. */
export function hashJourneyToken(token: string): string {
  return createHash("sha256").update(`dc-wa-journey:v1:${token}`).digest("hex");
}

export function isWellFormedJourneyToken(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
}

export function journeyLinkUrl(siteUrl: string, token: string): string {
  return `${siteUrl.replace(/\/$/, "")}/w/${token}`;
}

/* ── Language ──────────────────────────────────────────────────────────── */

const RE_DEVANAGARI = /[ऀ-ॿ]/g;
const RE_LETTER = /\p{L}/gu;
const RE_ENGLISH =
  /\b(i want|i need|i would|i'd like|apply for|please|how (do|can)|my application|status of|english|want to apply|track my)\b/i;

/**
 * The language to answer in. Devanagari → Hindi; plain English phrasing →
 * English; anything else keeps the conversation's language (Hinglish first).
 */
export function detectJourneyLang(text: string | null, previous: JourneyLang | null | undefined): JourneyLang {
  const t = String(text ?? "");
  if (/\b(hindi|हिंदी|हिन्दी)\b/i.test(t) || /(हिंदी|हिन्दी)/.test(t)) return "hi";
  if (/\benglish\b/i.test(t)) return "en";
  const letters = t.match(RE_LETTER)?.length ?? 0;
  const deva = t.match(RE_DEVANAGARI)?.length ?? 0;
  if (letters >= 2 && deva / letters >= 0.3) return "hi";
  if (RE_ENGLISH.test(t)) return "en";
  return previous ?? "hinglish";
}

/* ── Service matching ──────────────────────────────────────────────────── */

/** Words customers use for a service → its slug. Only slugs in the live catalog are ever offered. */
const SERVICE_ALIASES: Array<{ slug: string; re: RegExp }> = [
  { slug: "driving-licence", re: /(driving|licen[cs]e|\bdl\b|ड्राइविंग|लाइसेंस)/i },
  { slug: "voter-card", re: /(voter|वोटर|मतदाता)/i },
  { slug: "passport", re: /(passport|पासपोर्ट)/i },
  { slug: "pvc-card", re: /(\bpvc\b|पीवीसी)/i },
  { slug: "gst-registration", re: /(\bgst\b|जीएसटी)/i },
  { slug: "itr-filing", re: /(\bitr\b|income ?tax|आयकर|रिटर्न)/i },
  { slug: "msme-certificate", re: /(msme|udyam|उद्यम)/i },
  { slug: "food-licence", re: /(fssai|food|फूड|खाद्य)/i },
  { slug: "eshram-card", re: /(e-?shram|ई-?श्रम)/i },
  { slug: "labour-card", re: /(labou?r|shramik|mazdoor|majdoor|श्रमिक|मजदूर|लेबर)/i },
  { slug: "pmegp-loan", re: /(pmegp)/i },
  { slug: "mudra-loan", re: /(mudra|मुद्रा)/i },
  { slug: "cm-yuva-loan", re: /(yuva|युवा)/i },
  { slug: "detailed-project-report", re: /(\bdpr\b|project report|प्रोजेक्ट रिपोर्ट)/i },
  { slug: "aadhaar-address-update-with-docs", re: /(aadha?ar|आधार).*(address|pata|पता)|(address|pata|पता).*(aadha?ar|आधार)/i },
];

const STOP_WORDS = new Set(["card", "loan", "certificate", "update", "registration", "filing", "with", "without", "docs", "the", "and", "for"]);

/** Best catalog service for a typed message, or null when nothing is clear. */
export function matchCatalogService(text: string | null, catalog: CatalogService[]): CatalogService | null {
  const t = String(text ?? "").trim();
  if (!t || !catalog.length) return null;
  const bySlug = new Map(catalog.map((s) => [s.slug, s]));

  for (const alias of SERVICE_ALIASES) {
    if (alias.re.test(t) && bySlug.has(alias.slug)) return bySlug.get(alias.slug)!;
  }

  // Fall back to the distinctive words of each service's own title.
  const words = new Set(t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3));
  let best: { service: CatalogService; score: number } | null = null;
  for (const service of catalog) {
    const titleWords = service.title
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
    const score = titleWords.filter((w) => words.has(w)).length;
    if (score > 0 && (!best || score > best.score)) best = { service, score };
  }
  return best?.service ?? null;
}

/** Order the catalog for the WhatsApp list: the most asked-for first. */
const PREFERRED_ORDER = [
  "driving-licence",
  "voter-card",
  "passport",
  "pvc-card",
  "itr-filing",
  "gst-registration",
  "eshram-card",
  "labour-card",
  "msme-certificate",
  "food-licence",
  "mudra-loan",
  "pmegp-loan",
  "cm-yuva-loan",
];

export function orderCatalog(catalog: CatalogService[]): CatalogService[] {
  const rank = (slug: string) => {
    const i = PREFERRED_ORDER.indexOf(slug);
    return i === -1 ? PREFERRED_ORDER.length : i;
  };
  return [...catalog].sort((a, b) => rank(a.slug) - rank(b.slug) || a.title.localeCompare(b.title));
}

/* ── Names ─────────────────────────────────────────────────────────────── */

/** A plausible person's name typed in reply, cleaned; null otherwise. */
const NOT_A_NAME_WORD =
  /(^|\s)(msme|udyam|udyog|itr|gst|pan|aadhaar|aadhar|certificate|registration|banwana|banwani|banana|banani|karna|karwana|karana|chahiye|chahie|hai|hain|tha|yaar|yar|bhai|kya|kia|kaise|kitna|kitne|price|fees?|please|plz|batao|bataiye|mujhe|mera|meri|apna|aap|hum|ko|se|mein)(?=\s|$)/i;

export function parseCustomerName(text: string | null): string | null {
  const t = String(text ?? "")
    .replace(/^(mera naam|my name is|name|naam|मेरा नाम)\s*[:\-]?\s*/i, "")
    .replace(/\s+(hai|है)\s*[.!]*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!/^[\p{L}][\p{L}\p{M} .'-]{1,59}$/u.test(t)) return null;
  const letters = t.match(/\p{L}/gu)?.length ?? 0;
  if (letters < 2) return null;
  if (/^(menu|hi|hello|ok|okay|haan|han|yes|no|nahi|status|team|stop|kia|kya|kyu|kyun|kaise|kab|kaun|what|why|how)$/i.test(t)) return null;
  // A sentence, not a name: "Msme banwana hai yaar", "kya karna hai".
  if (NOT_A_NAME_WORD.test(t)) return null;
  return t
    .split(" ")
    .map((w) => (/^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

/* ── Copy ──────────────────────────────────────────────────────────────── */

type Copy = Record<JourneyLang, string>;

const pick = (lang: JourneyLang, copy: Copy) => copy[lang] ?? copy.hinglish;

/** WhatsApp list row limits: title 24, description 72. */
function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

export const JOURNEY_IDS = {
  apply: "vb_apply",
  status: "vb_status",
  serviceOther: "vb_svc_other",
  servicePrefix: "vb_svc:",
} as const;

export function serviceIdFor(slug: string): string {
  return `${JOURNEY_IDS.servicePrefix}${slug}`;
}

export function slugFromServiceId(replyId: string | null): string | null {
  if (!replyId || !replyId.startsWith(JOURNEY_IDS.servicePrefix)) return null;
  const slug = replyId.slice(JOURNEY_IDS.servicePrefix.length);
  return /^[a-z0-9-]{2,80}$/.test(slug) ? slug : null;
}

export type JourneyMessage =
  | { kind: "text"; body: string }
  | { kind: "interactive"; interactive: Record<string, unknown>; preview: string };

export function askServiceMessage(lang: JourneyLang, catalog: CatalogService[]): JourneyMessage {
  const body = pick(lang, {
    hinglish:
      "Bahut badhiya! 🙌 Aap kis service ke liye apply karna chahte hain?\n\n" +
      "Neeche *Service chuniye* dabaiye, ya service ka naam likh dijiye (jaise \"Driving Licence\").",
    hi: "बहुत बढ़िया! 🙌 आप किस सेवा के लिए आवेदन करना चाहते हैं?\n\nनीचे *सेवा चुनें* दबाइए, या सेवा का नाम लिख दीजिए।",
    en: "Great! 🙌 Which service would you like to apply for?\n\nTap *Choose service* below, or type the service name.",
  });
  const rows = orderCatalog(catalog)
    .slice(0, 9)
    .map((s) => ({ id: serviceIdFor(s.slug), title: clip(s.title, 24) }));
  rows.push({
    id: JOURNEY_IDS.serviceOther,
    title: pick(lang, { hinglish: "Koi aur service", hi: "कोई और सेवा", en: "Another service" }),
  });
  return {
    kind: "interactive",
    preview: body,
    interactive: {
      type: "list",
      body: { text: body },
      footer: { text: "DigiConnect Dukan" },
      action: {
        button: pick(lang, { hinglish: "Service chuniye", hi: "सेवा चुनें", en: "Choose service" }),
        sections: [{ title: clip(pick(lang, { hinglish: "Services", hi: "सेवाएँ", en: "Services" }), 24), rows }],
      },
    },
  };
}

export function askNameMessage(lang: JourneyLang, serviceTitle: string): JourneyMessage {
  return {
    kind: "text",
    body: pick(lang, {
      hinglish: `✅ *${serviceTitle}*\n\nAb apna *poora naam* likhiye (jaisa Aadhaar card mein hai).`,
      hi: `✅ *${serviceTitle}*\n\nअब अपना *पूरा नाम* लिखिए (जैसा आधार कार्ड में है)।`,
      en: `✅ *${serviceTitle}*\n\nNow please type your *full name* (as on your Aadhaar card).`,
    }),
  };
}

export function nameRetryMessage(lang: JourneyLang): JourneyMessage {
  return {
    kind: "text",
    body: pick(lang, {
      hinglish: "Kripya sirf apna naam likhiye, jaise: *Ramesh Kumar*",
      hi: "कृपया सिर्फ़ अपना नाम लिखिए, जैसे: *रमेश कुमार*",
      en: "Please type just your name, for example: *Ramesh Kumar*",
    }),
  };
}

export function serviceNotFoundMessage(lang: JourneyLang): JourneyMessage {
  return {
    kind: "text",
    body: pick(lang, {
      hinglish: "Ye service list mein nahi mili 🙏 Hamari team aapko yahin reply karegi. Menu ke liye *menu* likhein.",
      hi: "यह सेवा सूची में नहीं मिली 🙏 हमारी टीम आपको यहीं जवाब देगी। मेनू के लिए *menu* लिखें।",
      en: "We couldn't find that service 🙏 Our team will reply to you here. Type *menu* for the menu.",
    }),
  };
}

/** The personal link, as a WhatsApp button. */
export function journeyLinkMessage(input: {
  lang: JourneyLang;
  name: string;
  serviceTitle: string;
  url: string;
}): JourneyMessage {
  const { lang, name, serviceTitle, url } = input;
  const first = name.split(" ")[0] ?? name;
  const body = pick(lang, {
    hinglish:
      `Shukriya ${first} ji! 🎉\n\n*${serviceTitle}* ka aapka personal application link taiyaar hai.\n\n` +
      "1️⃣ Details check karein\n2️⃣ Fee online pay karein (wallet mein balance ho to apne aap katega)\n\nKoi document chahiye hoga to team yahin WhatsApp par maang legi.\n\n" +
      "Payment ke baad aapki application turant hamari team ko mil jaayegi, aur har update aapko yahin WhatsApp par milega.\n\n" +
      "🔒 Ye link sirf aapke liye hai — kisi ke saath share na karein.",
    hi:
      `धन्यवाद ${first} जी! 🎉\n\n*${serviceTitle}* के लिए आपका व्यक्तिगत आवेदन लिंक तैयार है।\n\n` +
      "1️⃣ विवरण जाँचें\n2️⃣ शुल्क ऑनलाइन भरें (वॉलेट में बैलेंस हो तो अपने आप कटेगा)\n\nकोई दस्तावेज़ चाहिए होगा तो टीम यहीं WhatsApp पर माँग लेगी।\n\n" +
      "भुगतान के बाद आपका आवेदन तुरंत हमारी टीम को मिल जाएगा, और हर अपडेट आपको यहीं WhatsApp पर मिलेगा।\n\n" +
      "🔒 यह लिंक सिर्फ़ आपके लिए है — किसी के साथ साझा न करें।",
    en:
      `Thank you, ${first}! 🎉\n\nYour personal application link for *${serviceTitle}* is ready.\n\n` +
      "1️⃣ Check your details\n2️⃣ Pay the fee online (any wallet balance is applied automatically)\n\nIf a document is needed, the team will ask for it here on WhatsApp.\n\n" +
      "Once paid, your application reaches our team instantly and you'll get every update here on WhatsApp.\n\n" +
      "🔒 This link is only for you — please don't share it.",
  });
  return {
    kind: "interactive",
    preview: `${body}\n[${url}]`,
    interactive: {
      type: "cta_url",
      body: { text: body },
      footer: { text: pick(lang, { hinglish: "Link 7 din tak valid hai", hi: "लिंक 7 दिन तक मान्य है", en: "Link valid for 7 days" }) },
      action: {
        name: "cta_url",
        parameters: {
          display_text: pick(lang, { hinglish: "Application kholein", hi: "आवेदन खोलें", en: "Open application" }),
          url,
        },
      },
    },
  };
}

export function linkFailedMessage(lang: JourneyLang): JourneyMessage {
  return {
    kind: "text",
    body: pick(lang, {
      hinglish: "Maaf kijiye, abhi link banane mein dikkat aayi 🙏 Hamari team aapko jaldi yahin link bhejegi.",
      hi: "माफ़ कीजिए, अभी लिंक बनाने में दिक्कत आई 🙏 हमारी टीम जल्दी ही आपको यहीं लिंक भेजेगी।",
      en: "Sorry, we couldn't create your link just now 🙏 Our team will send it to you here shortly.",
    }),
  };
}

/*
  Login details for an account the bot or the apply page made.

  "Dc@" and six digits: easy to type on a phone, and it meets Supabase's
  password rule (upper, lower, digit and symbol) — the old letters+digits
  form had no symbol, so every new account was refused with weak_password.
  Six random digits keep it per customer: one shared password would let
  anyone open any customer's documents by typing their mobile number.
*/
const PASSWORD_DIGITS = "23456789";

export function createCustomerPassword(): string {
  let digits = "";
  for (let i = 0; i < 6; i += 1) digits += PASSWORD_DIGITS[randomInt(PASSWORD_DIGITS.length)];
  return `Dc@${digits}`;
}

export function accountDetailsMessage(
  lang: JourneyLang,
  input: { customerCode: string | null; mobile: string; password: string; loginUrl: string },
): JourneyMessage {
  const id = input.customerCode ? `${input.customerCode}\n` : "";
  return {
    kind: "text",
    body: pick(lang, {
      hinglish:
        "Aapka DigiConnect account ban gaya ✅\n\n" +
        (id ? `Customer ID: ${id}` : "") +
        `Login ID: ${input.mobile}\n` +
        `Password: ${input.password}\n\n` +
        `Login: ${input.loginUrl}\n` +
        "Isse apni applications aur receipt kabhi bhi dekh sakte hain. Password kisi ke saath share na karein.",
      hi:
        "आपका DigiConnect अकाउंट बन गया ✅\n\n" +
        (id ? `कस्टमर ID: ${id}` : "") +
        `लॉगिन ID: ${input.mobile}\n` +
        `पासवर्ड: ${input.password}\n\n` +
        `लॉगिन: ${input.loginUrl}\n` +
        "इससे अपनी एप्लिकेशन और रसीद कभी भी देख सकते हैं। पासवर्ड किसी के साथ साझा न करें।",
      en:
        "Your DigiConnect account is ready ✅\n\n" +
        (id ? `Customer ID: ${id}` : "") +
        `Login ID: ${input.mobile}\n` +
        `Password: ${input.password}\n\n` +
        `Log in: ${input.loginUrl}\n` +
        "See your applications and receipts any time. Don't share this password with anyone.",
    }),
  };
}

export type StatusApplication = {
  code: string;
  serviceName: string;
  status: string;
  paymentStatus: string;
};

const STATUS_LABELS: Record<string, Copy> = {
  draft: { hinglish: "Adhoori (draft)", hi: "अधूरा (ड्राफ़्ट)", en: "Draft" },
  payment_pending: { hinglish: "Payment baaki", hi: "भुगतान बाकी", en: "Payment pending" },
  payment_failed: { hinglish: "Payment fail", hi: "भुगतान विफल", en: "Payment failed" },
  submitted: { hinglish: "Jama ho gayi", hi: "जमा हो गया", en: "Submitted" },
  under_review: { hinglish: "Jaanch mein", hi: "जाँच में", en: "Under review" },
  documents_required: { hinglish: "Documents chahiye", hi: "दस्तावेज़ चाहिए", en: "Documents needed" },
  processing: { hinglish: "Kaam chal raha hai", hi: "कार्य प्रगति पर", en: "In progress" },
  in_progress: { hinglish: "Kaam chal raha hai", hi: "कार्य प्रगति पर", en: "In progress" },
  assigned_to_agent: { hinglish: "Kaam chal raha hai", hi: "कार्य प्रगति पर", en: "In progress" },
  completed: { hinglish: "Poori ho gayi ✅", hi: "पूरा हुआ ✅", en: "Completed ✅" },
  rejected: { hinglish: "Asweekar", hi: "अस्वीकृत", en: "Rejected" },
  cancelled: { hinglish: "Radd", hi: "रद्द", en: "Cancelled" },
};

export function statusLabel(status: string, lang: JourneyLang): string {
  const copy = STATUS_LABELS[String(status).toLowerCase()];
  return copy ? pick(lang, copy) : status.replace(/_/g, " ");
}

export function statusMessage(input: {
  lang: JourneyLang;
  applications: StatusApplication[];
  trackUrl: string;
}): JourneyMessage {
  const { lang, applications, trackUrl } = input;
  if (!applications.length) {
    return {
      kind: "text",
      body: pick(lang, {
        hinglish:
          "Is WhatsApp number par abhi koi application nahi mili. 🙏\n\nNayi application ke liye *apply* likhein, ya *team* likhein.",
        hi: "इस WhatsApp नंबर पर अभी कोई आवेदन नहीं मिला। 🙏\n\nनए आवेदन के लिए *apply* लिखें, या *team* लिखें।",
        en: "We couldn't find an application for this WhatsApp number. 🙏\n\nType *apply* to start one, or *team* to talk to us.",
      }),
    };
  }
  const lines = applications
    .slice(0, 5)
    .map((a) => `• *${a.serviceName}*${a.code ? ` (${a.code})` : ""}\n   ${statusLabel(a.status, lang)}`)
    .join("\n");
  const head = pick(lang, {
    hinglish: "📋 Aapki applications ka status:",
    hi: "📋 आपके आवेदनों की स्थिति:",
    en: "📋 Your application status:",
  });
  const tail = pick(lang, {
    hinglish: `Poori jaankari: ${trackUrl}\nSawaal ho to *team* likhein.`,
    hi: `पूरी जानकारी: ${trackUrl}\nसवाल हो तो *team* लिखें।`,
    en: `Full details: ${trackUrl}\nAny questions? Type *team*.`,
  });
  return { kind: "text", body: `${head}\n\n${lines}\n\n${tail}` };
}
