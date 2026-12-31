/**
 * VLE WhatsApp bot — the pure part: what to answer, and the next state.
 *
 * Someone messages DigiConnect Dukan on WhatsApp (often from a Click-to-WhatsApp
 * ad). The bot answers at once with a menu, answers each choice, and walks the
 * person to the DC Partner signup form. It stops as soon as a team member
 * replies in the chat, or when the person asks for the team.
 *
 * All the copy the customer sees lives here, in Hinglish, so it can be edited
 * in one place. Nothing here talks to Meta or the database (see vle-bot.ts).
 */

import {
  JOURNEY_IDS,
  askNameMessage,
  askServiceMessage,
  detectJourneyLang,
  matchCatalogService,
  nameRetryMessage,
  parseCustomerName,
  serviceNotFoundMessage,
  slugFromServiceId,
  type CatalogService,
  type JourneyLang,
} from "@/lib/whatsapp/journey-core";
import { KAMAL_IDS } from "@/lib/whatsapp/kamal-bot-core";

export const VLE_BOT_SIGNUP_URL =
  "https://www.rnos.in/become-dc-partner/apply?utm_source=whatsapp&utm_medium=bot&utm_campaign=vle_bot";

/** Reply ids on our buttons / list rows. Meta sends the id back when tapped. */
export const BOT_IDS = {
  partner: "vb_partner",
  services: "vb_services",
  qr: "vb_qr",
  human: "vb_human",
  signup: "vb_signup",
  menu: "vb_menu",
  apply: JOURNEY_IDS.apply,
  status: JOURNEY_IDS.status,
} as const;

export type BotIntent = "menu" | "partner" | "services" | "qr" | "human" | "signup" | "apply" | "status";

export type BotStep = BotIntent | "unknown" | "handoff" | "apply_service" | "apply_name" | "apply_link";

/** The service and name a customer gave the bot, on their way to the website. */
export type BotJourney = { slug: string; title: string; name?: string };

/** Kept on whatsapp_conversations.metadata.vle_bot. */
export type BotState = {
  step: BotStep;
  /** Messages in a row the bot could not place. */
  unknownCount: number;
  startedAt: string;
  updatedAt: string;
  /** Language the customer writes in (customer journey only). */
  lang?: JourneyLang;
  /** Customer application journey in progress. */
  journey?: BotJourney | null;
};

/** A message the bot sends: plain text, or a Meta `interactive` object. */
export type BotMessage =
  | { kind: "text"; body: string }
  | { kind: "interactive"; interactive: Record<string, unknown>; preview: string };

export type BotDecision =
  | { action: "none"; reason: string }
  | {
      action: "send";
      intent: BotIntent | "unknown";
      messages: BotMessage[];
      nextState: BotState;
      /** Tell the team: this person wants a human. */
      handoff: boolean;
      /** Work for the IO layer, whose result it sends after `messages`. */
      effects?: {
        /** Create the CRM lead + personal /apply link and send it. */
        createJourney?: { slug: string; title: string; name: string; lang: JourneyLang };
        /** Look up this number's applications and send their status. */
        lookupStatus?: { lang: JourneyLang };
      };
    };

export type BotInput = {
  /** Meta message type: text | interactive | button | image | audio | request_welcome | … */
  type: string;
  text: string | null;
  replyId: string | null;
  profileName: string | null;
  /** First ever message from this number. */
  isNewConversation: boolean;
  /** The chat came from a Click-to-WhatsApp ad. */
  fromAd: boolean;
  /** A team member wrote in this chat in the last 24 hours. */
  staffRepliedRecently: boolean;
  /** Customer sent STOP / unsubscribe. */
  optedOut: boolean;
  /** WhatsApp Flow submission: handled elsewhere. */
  isFlowSubmission: boolean;
  state: BotState | null;
  now: Date;
  /** Services a customer can apply for online (live catalog). */
  catalog?: CatalogService[];
  /** Click-to-WhatsApp ad: its id and words, when the chat came from one. */
  adId?: string | null;
  adText?: string | null;
};

const MEDIA_TYPES = new Set(["image", "audio", "video", "document", "sticker", "location", "contacts"]);
const IGNORED_TYPES = new Set(["reaction", "system", "order", "unsupported", "unknown"]);

/* ── Intent ────────────────────────────────────────────────────────────── */

const RE_MENU = /^\s*(menu|main menu|start|options?|मेनू)\s*[.!]*\s*$/i;
const RE_GREETING =
  /^\s*(hi+|hey+|hello+|helo|hlo|hii+|namaste|namaskar|नमस्ते|नमस्कार|हाय|हेलो|ram ram|jai hind|good (morning|afternoon|evening))\b/i;
const RE_HUMAN =
  /(team|call|phone kar|baat kar|baat karni|baat karna|talk|agent|insaan|human|contact|madad|help|सम्पर्क|संपर्क|बात|कॉल)/i;
const RE_RATES = /(price|rate|charges?|fees?|kitna|kitne|paisa|paise|commission|kamai|earning|मूल्य|कीमत|चार्ज|फीस|कमीशन)/i;
const RE_QR = /(\bqr\b|software|सॉफ्टवेयर|क्यूआर)/i;
const RE_PARTNER =
  /(partner|signup|sign up|register|registration|join|judna|juden|jude|jud sakte|franchise|id kaise|id chahiye|पार्टनर|रजिस्टर|रजिस्ट्रेशन|जुड़|फ्रेंचाइजी)/i;
const RE_PARTNER_STRONG = /(partner|franchise|\bvle\b|\bcsc\b|id kaise|id chahiye|पार्टनर|फ्रेंचाइजी)/i;
const RE_STATUS =
  /(\bstatus\b|stithi|sthiti|स्थिति|स्टेटस|kahan tak|kaha tak|kab tak milega|\btrack\b|meri application|mera form|my application)/i;
const RE_APPLY =
  /(\bapply\b|apply kar|aavedan|avedan|aawedan|आवेदन|अप्लाई|form bhar|banwana|banwani|banvana|banwane|banana hai|banani hai|बनवाना|बनवानी|बनाना है|yojana|योजना|\bscheme\b|i want|i need|chahiye mujhe|mujhe .* chahiye)/i;
const RE_LINK = /(\blink\b|लिंक)/i;
const RE_SERVICES =
  /(service|sewa|seva|kaam|work|list|pan\b|aadha?ar|voter|licen[cs]e|\bdl\b|gst|itr|pvc|certificate|praman|ration|ayushman|सेवा|सर्विस|आधार|पैन|राशन)/i;

/** Map a button/list tap or a typed message to what the person wants. */
export function detectIntent(text: string | null, replyId: string | null): BotIntent | null {
  switch (replyId) {
    case BOT_IDS.partner:
      return "partner";
    case BOT_IDS.services:
      return "services";
    case BOT_IDS.qr:
      return "qr";
    case BOT_IDS.human:
      return "human";
    case BOT_IDS.signup:
      return "signup";
    case BOT_IDS.menu:
      return "menu";
    case BOT_IDS.apply:
      return "apply";
    case BOT_IDS.status:
      return "status";
    default:
      if (slugFromServiceId(replyId) || replyId === JOURNEY_IDS.serviceOther) return "apply";
      break;
  }
  const t = String(text ?? "").trim();
  if (!t) return null;
  if (RE_MENU.test(t)) return "menu";
  if (RE_STATUS.test(t)) return "status";
  if (RE_HUMAN.test(t)) return "human";
  if (RE_APPLY.test(t) && !RE_PARTNER_STRONG.test(t)) return "apply";
  if (RE_RATES.test(t)) return "human";
  if (RE_QR.test(t)) return "qr";
  if (RE_PARTNER.test(t)) return "partner";
  if (RE_SERVICES.test(t)) return "services";
  if (RE_GREETING.test(t)) return "menu";
  return null;
}

/* ── Copy ──────────────────────────────────────────────────────────────── */

function firstName(profileName: string | null): string {
  const name = String(profileName ?? "").trim().split(/\s+/)[0] ?? "";
  // Only a plain name; never echo odd characters or long strings back.
  return /^[\p{L}.]{2,20}$/u.test(name) ? ` ${name}` : "";
}

const FOOTER = "DigiConnect Dukan · RNoS India";

function menuMessage(profileName: string | null, opening?: string): BotMessage {
  const body =
    opening ??
    `Hi${firstName(profileName)} 👋\n` +
      "DigiConnect Dukan mein aapka swagat hai!\n\n" +
      "Apne liye kisi service (Driving Licence, Voter ID, Passport, ITR…) ke liye *apply* karna hai, " +
      "ya CSC / VLE / Cyber Cafe ke liye *DC Partner* banna hai — dono yahin se.\n\n" +
      "Neeche *Option chuniye* dabaiye 👇";
  return {
    kind: "interactive",
    preview: body,
    interactive: {
      type: "list",
      body: { text: body },
      footer: { text: FOOTER },
      action: {
        button: "Option chuniye",
        sections: [
          {
            title: "Options",
            rows: [
              { id: KAMAL_IDS.start, title: "CM KAMAL Yojana form", description: "UP ki mahilaon ke liye · form bharna FREE" },
              { id: BOT_IDS.apply, title: "Service ke liye apply", description: "Apni application online shuru karein" },
              { id: BOT_IDS.status, title: "Application status", description: "Apni application ki taaza jaankari" },
              { id: BOT_IDS.partner, title: "DC Partner kaise banein", description: "Signup aur partner ke fayde" },
              { id: BOT_IDS.services, title: "Services ki list", description: "35+ digital aur government services" },
              { id: BOT_IDS.qr, title: "FREE QR Print Software", description: "Abhi bilkul FREE · poori setup guide" },
              { id: BOT_IDS.human, title: "Team se baat karein", description: "Hamari team aapko yahin reply karegi" },
            ],
          },
        ],
      },
    },
  };
}

function signupMessage(body: string): BotMessage {
  return {
    kind: "interactive",
    preview: `${body}\n[Signup karein → ${VLE_BOT_SIGNUP_URL}]`,
    interactive: {
      type: "cta_url",
      body: { text: body },
      footer: { text: "Sawaal ho to 'menu' likhein" },
      action: {
        name: "cta_url",
        parameters: { display_text: "Signup karein", url: VLE_BOT_SIGNUP_URL },
      },
    },
  };
}

function partnerMessage(): BotMessage {
  return signupMessage(
    "DC Partner banke aap apne center se 35+ digital services de sakte hain:\n\n" +
      "✅ Har complete service par commission\n" +
      "✅ Partner panel: customers, applications aur status ek jagah\n" +
      "✅ Wallet aur payout history\n" +
      "✅ Marketing creatives aur WhatsApp captions\n" +
      "✅ Onboarding help aur support desk\n\n" +
      "Signup form sirf 2–3 minute ka hai. Neeche *Signup karein* dabaiye 👇",
  );
}

function servicesMessage(): BotMessage {
  const body =
    "DigiConnect Dukan par 35+ digital aur government services:\n\n" +
    "✅ PAN Card\n✅ Voter ID\n✅ Driving Licence\n✅ Aadhaar Services\n" +
    "✅ PVC Card Printing\n✅ GST Registration & ITR\n✅ Government Certificates\n" +
    "✅ Aur bhi bahut si services\n" +
    "✅ QR Print Software (abhi FREE)\n\n" +
    "Ye sab services DC Partner banke apne center se dijiye. Rates ke liye *Team se baat* dabaiye.\n\n" +
    "Khud ke liye apply karna hai? *apply* likhiye.";
  return {
    kind: "interactive",
    preview: body,
    interactive: {
      type: "button",
      body: { text: body },
      footer: { text: FOOTER },
      action: {
        buttons: [
          { type: "reply", reply: { id: BOT_IDS.signup, title: "Partner banein" } },
          { type: "reply", reply: { id: BOT_IDS.qr, title: "QR setup guide" } },
          { type: "reply", reply: { id: BOT_IDS.human, title: "Team se baat" } },
        ],
      },
    },
  };
}

export const VLE_BOT_PARTNER_LOGIN_URL = "https://www.rnos.in/dc-partner/login";
export const VLE_BOT_PRINT_COUNTER_URL = "https://www.rnos.in/dc-partner/print";

/**
 * The QR print counter ("Digi Print"), step by step, as the partner panel at
 * /dc-partner/print sets it up. Two messages: the guide, then the signup button
 * for someone who is not a DC Partner yet.
 */
function qrMessages(): BotMessage[] {
  const guide =
    "🖨️ *FREE QR Print Software — poori setup guide*\n" +
    "Abhi ye service bilkul *FREE* hai.\n\n" +
    "*Kaise kaam karta hai:* Customer aapke counter ka QR scan karta hai, apni file bhejta hai, online pay karta hai, " +
    "aur aapka printer turant print kar deta hai. Har payment aapke wallet mein aati hai.\n\n" +
    "*Setup (10–15 minute):*\n\n" +
    "*1. DC Partner banein*\n" +
    "Signup form bhariye (neeche button hai). Approval ke baad apne Partner panel mein login kijiye:\n" +
    `${VLE_BOT_PARTNER_LOGIN_URL}\n\n` +
    "*2. Print counter banaiye*\n" +
    `Panel mein *Print counter* kholiye (${VLE_BOT_PRINT_COUNTER_URL}). Apni dukaan ka naam likhiye, jo customer ko dikhega ` +
    "(jaise \"Sharma Print Point\"), aur *Counter banaiye* dabaiye.\n\n" +
    "*3. Rate aur settings*\n" +
    "Per page rate bhariye: A4 black & white, A4 colour, A3. Colour / A3 ON-OFF kijiye. " +
    "Chahein to \"Print se pehle main approve karunga\" ON rakhiye.\n\n" +
    "*4. Printer wale computer par Print Station*\n" +
    "Jis Windows computer se printer juda hai, usi par panel kholiye aur *Print Station download* dabaiye.\n" +
    "• Zip ko Extract kijiye\n" +
    "• \"Start Print Station\" par ek baar double-click — bas, hamesha ke liye install\n" +
    "Panel mein *Connected* dikhne lagega. Computer on aur internet se juda rehna chahiye.\n\n" +
    "*5. QR poster lagaiye*\n" +
    "Panel se apna QR poster download karke print kijiye aur counter par lagaiye.\n\n" +
    "Ho gaya! ✅ Ab customer QR scan karke print karwa sakte hain.\n\n" +
    "Kahin atak jaayein to *team* likhiye, hum setup mein madad karenge.";
  return [
    { kind: "text", body: guide },
    signupMessage("Abhi DC Partner nahi hain? Pehle signup kijiye — QR Print Software abhi FREE hai 👇"),
  ];
}

function handoffMessage(reason: "asked" | "unclear" | "media"): BotMessage {
  const opening =
    reason === "asked"
      ? "Theek hai 👍 Hamari team jaldi hi aapko yahin WhatsApp par reply karegi."
      : reason === "media"
        ? "Aapka message mil gaya 👍 Hamari team ise dekh kar jaldi hi yahin reply karegi."
        : "Aapka sawaal hamari team ko bhej diya hai 👍 Woh jaldi hi yahin reply karenge.";
  return {
    kind: "text",
    body:
      `${opening}\n\n` +
      "Tab tak apna sawaal ya apna naam aur zila (district) yahan likh dijiye.\n\n" +
      `Partner signup abhi karna ho to: ${VLE_BOT_SIGNUP_URL}\n\n` +
      "Menu dobara dekhne ke liye *menu* likhein.",
  };
}

/* ── MSME / Udyam offer ───────────────────────────────────────────────── */

/** Meta ads for the MSME offer. Add each new MSME ad's id here. */
export const MSME_AD_IDS: ReadonlySet<string> = new Set<string>([
  "120253948781480116", // MSME FREE* | cashback maths
  "120253948782400116", // MSME FREE* | loan angle
  "120253948782740116", // MSME FREE* | new year
  "120253948816110116", // MSME FREE* | owner poster
]);
export const MSME_SLUG = "msme-certificate";
const RE_MSME = /\b(msme|udyam|udhyam|udyog\s*aadh?aa?r|udyog\s*adhar)\b|उद्यम|उद्योग\s*आधार|एमएसएमई/i;

/** The chat is about the MSME offer: its ad, or the customer names it. */
export function isMsmeChat(input: Pick<BotInput, "text" | "adId" | "adText">): boolean {
  if (input.adId && MSME_AD_IDS.has(input.adId)) return true;
  return RE_MSME.test(String(input.text ?? "")) || RE_MSME.test(String(input.adText ?? ""));
}

/** How the offer works, with the real wallet maths (₹500 bonus, 50% cap, 100% first cashback). */
export function msmeOfferMessage(lang: JourneyLang): BotMessage {
  const body =
    lang === "hi"
      ? "🎉 *नए साल का ऑफ़र: MSME / Udyam रजिस्ट्रेशन असल में FREE*\n\n" +
        "• फ़ीस ₹499\n" +
        "• साइन-अप पर वॉलेट में ₹500 बोनस\n" +
        "• ₹249 वॉलेट से कटेंगे, आप सिर्फ़ ₹250 भरेंगे\n" +
        "• पहली सर्विस पर 100% कैशबैक: ₹250 वापस वॉलेट में ✅\n\n" +
        "_कैशबैक वॉलेट में मिलता है, अगली सर्विस में काम आता है। DigiConnect Dukan निजी सेवा केंद्र है, सरकारी विभाग नहीं।_"
      : lang === "en"
        ? "🎉 *New Year offer: MSME / Udyam registration effectively FREE*\n\n" +
          "• Fee ₹499\n" +
          "• ₹500 signup bonus in your wallet\n" +
          "• ₹249 is paid from the wallet, you pay only ₹250\n" +
          "• 100% cashback on your first service: ₹250 back in your wallet ✅\n\n" +
          "_Cashback comes to your wallet for your next service. DigiConnect Dukan is a private service centre, not a government office._"
        : "🎉 *New Year offer: MSME / Udyam registration asal mein FREE*\n\n" +
          "• Fees ₹499\n" +
          "• Signup pe wallet mein ₹500 bonus\n" +
          "• ₹249 wallet se katenge, aap sirf ₹250 bharenge\n" +
          "• Pehli service pe 100% cashback: ₹250 wapas wallet mein ✅\n\n" +
          "_Cashback wallet mein milta hai, agli service mein kaam aata hai. DigiConnect Dukan private seva kendra hai, sarkari vibhag nahi._";
  return { kind: "text", body };
}

function startMsme(input: BotInput): BotDecision | null {
  const service = (input.catalog ?? []).find((c) => c.slug === MSME_SLUG);
  if (!service) return null;
  const asked = askName(input, { slug: service.slug, title: service.title });
  if (asked.action !== "send") return asked;
  return { ...asked, messages: [msmeOfferMessage(langFor(input)), ...asked.messages] };
}

/* ── Decision ──────────────────────────────────────────────────────────── */

function state(prev: BotState | null, step: BotStep, now: Date, unknownCount = 0): BotState {
  const iso = now.toISOString();
  return { step, unknownCount, startedAt: prev?.startedAt ?? iso, updatedAt: iso };
}

function answer(intent: BotIntent, input: BotInput): BotDecision {
  const { state: prev, now, profileName } = input;
  switch (intent) {
    case "menu":
      return { action: "send", intent, messages: [menuMessage(profileName)], nextState: state(prev, "menu", now), handoff: false };
    case "partner":
      return { action: "send", intent, messages: [partnerMessage()], nextState: state(prev, "partner", now), handoff: false };
    case "signup":
      return {
        action: "send",
        intent,
        messages: [signupMessage("Bahut badhiya! 🎉 DC Partner signup form neeche diye button se bhariye. Sirf 2–3 minute lagenge 👇")],
        nextState: state(prev, "signup", now),
        handoff: false,
      };
    case "services":
      return { action: "send", intent, messages: [servicesMessage()], nextState: state(prev, "services", now), handoff: false };
    case "qr":
      return { action: "send", intent, messages: qrMessages(), nextState: state(prev, "qr", now), handoff: false };
    case "human":
      return { action: "send", intent, messages: [handoffMessage("asked")], nextState: state(prev, "handoff", now), handoff: true };
    case "apply":
      return startApply(input);
    case "status": {
      const lang = langFor(input);
      return {
        action: "send",
        intent,
        messages: [],
        nextState: { ...state(prev, "status", now), lang },
        handoff: false,
        effects: { lookupStatus: { lang } },
      };
    }
  }
}

/* ── Customer application journey ──────────────────────────────────────── */

function langFor(input: BotInput): JourneyLang {
  return detectJourneyLang(input.text, input.state?.lang);
}

function journeyState(input: BotInput, step: BotStep, journey: BotJourney | null, unknownCount = 0): BotState {
  return { ...state(input.state, step, input.now, unknownCount), lang: langFor(input), journey };
}

/** Service known → ask the name; otherwise show the service list. */
function startApply(input: BotInput): BotDecision {
  const lang = langFor(input);
  const catalog = input.catalog ?? [];
  const fromTap = slugFromServiceId(input.replyId);
  const service = fromTap
    ? (catalog.find((s) => s.slug === fromTap) ?? null)
    : input.replyId
      ? null
      : matchCatalogService(input.text, catalog);
  if (service) return askName(input, { slug: service.slug, title: service.title });
  return {
    action: "send",
    intent: "apply",
    messages: [askServiceMessage(lang, catalog)],
    nextState: journeyState(input, "apply_service", null),
    handoff: false,
  };
}

function askName(input: BotInput, journey: BotJourney): BotDecision {
  const lang = langFor(input);
  return {
    action: "send",
    intent: "apply",
    messages: [askNameMessage(lang, journey.title)],
    nextState: journeyState(input, "apply_name", journey),
    handoff: false,
  };
}

function sendLink(input: BotInput, journey: BotJourney & { name: string }): BotDecision {
  const lang = langFor(input);
  return {
    action: "send",
    intent: "apply",
    messages: [],
    nextState: journeyState(input, "apply_link", journey),
    handoff: false,
    effects: { createJourney: { slug: journey.slug, title: journey.title, name: journey.name, lang } },
  };
}

function journeyHandoff(input: BotInput): BotDecision {
  return {
    action: "send",
    intent: "unknown",
    messages: [serviceNotFoundMessage(langFor(input))],
    nextState: journeyState(input, "handoff", input.state?.journey ?? null),
    handoff: true,
  };
}

/**
 * The next step of a journey already under way, or null when this message is
 * not part of it (then the normal menu logic answers).
 */
function continueJourney(input: BotInput, intent: BotIntent | null): BotDecision | null {
  const prev = input.state;
  if (!prev) return null;
  // A different choice (menu, team, status, partner…) always wins.
  if (intent && intent !== "apply" && intent !== "services") return null;

  if (prev.step === "apply_service") {
    if (input.replyId === JOURNEY_IDS.serviceOther) return journeyHandoff(input);
    const catalog = input.catalog ?? [];
    const tapped = slugFromServiceId(input.replyId);
    const service = tapped ? catalog.find((s) => s.slug === tapped) : matchCatalogService(input.text, catalog);
    if (service) return askName(input, { slug: service.slug, title: service.title });
    if (prev.unknownCount >= 1) return journeyHandoff(input);
    return {
      action: "send",
      intent: "apply",
      messages: [askServiceMessage(langFor(input), catalog)],
      nextState: journeyState(input, "apply_service", null, prev.unknownCount + 1),
      handoff: false,
    };
  }

  if (prev.step === "apply_name" && prev.journey) {
    const name = parseCustomerName(input.text);
    if (name) return sendLink(input, { ...prev.journey, name });
    if (prev.unknownCount >= 1) {
      const fallback = parseCustomerName(input.profileName);
      if (fallback) return sendLink(input, { ...prev.journey, name: fallback });
      return journeyHandoff(input);
    }
    return {
      action: "send",
      intent: "apply",
      messages: [nameRetryMessage(langFor(input))],
      nextState: journeyState(input, "apply_name", prev.journey, prev.unknownCount + 1),
      handoff: false,
    };
  }

  // Link already sent: "link" asks for a fresh one.
  if (prev.step === "apply_link" && prev.journey?.name && RE_LINK.test(String(input.text ?? ""))) {
    return sendLink(input, { ...prev.journey, name: prev.journey.name });
  }
  return null;
}

/**
 * Decide the bot's reply to one inbound message. Returns `none` whenever a
 * person is (or should be) handling the chat.
 */
export function decideBotReply(input: BotInput): BotDecision {
  if (input.isFlowSubmission) return { action: "none", reason: "flow_submission" };
  if (input.optedOut) return { action: "none", reason: "opted_out" };
  if (input.staffRepliedRecently) return { action: "none", reason: "staff_active" };
  if (IGNORED_TYPES.has(input.type)) return { action: "none", reason: "ignored_type" };

  const prev = input.state;
  const intent = input.type === "request_welcome" ? "menu" : detectIntent(input.text, input.replyId);

  // The MSME offer: its ad, or "MSME/Udyam" in a chat not already applying.
  const midJourney = prev?.step === "apply_service" || prev?.step === "apply_name";
  if (!MEDIA_TYPES.has(input.type) && !input.replyId && !midJourney && isMsmeChat(input)) {
    const alreadyMsme = prev?.journey?.slug === MSME_SLUG && prev.step === "apply_link";
    const msme = alreadyMsme ? null : startMsme(input);
    if (msme) return msme;
  }

  // Handed to the team: stay quiet unless the person asks for the menu or their status.
  if (prev?.step === "handoff") {
    if (intent === "menu" || intent === "status") return answer(intent, input);
    if (intent === "apply" && input.replyId) return answer(intent, input);
    return { action: "none", reason: "handed_off" };
  }

  // In the middle of an application: the service list, the name, the link.
  if (!MEDIA_TYPES.has(input.type)) {
    const next = continueJourney(input, intent);
    if (next) return next;
  }

  // Voice notes, photos, documents: a person should look at them.
  if (MEDIA_TYPES.has(input.type)) {
    if (!prev && !input.isNewConversation && !input.fromAd) return { action: "none", reason: "not_started" };
    return {
      action: "send",
      intent: "unknown",
      messages: [handoffMessage("media")],
      nextState: state(prev, "handoff", input.now),
      handoff: true,
    };
  }

  if (!prev) {
    // Start only for new chats, ad chats, a greeting or a clear question —
    // never in the middle of an existing customer's conversation.
    if (!input.isNewConversation && !input.fromAd && !intent) return { action: "none", reason: "not_started" };
    return answer(intent ?? "menu", input);
  }

  if (intent) return answer(intent, input);

  // Could not place the message: show the menu once more, then hand over.
  if (prev.unknownCount >= 1) {
    return {
      action: "send",
      intent: "unknown",
      messages: [handoffMessage("unclear")],
      nextState: state(prev, "handoff", input.now),
      handoff: true,
    };
  }
  return {
    action: "send",
    intent: "unknown",
    messages: [
      menuMessage(
        input.profileName,
        "Maaf kijiye, main ye samajh nahi paaya 🙏\n\nNeeche *Option chuniye* dabakar sahi option chuniye, ya *team* likhein 👇",
      ),
    ],
    nextState: state(prev, "unknown", input.now, prev.unknownCount + 1),
    handoff: false,
  };
}

/** Read a stored bot state, tolerating anything malformed. */
export function readBotState(metadata: unknown): BotState | null {
  const raw = metadata && typeof metadata === "object" ? (metadata as Record<string, unknown>).vle_bot : null;
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const steps: BotStep[] = [
    "menu", "partner", "services", "qr", "human", "signup", "unknown", "handoff",
    "apply", "status", "apply_service", "apply_name", "apply_link",
  ];
  if (!steps.includes(r.step as BotStep)) return null;
  const lang = r.lang === "hi" || r.lang === "en" || r.lang === "hinglish" ? r.lang : undefined;
  const j = r.journey && typeof r.journey === "object" ? (r.journey as Record<string, unknown>) : null;
  const journey =
    j && typeof j.slug === "string" && typeof j.title === "string"
      ? { slug: j.slug, title: j.title, ...(typeof j.name === "string" ? { name: j.name } : {}) }
      : null;
  return {
    ...(lang ? { lang } : {}),
    ...(journey ? { journey } : {}),
    step: r.step as BotStep,
    unknownCount: Number.isFinite(Number(r.unknownCount)) ? Math.max(0, Number(r.unknownCount)) : 0,
    startedAt: typeof r.startedAt === "string" ? r.startedAt : new Date(0).toISOString(),
    updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : new Date(0).toISOString(),
  };
}

/** A message that is only a link (or links), with no words to talk to. */
export function isBareLink(body: string): boolean {
  const t = body.trim();
  if (!t) return false;
  return /^(\S*https?:\/\/\S+\s*)+$/i.test(t);
}
