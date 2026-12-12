/**
 * Guardrails for the AI part of the WhatsApp bot. Pure: no I/O.
 *
 * Two directions:
 * - In: identity numbers, phone numbers and emails a customer types are
 *   masked before the text goes to Gemini. The model never needs them to
 *   answer "which documents do I need", and they should not leave our systems.
 * - Out: a model reply is sent only if it passes every check here. A reply
 *   that fails is not "fixed" — the bot hands the chat to a person instead.
 */

const AADHAAR = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g;
const PAN = /\b[A-Za-z]{5}\d{4}[A-Za-z]\b/g;
const PHONE = /(?:\+?91[\s-]?)?\b[6-9]\d{9}\b/g;
const EMAIL = /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g;
const LONG_NUMBER = /\b\d{6,}\b/g;

export function redactPii(text: string): string {
  return String(text ?? "")
    .replace(EMAIL, "[email]")
    .replace(AADHAAR, "[id-number]")
    .replace(PAN, "[pan]")
    .replace(PHONE, "[phone]")
    .replace(LONG_NUMBER, "[number]");
}

export type GuardrailFlag =
  | "empty"
  | "too_long"
  | "unknown_price"
  | "foreign_link"
  | "asks_secret"
  | "asks_identity_number"
  | "promises_outcome"
  | "off_topic_advice";

/** Rupee amounts in a text, as integers: "₹1,499", "Rs. 99", "500 rupees". */
export function extractRupeeAmounts(text: string): number[] {
  const out: number[] = [];
  const re = /(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d+)?)|([\d,]+(?:\.\d+)?)\s*(?:rupees|rupaye|rupaiye|\/-)/gi;
  for (const m of String(text ?? "").matchAll(re)) {
    const raw = (m[1] ?? m[2] ?? "").replace(/,/g, "");
    const value = Math.round(Number(raw));
    if (Number.isFinite(value) && value > 0) out.push(value);
  }
  return out;
}

export function checkAiReply(
  reply: string,
  context: { allowedAmounts: number[]; allowedHosts: string[]; maxLength?: number },
): GuardrailFlag[] {
  const flags: GuardrailFlag[] = [];
  const text = String(reply ?? "").trim();
  if (!text) return ["empty"];
  if (text.length > (context.maxLength ?? 900)) flags.push("too_long");

  const allowed = new Set(context.allowedAmounts.map((n) => Math.round(n)));
  if (extractRupeeAmounts(text).some((n) => !allowed.has(n))) flags.push("unknown_price");

  const hosts = new Set(context.allowedHosts.map((h) => h.toLowerCase().replace(/^www\./, "")));
  for (const m of text.matchAll(/\b(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:\/[^\s]*)?/gi)) {
    const host = m[1].toLowerCase().replace(/^www\./, "");
    // "e.g." or "Rs.99" are not links; only flag things that look like domains we would link.
    if (/\.(com|in|org|net|co|io|app|me|info|link|ly|xyz|gov\.in|nic\.in)$/.test(host) && !hosts.has(host)) {
      flags.push("foreign_link");
      break;
    }
  }

  if (/\b(otp|password|passcode|pin|cvv|upi pin|atm pin|net ?banking)\b/i.test(text)) flags.push("asks_secret");
  // The number itself, not the document: "Aadhaar ki copy upload karein" is a fine answer.
  const ID = "((aadhaar|aadhar|pan)\\s*(card\\s*)?(number|no\\.?|nambar)|bank account( number)?|account number|ifsc( code)?)";
  const ASK = "(send|share|bhej(o|ein|iye|en|de|dein)?|type|likh(o|ein|iye)?|batao|bataiye|dijiye|de do|dein)";
  if (
    new RegExp(`\\b${ASK}\\b[^.?!]{0,40}\\b${ID}\\b`, "i").test(text) ||
    new RegExp(`\\b${ID}\\b[^.?!]{0,30}\\b${ASK}\\b`, "i").test(text)
  ) {
    flags.push("asks_identity_number");
  }
  if (/\b(guarantee(d)?|100\s*%|pakka|confirm(ed)? approval|definitely (approved|get)|zaroor milega)\b/i.test(text)) {
    flags.push("promises_outcome");
  }
  if (/\b(invest(ment)? advice|stock tip|you should invest|legal advice|court mein|file a case|medical advice)\b/i.test(text)) {
    flags.push("off_topic_advice");
  }
  return flags;
}

/** Below this the AI answer is not trusted and a person takes over. */
export const AI_MIN_CONFIDENCE = 0.6;
