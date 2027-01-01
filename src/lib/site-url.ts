/**
 * Where this site lives.
 *
 * Two different fallbacks were hardcoded in two different files —
 * `digiconnectdukan.com` in one and `www.rnos.in` in another — so a QR code
 * and an email could point at different domains for the same shop. One
 * answer, and it is the domain customers actually type.
 */
export function getSiteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://www.rnos.in").replace(/\/$/, "");
}

/**
 * The one URL search engines should index: canonical tags, sitemap, robots,
 * Open Graph and JSON-LD.
 *
 * Deliberately not read from `NEXT_PUBLIC_SITE_URL`. Production had that set to
 * the apex `https://rnos.in`, which Vercel redirects to `www`, so every
 * canonical pointed at a redirect. Google then ignored it and indexed the
 * `*.vercel.app` copy instead. Change this only together with the primary
 * domain in Vercel's domain settings.
 */
export const CANONICAL_SITE_URL = "https://www.rnos.in";
