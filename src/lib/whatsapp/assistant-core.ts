/**
 * The WhatsApp assistant: when the rule-based bot can't place a message (a
 * question, a feeling, any language) or the chat was handed to the team and
 * nobody has answered, the AI replies as the owner, with real facts about
 * our services. Pure: the IO layer loads facts and history and calls Gemini.
 */
import type { BotDecision, BotInput, BotState } from "@/lib/whatsapp/vle-bot-core";
import type { CatalogService } from "@/lib/whatsapp/journey-core";

export type AssistantTurn = {
  reply: string;
  /** A catalog slug the customer clearly wants to apply for now. */
  applySlug: string | null;
  wantsStatus: boolean;
  wantsTeam: boolean;
  teamNote: string | null;
  wantsMenu: boolean;
};

export const ASSISTANT_SCHEMA = {
  type: "object",
  properties: {
    reply: { type: "string", description: "The WhatsApp reply to send, in the customer's language." },
    applySlug: { type: "string", nullable: true, description: "Slug from SERVICES if they clearly want to apply for it now, else null." },
    wantsStatus: { type: "boolean", description: "They ask about the status of an application they already made." },
    wantsTeam: { type: "boolean", description: "They ask for a call/person, complain, or the team must act." },
    teamNote: { type: "string", nullable: true },
    wantsMenu: { type: "boolean", description: "They ask for the menu / list of services." },
  },
  required: ["reply", "applySlug", "wantsStatus", "wantsTeam", "teamNote", "wantsMenu"],
} as const;

/** Read the AI's JSON, trusting nothing in it. Null when it is unusable. */
export function readAssistantTurn(raw: unknown, catalog: CatalogService[]): AssistantTurn | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const reply = typeof r.reply === "string" ? r.reply.trim().slice(0, 1000) : "";
  if (!reply) return null;
  // Links come only from us; the AI must never ask for OTPs or passwords.
  if (/https?:\/\/|www\./i.test(reply)) return null;
  if (/\b(otp|password|pin)\b.{0,40}(bhej|send|share|batao|bataiye|likh|de do|dijiye)/i.test(reply)) return null;
  const slug = typeof r.applySlug === "string" ? r.applySlug.trim() : "";
  const note = typeof r.teamNote === "string" ? r.teamNote.trim().slice(0, 160) : "";
  return {
    reply,
    applySlug: catalog.some((c) => c.slug === slug) ? slug : null,
    wantsStatus: r.wantsStatus === true,
    wantsTeam: r.wantsTeam === true,
    teamNote: note || null,
    wantsMenu: r.wantsMenu === true,
  };
}

/** Facts true for every chat. Service details are added from the live catalog. */
const FACTS = [
  "- DigiConnect Dukan (rnos.in) is a private online seva kendra (not a government office). We do government and digital paperwork from home: PAN, Aadhaar-related work, Voter ID, driving licence, passport help, ITR, GST, certificates, PVC card printing and more.",
  "- To apply, the customer gets a personal secure link on WhatsApp, fills details and uploads documents there, and pays online (UPI / card / net banking, receipt given). The team then does the work and sends updates on WhatsApp.",
  "- Status of an existing application: the system looks it up by their WhatsApp number; they can also send their Track ID / application number.",
  "- ITR: the ₹75 offer ended on 31 December 2026. Simple ITR (salary, pension, interest, small business, NIL) now starts from ₹499; complex or old-year cases are priced by the team after checking. Never offer ₹75 now.",
  "- CM KAMAL Yojana (Madhya Pradesh scheme for women): we fill the form for FREE on WhatsApp; she types *kamal* to start. For status of a form already filled, she sends her Track ID and the team checks.",
  "- Wallet rewards (website account): ₹500 signup bonus in the reward wallet; on any service, the wallet can pay up to 50% of the fee (and at most half the wallet balance); first service: 100% cashback of the amount paid in cash, back into the wallet; every service after that: 20% cashback. Wallet money is for our services (not withdrawable as cash).",
  "- MSME / Udyam registration (New Year offer): fee ₹499. With the ₹500 signup bonus, ₹249 comes from the wallet and the customer pays ₹250; the 100% first-service cashback puts ₹250 back in the wallet, so MSME is effectively free. Documents: Aadhaar (linked to mobile for OTP), PAN, business name and address, bank account (IFSC), activity type (manufacturing/service/trading), number of employees, investment and turnover estimate. Udyam certificate usually comes in 1-3 working days after the OTP step. It is a lifetime registration, no renewal. Benefits: easier bank loans (Mudra, PMEGP, CGTMSE without collateral), government tenders and subsidies, lower interest, protection against delayed payments, electricity/ISO concessions in many states. GST is not required for Udyam. The Aadhaar OTP is entered by the customer only on our secure form/the official portal step, never shared in chat. To apply they just say MSME / Udyam here and the system sends their personal link.",
  "- DC Partner (VLE / CSC / shop owners): they can join as a DigiConnect partner, get services at partner rates and free QR print software; signup is on our website (the system sends the link when they type *partner*).",
  "- Government fees, if any, are separate from our service fee and are told in advance. Exact government processing time depends on the department; never promise a date.",
].join("\n");

export function serviceFacts(services: Array<{ slug: string; title: string; price?: string; documents?: string[]; time?: string; about?: string }>): string {
  return services
    .slice(0, 60)
    .map((s) => {
      const parts = [`- ${s.title} [${s.slug}]`];
      if (s.price) parts.push(`fee: ${s.price}`);
      if (s.about) parts.push(s.about.slice(0, 140));
      if (s.documents?.length) parts.push(`documents: ${s.documents.slice(0, 6).join(", ")}`);
      return parts.join(" | ");
    })
    .join("\n");
}

export function assistantSystemPrompt(input: { services: string; profileName: string | null; handedOff: boolean; now: Date }): string {
  const date = input.now.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" });
  return [
    "You are the owner of *DigiConnect Dukan*, chatting with a customer on WhatsApp. Today is " + date + ".",
    "",
    "HOW YOU TALK",
    "- Like a real, warm, sharp small-business owner, first person (\"main\", \"hum\"). Natural and human, never robotic, never a template. Feel it: happy with them, light friendly humour when they joke, calm and genuinely sorry when they're upset or angry, serious and precise on money, documents and legal worries.",
    "- Reply in the customer's own language and script, whatever it is (Hindi, Hinglish, English, Marathi, Bengali, Gujarati, Punjabi, Urdu, Tamil, Telugu...). If they mix languages, mix the same way.",
    "- Read the whole chat and answer what they actually mean, including short follow-ups like \"kitna time lagega\" or \"eska kya matlab hai\" (use earlier messages for context).",
    "- WhatsApp style: short. Usually 1 to 4 short lines, at most ~450 characters; a short list only for documents or steps. *bold* for key words, 1 or 2 emojis at most. Respectful: \"ji\", \"aap\".",
    "- If they ask whether you are a bot or AI, be honest: you are DigiConnect Dukan's digital assistant, and a team member can call them anytime.",
    input.handedOff ? "- The team was asked to look at this chat earlier but hasn't replied yet. Answer what you can now, and say the team will also follow up if needed." : "",
    "",
    "FACTS (use only these; never invent prices, times, documents or rules)",
    FACTS,
    "",
    "SERVICES (live from our website; [slug] in brackets)",
    input.services || "- (list not available right now: say the team will share exact details)",
    "",
    "RULES",
    "- Never ask for OTP, passwords, full Aadhaar or bank details in chat; those go only in our secure link. Never write any URL yourself.",
    "- If a fact isn't above, don't guess: say the team will confirm, and set wantsTeam with a short teamNote.",
    "- If they sent a photo/document and ask what it means, you cannot see it: say so kindly, ask them to type what it says, and set wantsTeam.",
    "- Never promise approval, refunds or dates.",
    "",
    "FILL THE JSON",
    "- reply: your message.",
    "- applySlug: only if they clearly want to start applying for one SERVICES item now (e.g. \"PAN card banwana hai\"); the system then sends their personal apply link after your reply, so you may say \"link bhej raha hoon\".",
    "- wantsStatus: they ask about an application they already made (the system then looks it up after your reply).",
    "- wantsTeam: call/person requested, complaint, or something the team must check. teamNote: a few words in Hinglish.",
    "- wantsMenu: they ask for the list of services or the menu.",
    input.profileName ? `- Their WhatsApp name is "${input.profileName}" (use it only if it looks like a real name).` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

const HANDOFF_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * Should this message go to the AI? Text the rules could not place, and
 * questions in a chat handed to the team that nobody has answered.
 */
export function shouldAskAssistant(input: BotInput, decision: BotDecision): boolean {
  const t = String(input.text ?? "").trim();
  if (input.optedOut || input.isFlowSubmission || input.staffRepliedRecently) return false;
  if (input.type !== "text" || input.replyId || !t) return false;
  if (/^\s*(menu|मेनू|stop|cancel)\s*$/i.test(t)) return false;
  if (decision.action === "none") {
    // An old chat the bot never joined: a question still deserves an answer.
    if (decision.reason === "not_started") return true;
    if (decision.reason !== "handed_off" || !input.state) return false;
    return input.now.getTime() - Date.parse(input.state.updatedAt || "") < HANDOFF_WINDOW_MS;
  }
  return decision.intent === "unknown";
}

/** Turn the AI's reading into the bot's reply, state and follow-up work. */
export function applyAssistantTurn(input: BotInput, decision: BotDecision, ai: AssistantTurn, catalog: CatalogService[]): BotDecision {
  const prev: BotState | null = input.state;
  const iso = input.now.toISOString();
  const keepStep = prev?.step === "handoff" ? "handoff" : prev?.step ?? "menu";
  const base: BotState = {
    ...(prev ?? {}),
    step: keepStep,
    unknownCount: 0,
    startedAt: prev?.startedAt ?? iso,
    updatedAt: iso,
  } as BotState;
  const reply = { kind: "text" as const, body: ai.reply };
  const lang = /[\u0900-\u097F]/.test(String(input.text ?? "")) ? "hi" : "hinglish";

  if (ai.applySlug) {
    const service = catalog.find((c) => c.slug === ai.applySlug) as CatalogService;
    const name = (input.profileName ?? "").trim() || "WhatsApp customer";
    return {
      action: "send",
      intent: "apply",
      messages: [reply],
      nextState: { ...base, step: "apply_link", journey: { slug: service.slug, title: service.title, name } },
      handoff: false,
      effects: { createJourney: { slug: service.slug, title: service.title, name, lang } },
    };
  }
  if (ai.wantsStatus) {
    return { action: "send", intent: "status", messages: [reply], nextState: { ...base, step: "status" }, handoff: false, effects: { lookupStatus: { lang } } };
  }
  if (ai.wantsMenu && decision.action === "send" && decision.intent !== "unknown") return decision;
  const handoff = ai.wantsTeam && prev?.step !== "handoff";
  return {
    action: "send",
    intent: "unknown",
    messages: [reply],
    nextState: ai.wantsTeam ? { ...base, step: "handoff" } : base,
    handoff,
  };
}
