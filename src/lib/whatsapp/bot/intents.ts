/**
 * Rule-based intent detection for the WhatsApp bot. Pure: no I/O.
 *
 * Order matters: a tapped button/list id is the most reliable signal, then
 * words that mean "get me a person" or "something is wrong" (those always win
 * over a cheerful menu), then everything else. Customers write in Hinglish,
 * Hindi in Latin script and English, so the patterns cover all three.
 */

export const REPLY_IDS = {
  services: "menu:services",
  status: "menu:status",
  human: "menu:human",
  menu: "menu:main",
} as const;

export const SERVICE_REPLY_PREFIX = "svc:";

export type BotIntent =
  | "greeting"
  | "menu"
  | "services"
  | "service_detail"
  | "application_status"
  | "human"
  | "complaint"
  | "thanks"
  | "opt_out"
  | "opt_in"
  | "unknown";

export type DetectedIntent = {
  intent: BotIntent;
  /** For service_detail picked from the list: the service slug. */
  serviceSlug?: string;
  /** Which rule matched — for the audit log. */
  rule: string;
};

const OPT_OUT = /^\s*(stop|unsubscribe|opt[\s-]?out|band karo)\s*[.!]*\s*$/i;
const OPT_IN = /^\s*(start|unstop|opt[\s-]?in|shuru karo)\s*[.!]*\s*$/i;

const PATTERNS: Array<{ intent: BotIntent; rule: string; re: RegExp }> = [
  {
    intent: "complaint",
    rule: "complaint_words",
    re: /\b(complain(t)?|shikayat|fraud|cheat(ed|ing)?|dhokha|refund|paisa wapas|money back|scam|legal notice|consumer court|bahut bura|worst|pathetic|gussa)\b/i,
  },
  {
    intent: "human",
    rule: "human_words",
    re: /\b(human|agent|executive|staff|person|insaan|aadmi|team se baat|baat kar(ni|na|wa)|call (me|karo|kijiye)|phone karo|talk to (someone|team|a person)|real person|manager)\b/i,
  },
  {
    intent: "application_status",
    rule: "status_words",
    re: /\b(status|track(ing)?|kab tak|kahan tak|kya hua|update|progress|application (ka|ki|kya)|mera (application|form|kaam)|ready hua|ban gaya)\b/i,
  },
  {
    intent: "services",
    rule: "services_words",
    re: /\b(services?|seva(yein|en)?|kya kya|list|menu|options?|kaun si|kaunsi|price list|rate list)\b/i,
  },
  {
    intent: "thanks",
    rule: "thanks_words",
    re: /^\s*(thanks?|thank you|thx|ty|shukriya|dhanyavaad|dhanyawad|ok(ay)?|ok thanks|theek hai|thik hai|done|great|nice|👍|🙏)\s*[.!]*\s*$/i,
  },
  {
    intent: "greeting",
    rule: "greeting_words",
    re: /^\s*(hi+|hello+|hey+|hii+|helo|namaste|namaskar|salaam|assalam(u|o)? ?alaikum|good (morning|afternoon|evening)|ram ram|jai hind|hlo|start chat)\b/i,
  },
];

export function normalizeIncomingText(text: string | null | undefined): string {
  return String(text ?? "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1000);
}

export function detectIntent(input: {
  text: string | null | undefined;
  replyId?: string | null;
  type?: string | null;
}): DetectedIntent {
  const replyId = String(input.replyId ?? "").trim();
  if (replyId) {
    if (replyId === REPLY_IDS.services) return { intent: "services", rule: "reply_id" };
    if (replyId === REPLY_IDS.status) return { intent: "application_status", rule: "reply_id" };
    if (replyId === REPLY_IDS.human) return { intent: "human", rule: "reply_id" };
    if (replyId === REPLY_IDS.menu) return { intent: "menu", rule: "reply_id" };
    if (replyId.startsWith(SERVICE_REPLY_PREFIX)) {
      const slug = replyId.slice(SERVICE_REPLY_PREFIX.length).toLowerCase();
      if (/^[a-z0-9][a-z0-9-]{0,99}$/.test(slug)) return { intent: "service_detail", serviceSlug: slug, rule: "reply_id" };
    }
  }

  if (input.type === "request_welcome") return { intent: "greeting", rule: "request_welcome" };

  const text = normalizeIncomingText(input.text);
  if (!text) return { intent: "unknown", rule: "empty" };
  if (OPT_OUT.test(text)) return { intent: "opt_out", rule: "opt_out_keyword" };
  if (OPT_IN.test(text)) return { intent: "opt_in", rule: "opt_in_keyword" };

  for (const pattern of PATTERNS) {
    if (pattern.re.test(text)) return { intent: pattern.intent, rule: pattern.rule };
  }
  return { intent: "unknown", rule: "no_rule" };
}

export type CatalogMatchable = { slug: string; title: string };

/**
 * "pan card banwana hai" → the PAN service. Scores each service by how many of
 * its title's meaningful words appear in the text; needs a clear winner so
 * "card" alone does not pick one of five card services.
 */
export function matchServiceByText<T extends CatalogMatchable>(text: string, services: T[]): T | null {
  const haystack = ` ${normalizeIncomingText(text).toLowerCase().replace(/[^a-z0-9ऀ-ॿ ]/g, " ")} `;
  if (haystack.trim().length < 2) return null;
  const STOP = new Set(["card", "service", "services", "online", "apply", "new", "the", "and", "for", "of", "certificate", "registration"]);

  let best: { service: T; score: number } | null = null;
  let tie = false;
  for (const service of services) {
    const words = service.title
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, " ")
      .split(" ")
      .filter((w) => w.length >= 2 && !STOP.has(w));
    if (!words.length) continue;
    const hits = words.filter((w) => haystack.includes(` ${w} `)).length;
    if (!hits) continue;
    const score = hits / words.length + hits * 0.01;
    if (!best || score > best.score) {
      best = { service, score };
      tie = false;
    } else if (score === best.score) {
      tie = true;
    }
  }
  if (!best || tie || best.score < 0.5) return null;
  return best.service;
}
