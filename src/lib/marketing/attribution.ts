/**
 * Where a visitor came from, for our own records.
 *
 * Every partner application used to arrive with `referral_source` empty, so
 * nobody could say whether a signup came from a Meta ad, the WhatsApp bot or
 * a Google search — and the ads were being judged blind. The campaign tags on
 * the landing URL (utm_*) and Meta's click id (fbclid) answer that.
 *
 * They are kept in sessionStorage only: first-party, gone when the tab
 * closes, never a cookie. The label saved with an application holds campaign
 * names, nothing about the person. The click id is passed to Meta only by the
 * Conversions API, which runs only with marketing consent.
 */

export const ATTRIBUTION_STORAGE_KEY = "dc_attribution";

export type Attribution = {
  source: string | null;
  medium: string | null;
  campaign: string | null;
  content: string | null;
  fbclid: string | null;
  /** When the tagged landing happened (ms since epoch). */
  ts: number;
};

const MAX_PART = 60;
const MAX_LABEL = 120;

/** Campaign tags are free text from a URL: keep them short and printable. */
function clean(value: string | null | undefined, max = MAX_PART): string | null {
  if (!value) return null;
  const text = value
    .replace(/[^\p{L}\p{N} _.:+\-|/]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
  return text || null;
}

/** The tags on a landing URL's query string, or null when it carries none. */
export function parseAttribution(search: string, now = Date.now()): Attribution | null {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const source = clean(params.get("utm_source"));
  const medium = clean(params.get("utm_medium"));
  const campaign = clean(params.get("utm_campaign"));
  const content = clean(params.get("utm_content"));
  // Meta's click ids are URL-safe tokens; anything else is not one.
  const rawClick = params.get("fbclid");
  const fbclid = rawClick && /^[\w-]{10,500}$/.test(rawClick) ? rawClick : null;

  if (!source && !medium && !campaign && !content && !fbclid) return null;
  return {
    // A Meta click with no tags is still a Meta click.
    source: source ?? (fbclid ? "facebook" : null),
    medium: medium ?? (fbclid ? "paid" : null),
    campaign,
    content,
    fbclid,
    ts: now,
  };
}

/**
 * The short label stored in `agency_partner_applications.referral_source`,
 * e.g. "facebook / paid / dc_partner_signup". Admins see it as "via …".
 */
export function describeAttribution(attribution: Attribution | null | undefined): string | null {
  if (!attribution) return null;
  const parts = [attribution.source, attribution.medium, attribution.campaign].filter(
    (part): part is string => Boolean(part),
  );
  if (parts.length === 0) return null;
  return parts.join(" / ").slice(0, MAX_LABEL);
}

/**
 * Meta's `fbc` value, built from the click id the way the Pixel builds its
 * `_fbc` cookie: fb.<subdomain index>.<creation time ms>.<fbclid>.
 */
export function fbcFromAttribution(attribution: Attribution | null | undefined): string | null {
  if (!attribution?.fbclid) return null;
  return `fb.1.${attribution.ts}.${attribution.fbclid}`;
}

/** Parses what `rememberAttribution` stored; anything malformed is ignored. */
export function parseStoredAttribution(raw: string | null): Attribution | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<Attribution>;
    if (typeof value !== "object" || value === null || typeof value.ts !== "number") return null;
    const text = (v: unknown) => (typeof v === "string" ? clean(v) : null);
    const fbclid = typeof value.fbclid === "string" && /^[\w-]{10,500}$/.test(value.fbclid) ? value.fbclid : null;
    return {
      source: text(value.source),
      medium: text(value.medium),
      campaign: text(value.campaign),
      content: text(value.content),
      fbclid,
      ts: value.ts,
    };
  } catch {
    return null;
  }
}

/* ── Browser ─────────────────────────────────────────────────────────────── */

/** Keeps the tags of a tagged landing for the rest of the tab's session (last touch wins). */
export function rememberAttribution(search: string = typeof window === "undefined" ? "" : window.location.search) {
  if (typeof window === "undefined") return;
  const found = parseAttribution(search);
  if (!found) return;
  try {
    window.sessionStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(found));
  } catch {
    // Storage can be off (private mode, quota). Attribution is best effort.
  }
}

/** The tags this tab arrived with, from the current URL first, then the session. */
export function readAttribution(): Attribution | null {
  if (typeof window === "undefined") return null;
  const fromUrl = parseAttribution(window.location.search);
  if (fromUrl) return fromUrl;
  try {
    return parseStoredAttribution(window.sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY));
  } catch {
    return null;
  }
}
