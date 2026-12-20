/**
 * Finding a screen, not a record.
 *
 * The panel already had a search. It searched applications, customers,
 * partners, payments and invoices — data, every time. None of the 62 screens
 * was in it, so typing what you wanted to DO returned records that happened to
 * contain the word, or nothing.
 *
 * That is not theoretical. The button that puts every DC Partner back onto the
 * default password lives on /admin/agency-partners, under the label "Number
 * wale login par laayein", in a section called "DC Partners". Somebody looking
 * for it typed what anyone would type — password, reset, credentials — and the
 * search had nothing to say, because no screen was indexed and no label
 * contains any of those words.
 *
 * So two things are needed, and the second is the one that matters:
 *
 *   1. Index the screens. `flattenAdminNav()` already carries a label and a
 *      plain-words description for each, which covers most of them.
 *
 *   2. Index what people TYPE. A label is what we called it; an alias is what
 *      someone reaches for. "Paisa" is not in any label. Neither is "refund",
 *      "excel", or "password". The aliases below are that bridge, and they are
 *      the part worth extending whenever somebody cannot find something.
 *
 * This runs in the browser with no network call, so screens appear while the
 * data search is still in flight.
 */

import { flattenAdminNav } from "./nav";

export type ScreenHit = {
  href: string;
  label: string;
  description: string;
  /** Higher is a better match. Only used for ordering. */
  score: number;
};

/**
 * What people type, mapped to the screen that answers it.
 *
 * Only for words the label and description do not already contain — anything
 * findable without help does not belong here. Hindi and Hinglish included,
 * because that is how this panel is actually spoken about.
 */
const ALIASES: Record<string, readonly string[]> = {
  "/admin/agency-partners": [
    // The reset-credentials button and the Excel export both live here, and
    // neither word appears in the label or the description.
    "password", "passwords", "credential", "credentials", "reset", "login",
    "username", "dc@123", "excel", "export", "download", "directory",
    "partner password", "password reset", "password badlo", "login theek karo",
  ],
  "/admin/partner-applications": ["approve partner", "naya partner", "new partner", "signup", "join"],
  "/admin/ap-payouts": ["withdrawal", "withdraw", "payout", "paisa", "kamai", "pay partner"],
  "/admin/ap-commissions": ["earning", "earnings", "commission approve", "credit wallet"],
  "/admin/payments": ["refund", "chargeback", "razorpay", "paisa aaya", "transaction"],
  "/admin/payment-reconciliation": ["mismatch", "reconcile", "settlement", "milan"],
  "/admin/offline-invoices": ["bill", "invoice", "receipt", "cash bill"],
  "/admin/diagnostics/otp": ["otp", "code nahi aaya", "sms", "verification"],
  "/admin/diagnostics/payments": ["payment stuck", "order stuck", "gateway"],
  // One screen, so one entry — searching "broadcast" or "outbox" should land
  // on the workspace that holds them rather than on a redirect.
  "/admin/whatsapp": [
    "whatsapp",
    "chat",
    "message",
    "reply",
    "customer message",
    "inbox",
    "broadcast",
    "outbox",
    "template",
    // The health pane's words, which used to be this route's whole entry
    // back when /admin/whatsapp was the health report.
    "sender",
    "number",
    "waba",
    "whatsapp setup",
    "phone number",
  ],
  "/admin/customers": ["walk-in", "walkin", "naya customer", "new customer", "pin"],
  "/admin/applications": ["filing", "status", "assign", "agent", "unassigned"],
  "/admin/project-reports": ["dpr", "project report", "pmfme", "dscr", "bank report"],
  "/admin/balance-sheets": ["p&l", "profit loss", "itr balance", "loan file"],
  "/admin/wallet": ["cashback", "balance", "wallet"],
  "/admin/settings": ["business details", "contact", "address", "config"],
  "/admin/settings/core-config": ["template", "switch", "flag", "low level"],
  "/admin/analytics": ["traffic", "visitors", "google analytics", "ga"],
  "/admin/ads": ["meta", "facebook", "instagram", "campaign", "kharch", "spend", "whatsapp ads"],
  "/admin/automation": ["rule", "trigger", "auto", "workflow"],
  "/admin/branches": ["office", "shakha", "location"],
};

function normalise(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

type Indexed = {
  href: string;
  label: string;
  description: string;
  haystack: string;
  aliases: readonly string[];
};

let cache: Indexed[] | null = null;

/** Built once; the nav is static for the life of the page. */
function index(): Indexed[] {
  if (cache) return cache;
  cache = flattenAdminNav().map((item) => {
    const aliases = ALIASES[item.href] ?? [];
    return {
      href: item.href,
      label: item.label,
      description: item.description,
      haystack: normalise([item.label, item.description, ...aliases].join(" ")),
      aliases: aliases.map(normalise),
    };
  });
  return cache;
}

/** Only for tests that change the nav underneath us. */
export function resetScreenSearchCache(): void {
  cache = null;
}

function scoreOne(entry: Indexed, term: string): number {
  const label = normalise(entry.label);

  if (label === term) return 120;
  /*
    An exact alias outranks a label prefix on purpose. An alias is a decision
    somebody made — "people type this and mean that screen" — while a prefix is
    an accident of naming. Typing "dpr" should land on Project Reports, where a
    DPR is made, not on DPR Analytics, which merely starts with the letters.
  */
  if (entry.aliases.some((alias) => alias === term)) return 110;
  if (label.startsWith(term)) return 100;
  if (label.includes(term)) return 80;
  if (entry.aliases.some((alias) => alias.includes(term))) return 70;
  if (normalise(entry.description).includes(term)) return 40;
  return 0;
}

/**
 * Screens matching every word typed.
 *
 * Every word has to hit something, so "partner password" narrows rather than
 * widening — otherwise a two-word query returns more results than one word,
 * which is the opposite of what typing more is for.
 */
export function searchScreens(query: string, limit = 6): ScreenHit[] {
  const terms = normalise(query).split(" ").filter(Boolean);
  if (terms.length === 0) return [];

  const hits: ScreenHit[] = [];

  for (const entry of index()) {
    // The whole phrase, scored first: "partner payouts" should beat a screen
    // that merely contains both words apart.
    const phrase = scoreOne(entry, terms.join(" "));

    let total = phrase;
    if (!phrase) {
      let every = true;
      for (const term of terms) {
        const score = scoreOne(entry, term);
        if (!score) {
          every = false;
          break;
        }
        total += score;
      }
      if (!every) total = 0;
    }

    if (total > 0) hits.push({ href: entry.href, label: entry.label, description: entry.description, score: total });
  }

  return hits
    .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label))
    .slice(0, limit);
}
