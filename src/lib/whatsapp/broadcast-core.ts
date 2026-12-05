import { isValidLeadMobile, normalizeLeadMobile } from "@/lib/crm/leads-core";

/**
 * Planning a broadcast before a single message is sent.
 *
 * A broadcast is the one WhatsApp action that cannot be taken back: a thousand
 * messages leave, each one billed, each one landing on a real phone. So the
 * numbers are parsed, de-duplicated and checked against opt-outs *before*
 * anything is queued, and the person sending sees exactly who will and will
 * not receive it.
 *
 * Pure — the same functions run in the form as the operator types and on the
 * server before the send, so the preview cannot disagree with what happens.
 */

export type RecipientParse = {
  /** Valid Indian mobiles, de-duplicated, in the order first seen. */
  valid: string[];
  /** Entries that are not a mobile number, as typed, for showing back. */
  invalid: string[];
  /** How many duplicates were collapsed. */
  duplicates: number;
};

/**
 * Numbers out of pasted text.
 *
 * Operators paste from a spreadsheet, a WhatsApp message or a typed list, so
 * the separator is whatever it is: commas, newlines, semicolons, spaces.
 *
 * Spaces are the awkward one, because they are both a separator between
 * numbers and part of how a number is written — WhatsApp itself shows
 * "+91 98765 43210". So the text is cut on the unambiguous separators first,
 * and a chunk is only split on whitespace when its digits cannot be one
 * number. `+91 98765 43210` stays one number; `9876543210 9123456789` becomes
 * two.
 */
function tokenize(raw: string): string[] {
  const chunks = String(raw ?? "")
    .split(/[\n\r,;|]+/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);

  const tokens: string[] = [];
  for (const chunk of chunks) {
    const digits = chunk.replace(/\D/g, "");
    // 10 bare digits, 11 with a leading 0, 12 with the country code.
    if (digits.length >= 10 && digits.length <= 12) tokens.push(chunk);
    else tokens.push(...chunk.split(/\s+/).filter(Boolean));
  }
  return tokens;
}

export function parseRecipients(raw: string): RecipientParse {
  const valid: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  let duplicates = 0;

  for (const token of tokenize(raw)) {
    if (!isValidLeadMobile(token)) {
      invalid.push(token.slice(0, 24));
      continue;
    }
    const local = normalizeLeadMobile(token);
    if (seen.has(local)) {
      duplicates += 1;
      continue;
    }
    seen.add(local);
    valid.push(local);
  }

  return { valid, invalid, duplicates };
}

export type BroadcastPlan = {
  /** Numbers that will actually be queued. */
  recipients: string[];
  /** Opted out of this kind of message, so deliberately skipped. */
  skippedOptedOut: string[];
  invalid: string[];
  duplicates: number;
  /** What the operator is asked to confirm. */
  total: number;
};

/**
 * Who this broadcast will reach.
 *
 * Marketing and utility are kept apart because the consent that governs them
 * is different: somebody who opted out of offers has not opted out of being
 * told their document is ready. Opting out of service messages stops both.
 */
export function planBroadcast(input: {
  raw: string;
  /** Numbers with an opt-out covering this send, as local 10-digit strings. */
  optedOut: string[];
}): BroadcastPlan {
  const parsed = parseRecipients(input.raw);
  const blocked = new Set(input.optedOut.map((value) => normalizeLeadMobile(value)));

  const recipients: string[] = [];
  const skippedOptedOut: string[] = [];

  for (const local of parsed.valid) {
    if (blocked.has(local)) skippedOptedOut.push(local);
    else recipients.push(local);
  }

  return {
    recipients,
    skippedOptedOut,
    invalid: parsed.invalid,
    duplicates: parsed.duplicates,
    total: recipients.length,
  };
}

/**
 * The idempotency key parts for one recipient of one broadcast.
 *
 * The outbox de-duplicates on this, so pressing send twice — or a retried
 * request — queues each person once. The broadcast id is what makes a second,
 * deliberate send to the same list a different event.
 */
export function broadcastEventKeyParts(broadcastId: string, phoneLocal: string): string[] {
  return ["broadcast", String(broadcastId ?? "").trim(), normalizeLeadMobile(phoneLocal)];
}

export const BROADCAST_PURPOSE = {
  marketing: "broadcast_marketing",
  utility: "broadcast_utility",
} as const;

export type BroadcastKind = keyof typeof BROADCAST_PURPOSE;

/** A template's category decides which consent governs the send. */
export function kindForCategory(category: string): BroadcastKind {
  return String(category ?? "").toUpperCase() === "MARKETING" ? "marketing" : "utility";
}

/** The consent scope to check for a kind of broadcast. */
export function consentScopesFor(kind: BroadcastKind): string[] {
  // Opting out of service messages stops everything; opting out of marketing
  // stops only marketing.
  return kind === "marketing" ? ["marketing", "service"] : ["service"];
}
