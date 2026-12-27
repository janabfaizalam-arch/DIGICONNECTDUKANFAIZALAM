/**
 * A number a phone will actually ring.
 *
 * The call button was built as `tel:+${digits}` straight off the stored
 * number, and `whatsapp_conversations.phone_number` holds a bare ten-digit
 * mobile on most rows. So it produced `tel:+9000000042` — a plus sign, then
 * a number with no country code — and the dialer opened with exactly that
 * and would not connect. The owner's words: "call pe click karte to phone
 * mein khuljata aur plus lagke aata to call bhi nai lagrahi."
 *
 * The plus was right; the country code was missing.
 *
 * Every number in this file and its tests is invented. A customer's real
 * number belongs in the database, not in a comment that lives for ever in
 * git history — including written with spaces, which is how one slipped
 * past a first pass here.
 */

/** India, because this shop's customers are in India. */
const DEFAULT_COUNTRY_CODE = "91";

/**
 * An E.164 number for a `tel:` link, or null when there is nothing to dial.
 *
 * Returns null rather than guessing at something too short to be a phone
 * number, so the button can be hidden instead of opening the dialer on
 * rubbish.
 */
export function toDialable(value: unknown, countryCode = DEFAULT_COUNTRY_CODE): string | null {
  let digits = String(value ?? "").replace(/\D/g, "");
  if (!digits) return null;

  // A number written the way it is dialled inside India: 0 then ten digits.
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);

  // Already international, with or without the 00 prefix.
  if (digits.length > 12 && digits.startsWith("00")) digits = digits.slice(2);

  if (digits.length === 10) digits = `${countryCode}${digits}`;

  // Shorter than a full national number: nothing worth dialling.
  if (digits.length < 10) return null;

  return `+${digits}`;
}

/**
 * The same number, spaced for reading.
 *
 * `+91 90000 00042` rather than `+919000000042`, which nobody can check
 * against the one written on a form.
 */
export function formatDialable(value: unknown, countryCode = DEFAULT_COUNTRY_CODE): string {
  const dialable = toDialable(value, countryCode);
  if (!dialable) return String(value ?? "");

  const digits = dialable.slice(1);
  if (digits.length === 12 && digits.startsWith(countryCode)) {
    const local = digits.slice(2);
    return `+${countryCode} ${local.slice(0, 5)} ${local.slice(5)}`;
  }
  return dialable;
}
