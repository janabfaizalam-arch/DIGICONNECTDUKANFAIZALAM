/**
 * One WhatsApp AI for every chat ("the brain").
 *
 * Before this, four bots answered the same number: the CM KAMAL form, the ITR
 * ₹75 chat, the menu/apply bot (MSME and the rest) and a general AI for what
 * the rules could not place. Each kept its own state, so one could talk over
 * another (a finished ITR chat answered inside an MSME application).
 *
 * The brain reads the whole chat and one memory (name, the service being
 * applied for), knows every service, price and offer, and decides the next
 * step. The fixed work stays in code: the apply link, the status lookup, the
 * team notification and the CM KAMAL form. The AI never writes a link or a
 * price that is not in its facts.
 *
 * Pure: brain.ts loads the chat and facts, calls the model and sends.
 */
import { assistantSystemPrompt } from "@/lib/whatsapp/assistant-core";
import { parseCustomerName, type CatalogService, type JourneyLang } from "@/lib/whatsapp/journey-core";

export type BrainState = {
  /** The customer's own name, as they gave it (for the application). */
  name?: string;
  /** A service they want to apply for, waiting only for their name. */
  pendingSlug?: string;
  updatedAt: string;
};

export type BrainTurn = {
  reply: string;
  customerName: string | null;
  applySlug: string | null;
  wantsStatus: boolean;
  wantsTeam: boolean;
  teamNote: string | null;
  startKamal: boolean;
};

export type BrainEffects = {
  createJourney?: { slug: string; title: string; name: string; lang: JourneyLang };
  lookupStatus?: { lang: JourneyLang };
};

export type BrainDecision = {
  reply: string;
  effects: BrainEffects;
  notifyTeam: string | null;
  startKamal: boolean;
  state: BrainState;
  intent: string;
};

export const BRAIN_SCHEMA = {
  type: "object",
  properties: {
    reply: { type: "string", description: "The WhatsApp reply to send, in the customer's language." },
    customerName: {
      type: "string",
      nullable: true,
      description: "The customer's own full name, only if THIS message clearly gives it; else null.",
    },
    applySlug: {
      type: "string",
      nullable: true,
      description: "Slug from SERVICES they want to apply for now (or the pending one once they give their name); else null.",
    },
    wantsStatus: { type: "boolean", description: "They ask about the status of an application they already made." },
    wantsTeam: { type: "boolean", description: "They ask for a call/person, complain, or the team must check something." },
    teamNote: { type: "string", nullable: true },
    startKamal: { type: "boolean", description: "They want to fill the CM KAMAL Yojana form now." },
  },
  required: ["reply", "customerName", "applySlug", "wantsStatus", "wantsTeam", "teamNote", "startKamal"],
} as const;

/** Off unless WHATSAPP_BRAIN is "all" or lists this number (comma separated, last 10 digits). */
export function isBrainEnabledFor(destination: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = String(env.WHATSAPP_BRAIN ?? "").trim().toLowerCase();
  if (!raw || raw === "off" || raw === "false" || raw === "0") return false;
  if (raw === "all" || raw === "on" || raw === "true") return true;
  const mine = destination.replace(/\D/g, "").slice(-10);
  if (mine.length !== 10) return false;
  return raw.split(/[,\s]+/).some((n) => n.replace(/\D/g, "").slice(-10) === mine);
}

export function readBrainState(metadata: unknown): BrainState | null {
  const raw = metadata && typeof metadata === "object" ? (metadata as Record<string, unknown>).brain : null;
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  return {
    name: typeof r.name === "string" && r.name.trim() ? r.name.trim().slice(0, 80) : undefined,
    pendingSlug: typeof r.pendingSlug === "string" && r.pendingSlug.trim() ? r.pendingSlug.trim() : undefined,
    updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : "",
  };
}

/** Read the model's JSON, trusting nothing in it. Null when it is unusable. */
export function readBrainTurn(raw: unknown, catalog: CatalogService[]): BrainTurn | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const reply = typeof r.reply === "string" ? r.reply.trim().slice(0, 1000) : "";
  if (!reply) return null;
  // Links come only from us; the AI must never ask for OTPs or passwords.
  if (/https?:\/\/|www\./i.test(reply)) return null;
  if (/\b(otp|password|pin)\b.{0,40}(bhej|send|share|batao|bataiye|likh|de do|dijiye)/i.test(reply)) return null;
  const slug = typeof r.applySlug === "string" ? r.applySlug.trim() : "";
  const note = typeof r.teamNote === "string" ? r.teamNote.trim().slice(0, 160) : "";
  const name = typeof r.customerName === "string" ? parseCustomerName(r.customerName.trim()) : null;
  return {
    reply,
    customerName: name,
    applySlug: catalog.some((c) => c.slug === slug) ? slug : null,
    wantsStatus: r.wantsStatus === true,
    wantsTeam: r.wantsTeam === true,
    teamNote: note || null,
    startKamal: r.startKamal === true,
  };
}

export function brainSystemPrompt(input: {
  services: string;
  profileName: string | null;
  state: BrainState | null;
  catalog: CatalogService[];
  now: Date;
}): string {
  const pending = input.state?.pendingSlug ? input.catalog.find((c) => c.slug === input.state?.pendingSlug) : null;
  return [
    assistantSystemPrompt({ services: input.services, profileName: input.profileName, handedOff: false, now: input.now }),
    "",
    "YOU ARE THE ONLY ASSISTANT IN THIS CHAT",
    "- You handle everything here: questions, ITR, MSME / Udyam, PAN, GST, every service, offers, wallet, status, complaints. Earlier messages in the chat may be from older bots; read them as context and carry on naturally, never repeat a question already answered.",
    "- To apply for any service, the system needs the customer's own full name (as on Aadhaar). If you don't know it yet, ask for it warmly in your reply and still set applySlug. When they give it, set customerName and applySlug; the system then sends their personal link right after your reply (you may say the link is coming).",
    "- A message that is a request or a sentence (\"msme banwana hai\", \"kya\", \"kitna lagega\") is never a name.",
    "- The apply link has no document upload step: they check details and pay; if a document is needed, the team asks on WhatsApp.",
    "- CM KAMAL Yojana: if she wants to fill the form, set startKamal; the system starts the form questions right after your reply, so keep your reply to one short line.",
    "- Never end with a line that promises a next question unless you ask it in the same reply.",
    "",
    "MEMORY",
    `- Customer name: ${input.state?.name ?? "not known yet"}.`,
    pending ? `- Waiting to apply for: ${pending.title} [${pending.slug}] (only their name is missing).` : "- No application waiting.",
  ].join("\n");
}

/** Turn the model's reading into the reply, the work to do and the new memory. */
export function applyBrainTurn(input: {
  ai: BrainTurn;
  state: BrainState | null;
  catalog: CatalogService[];
  text: string;
  now: Date;
}): BrainDecision {
  const { ai, catalog } = input;
  const prev = input.state;
  const lang: JourneyLang = /[\u0900-\u097F]/.test(input.text) ? "hi" : "hinglish";
  const name = ai.customerName ?? prev?.name;
  const slug = ai.applySlug ?? (ai.customerName && prev?.pendingSlug ? prev.pendingSlug : null);
  const service = slug ? catalog.find((c) => c.slug === slug) : undefined;
  const state: BrainState = { name, pendingSlug: prev?.pendingSlug, updatedAt: input.now.toISOString() };
  const effects: BrainEffects = {};
  let intent = "brain";

  if (service && name) {
    effects.createJourney = { slug: service.slug, title: service.title, name, lang };
    state.pendingSlug = undefined;
    intent = "brain:apply";
  } else if (service) {
    state.pendingSlug = service.slug;
    intent = "brain:ask_name";
  }
  if (ai.wantsStatus && !effects.createJourney) {
    effects.lookupStatus = { lang };
    intent = "brain:status";
  }

  return {
    reply: ai.reply,
    effects,
    notifyTeam: ai.wantsTeam ? ai.teamNote ?? "WhatsApp: team dekhe" : null,
    startKamal: ai.startKamal && !effects.createJourney,
    state,
    intent: ai.startKamal ? "brain:kamal" : intent,
  };
}
