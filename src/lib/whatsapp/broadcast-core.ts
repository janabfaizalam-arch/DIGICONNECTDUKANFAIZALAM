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
  const parsed = parseRecipientRows(raw);
  return {
    valid: parsed.rows.map((row) => row.local),
    invalid: parsed.invalid,
    duplicates: parsed.duplicates,
  };
}

/** One recipient, plus whatever was typed after their number on that line. */
export type RecipientRow = {
  /** Local 10-digit mobile. */
  local: string;
  /** Values after the number, in order. Column 1 is the first one. */
  columns: string[];
};

export type RecipientRowParse = {
  rows: RecipientRow[];
  invalid: string[];
  duplicates: number;
  /** The widest row — how many per-recipient values the list can supply. */
  columnCount: number;
};

/**
 * A pasted list that may carry a name beside each number.
 *
 * Two shapes have to work from the same box, because operators paste both:
 *
 *   9876543210, 9123456789          — a bare list, numbers all the way down
 *   9876543210, Ramesh Kumar        — a row: the number, then their details
 *
 * They are told apart per line rather than by a mode switch: a line is a row
 * when its first field is a mobile and at least one later field is not. A line
 * of nothing but mobiles is a list however it is separated, so a pasted
 * spreadsheet column cannot start reading the second number as the first
 * person's name — which silently dropped every other recipient.
 *
 * A number repeated keeps the first row's values — the same reason duplicates
 * collapse at all, which is that the person should be messaged once.
 */
export function parseRecipientRows(raw: string): RecipientRowParse {
  const rows: RecipientRow[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  let duplicates = 0;

  const add = (token: string, columns: string[]) => {
    if (!isValidLeadMobile(token)) {
      invalid.push(token.slice(0, 24));
      return;
    }
    const local = normalizeLeadMobile(token);
    if (seen.has(local)) {
      duplicates += 1;
      return;
    }
    seen.add(local);
    rows.push({ local, columns });
  };

  for (const line of String(raw ?? "").split(/[\n\r]+/)) {
    if (!line.trim()) continue;

    const fields = line
      .split(/[,;|\t]+/)
      .map((field) => field.trim())
      .filter(Boolean);

    const isRow =
      fields.length > 1 &&
      isValidLeadMobile(fields[0]) &&
      fields.slice(1).some((field) => !isValidLeadMobile(field));

    if (isRow) {
      add(fields[0], fields.slice(1));
      continue;
    }

    // Not a row — a bare list of numbers, however it was separated.
    for (const token of tokenize(line)) add(token, []);
  }

  return {
    rows,
    invalid,
    duplicates,
    columnCount: rows.reduce((widest, row) => Math.max(widest, row.columns.length), 0),
  };
}

/**
 * Where one template placeholder's value comes from.
 *
 * `fixed` is the same word for everybody — the sender's own shop name, a date,
 * an offer code. `column` takes it from each recipient's own row, which is what
 * makes the message theirs: `{{1}}` filled from column 1 greets 3,800 people by
 * their own name from one send.
 */
export type ParamSource =
  | { mode: "fixed"; value: string }
  | { mode: "column"; column: number };

export function fixedParam(value: string): ParamSource {
  return { mode: "fixed", value: String(value ?? "").trim() };
}

export type ParamResolution =
  | { ok: true; params: string[] }
  | { ok: false; missing: number[] };

/**
 * One recipient's values for the template.
 *
 * A blank is a refusal, not a default. A template reading "Namaste {{1}} ji"
 * with nothing for `{{1}}` does not fail — Meta delivers "Namaste  ji" to a
 * real person, and at 3,800 recipients the handful of rows with no name are
 * exactly the ones nobody would notice. So a row that cannot fill a placeholder
 * is reported back by placeholder number and left unsent, and the operator
 * decides whether to fix the row or drop it.
 */
export function resolveParams(row: RecipientRow, sources: ParamSource[]): ParamResolution {
  const params: string[] = [];
  const missing: number[] = [];

  sources.forEach((source, index) => {
    const value =
      source.mode === "fixed"
        ? String(source.value ?? "").trim()
        : String(row.columns[source.column - 1] ?? "").trim();

    if (!value) missing.push(index + 1);
    params.push(value);
  });

  return missing.length ? { ok: false, missing } : { ok: true, params };
}

/** A recipient that cannot be messaged because their row is short a value. */
export type IncompleteRecipient = {
  local: string;
  /** Placeholder numbers with nothing to put in them. */
  missing: number[];
};

/**
 * A spreadsheet, read as the recipient list.
 *
 * Only CSV, which both Excel and Google Sheets export (File → Download →
 * Comma-separated values). Reading .xlsx would mean a dependency to unzip and
 * parse Office XML, for a file the spreadsheet itself will convert in two
 * clicks. Copying cells straight out of a sheet also already works, because
 * the list reads tabs as column separators.
 */
export function rowsFromCsv(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => {
      // Quoted fields can hold the separator: "Kumar, Ramesh" is one cell.
      const cells = line.match(/("([^"]|"")*"|[^,]*)(,|$)/g) ?? [];
      return cells
        .map((cell) =>
          cell
            .replace(/,$/, "")
            .trim()
            .replace(/^"|"$/g, "")
            .replace(/""/g, '"')
            // A comma that survived the quotes has to go: the row format
            // separates columns on commas, so "Kumar, Ramesh" would be read
            // straight back as two columns and the greeting would say
            // "Hello Kumar".
            .replace(/,/g, " ")
            .replace(/\s+/g, " ")
            .trim(),
        )
        .filter(Boolean)
        .join(", ");
    })
    .filter((line) => line.trim().length > 0)
    .join("\n");
}

export type BroadcastPlan = {
  /** Numbers that will actually be queued. */
  recipients: string[];
  /** Each queued recipient with the values their own message will carry. */
  messages: Array<{ local: string; params: string[] }>;
  /** Opted out of this kind of message, so deliberately skipped. */
  skippedOptedOut: string[];
  /** Had no value for a placeholder, so not sent a half-filled message. */
  skippedIncomplete: IncompleteRecipient[];
  invalid: string[];
  duplicates: number;
  /** How many per-recipient values the pasted list supplies. */
  columnCount: number;
  /** What the operator is asked to confirm. */
  total: number;
};

/**
 * Who this broadcast will reach, and what each of them will be sent.
 *
 * Marketing and utility are kept apart because the consent that governs them
 * is different: somebody who opted out of offers has not opted out of being
 * told their document is ready. Opting out of service messages stops both.
 */
export function planBroadcast(input: {
  raw: string;
  /** Numbers with an opt-out covering this send, as local 10-digit strings. */
  optedOut: string[];
  /** One entry per template placeholder. Omitted means a template with none. */
  params?: ParamSource[];
}): BroadcastPlan {
  const parsed = parseRecipientRows(input.raw);
  const sources = input.params ?? [];
  const blocked = new Set(input.optedOut.map((value) => normalizeLeadMobile(value)));

  const recipients: string[] = [];
  const messages: Array<{ local: string; params: string[] }> = [];
  const skippedOptedOut: string[] = [];
  const skippedIncomplete: IncompleteRecipient[] = [];

  for (const row of parsed.rows) {
    if (blocked.has(row.local)) {
      skippedOptedOut.push(row.local);
      continue;
    }

    const resolved = resolveParams(row, sources);
    if (!resolved.ok) {
      skippedIncomplete.push({ local: row.local, missing: resolved.missing });
      continue;
    }

    recipients.push(row.local);
    messages.push({ local: row.local, params: resolved.params });
  }

  return {
    recipients,
    messages,
    skippedOptedOut,
    skippedIncomplete,
    invalid: parsed.invalid,
    duplicates: parsed.duplicates,
    columnCount: parsed.columnCount,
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
