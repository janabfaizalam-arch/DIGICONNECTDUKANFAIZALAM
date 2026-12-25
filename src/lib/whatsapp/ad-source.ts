/**
 * Which Meta ad a WhatsApp chat came from.
 *
 * When a customer taps a Click-to-WhatsApp ad, Meta attaches a `referral`
 * object to their first message (see `MetaAdReferral` in meta-cloud.ts).
 * The inbox stores it on the message (`raw_metadata.ad_referral`) and on the
 * conversation (`metadata.ad_source`). This module turns that stored object
 * into something the admin can read. It is shared by server and client code,
 * so it must stay free of server-only imports.
 */

/**
 * Names of our own ads, by Meta ad ID. Meta's webhook sends only the ad ID
 * and the ad's headline, not the name given in Ads Manager, so known ads are
 * named here. An ad that is not listed still shows, under its headline or ID.
 */
export const KNOWN_META_ADS: Record<string, string> = {
  "120253546545790116": "35+ Digital Services (Image Ad)",
  "120253545919010116": "FREE QR Software (Video Ad)",
  "120253545919040116": "FREE QR Software (Video Ad - Copy)",
  "120253617477070116": "Mahoba Local (Image Ad)",
  "120253870547880116": "ITR ₹75 (Poster, 3 sizes)",
};

export type AdSource = {
  adId: string | null;
  /** Readable name: known ad name, else the ad headline, else the ad ID. */
  adName: string;
  headline: string | null;
  body: string | null;
  sourceUrl: string | null;
  sourceType: string | null;
  mediaType: string | null;
};

function str(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const s = String(value).trim();
  return s ? s : null;
}

/**
 * Reads a stored referral (camelCase, as written by the webhook parser) or a
 * raw Meta referral (snake_case). Returns null when the value is not one.
 */
export function readAdSource(value: unknown): AdSource | null {
  if (!value || typeof value !== "object") return null;
  const r = value as Record<string, unknown>;
  const adId = str(r.sourceId ?? r.source_id);
  const headline = str(r.headline);
  const body = str(r.body);
  const sourceUrl = str(r.sourceUrl ?? r.source_url);
  if (!adId && !headline && !body && !sourceUrl) return null;

  const known = adId ? KNOWN_META_ADS[adId] : undefined;
  const adName = known ?? headline?.slice(0, 80) ?? (adId ? `Ad ${adId}` : "Meta Ad");

  return {
    adId,
    adName,
    headline,
    body,
    sourceUrl: sourceUrl && /^https:\/\//i.test(sourceUrl) ? sourceUrl : null,
    sourceType: str(r.sourceType ?? r.source_type),
    mediaType: str(r.mediaType ?? r.media_type),
  };
}
