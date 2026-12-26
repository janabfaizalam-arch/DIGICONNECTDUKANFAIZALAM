/**
 * WhatsApp's own text formatting, read the way WhatsApp reads it.
 *
 * The bot sends `*CM KAMAL योजना*` and `_DigiConnect Dukan एक निजी सेवा केंद्र
 * है_`, because that is bold and italic in WhatsApp. The customer sees it as
 * bold and italic. The panel was showing the asterisks and underscores, so
 * the operator and the customer were looking at two different messages — and
 * a link the customer could tap was, here, a line of grey text.
 *
 * The rules below are WhatsApp's, not Markdown's:
 *
 *   *bold*  _italic_  ~strikethrough~  ```monospace```
 *
 * A marker only counts when it has a non-space character just inside it, so
 * `2 * 3 = 6` and `snake_case_name` are left alone — which is the whole
 * reason this is a parser and not four regular expressions.
 *
 * Nesting works (`*bold with _italic_ inside*`), monospace does not nest
 * because WhatsApp treats its contents as literal.
 *
 * Kept free of JSX so it can be tested in this repository's node
 * environment, which has no DOM.
 */

export type RichToken =
  | { type: "text"; value: string }
  // One member per marker rather than a union of three in one: a renderer
  // switching on `type` cannot narrow `"bold" | "italic" | "strike"` down to
  // a single case, so the shared member made every branch a type error.
  | { type: "bold"; children: RichToken[] }
  | { type: "italic"; children: RichToken[] }
  | { type: "strike"; children: RichToken[] }
  | { type: "mono"; value: string }
  | { type: "link"; href: string; value: string };

const MARKERS = {
  "*": "bold",
  _: "italic",
  "~": "strike",
} as const;

type Marker = keyof typeof MARKERS;

const isSpace = (ch: string | undefined) => ch === undefined || /\s/.test(ch);

/**
 * A letter or a digit, in any script.
 *
 * This is the rule that keeps `login_otp` and `signup_otp` out of italics:
 * WhatsApp opens a run only at a word boundary, so a marker with a letter
 * pressed against its outside is just a character in a name. `\w` would not
 * do, because it is ASCII only and half of what this panel sends is
 * Devanagari.
 */
const isWordChar = (ch: string | undefined) => ch !== undefined && /[\p{L}\p{N}]/u.test(ch);

/**
 * Where a run of formatted text ends, or -1.
 *
 * Scans for the next matching marker that has a non-space character before
 * it and no letter or digit after it. The opening marker has already been
 * checked the other way round, so `* not bold *` closes nothing and
 * `signup_otp` never opens.
 */
function findClose(input: string, marker: Marker, from: number): number {
  for (let i = from; i < input.length; i += 1) {
    if (input[i] !== marker) continue;
    if (!isSpace(input[i - 1]) && !isWordChar(input[i + 1])) return i;
  }
  return -1;
}

/**
 * Links, as WhatsApp detects them.
 *
 * `http(s)://…`, `www.…`, and a bare `name.tld/…`. Trailing punctuation is
 * left out of the link: a sentence that ends "…dekhein https://x.in." should
 * not put the full stop inside the href.
 */
const LINK = /\b((?:https?:\/\/|www\.)[^\s<]+|[a-z0-9][-a-z0-9]*\.(?:in|com|org|net|gov|co\.in)(?:\/[^\s<]*)?)/gi;
const TRAILING = /[.,;:!?)\]}"'…]+$/;

function hrefFor(raw: string): string {
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
}

/** Plain text split into text and link tokens. */
function linkify(value: string): RichToken[] {
  const out: RichToken[] = [];
  let last = 0;

  for (const match of value.matchAll(LINK)) {
    const start = match.index ?? 0;
    let found = match[0];

    const trimmed = found.replace(TRAILING, "");
    // A bare word like "etc." is not a link once its full stop is removed.
    if (!trimmed.includes(".")) continue;
    found = trimmed;

    if (start > last) out.push({ type: "text", value: value.slice(last, start) });
    out.push({ type: "link", href: hrefFor(found), value: found });
    last = start + found.length;
  }

  if (last < value.length) out.push({ type: "text", value: value.slice(last) });
  return out;
}

function pushText(out: RichToken[], value: string) {
  if (value) out.push(...linkify(value));
}

export function parseWhatsAppText(input: string): RichToken[] {
  const source = String(input ?? "");
  const out: RichToken[] = [];
  let buffer = "";
  let i = 0;

  while (i < source.length) {
    const ch = source[i];

    // ```monospace``` — contents are literal, so no recursion and no links.
    if (ch === "`" && source.startsWith("```", i)) {
      const close = source.indexOf("```", i + 3);
      if (close !== -1) {
        pushText(out, buffer);
        buffer = "";
        out.push({ type: "mono", value: source.slice(i + 3, close) });
        i = close + 3;
        continue;
      }
    }

    if (ch in MARKERS && !isSpace(source[i + 1]) && source[i + 1] !== undefined && !isWordChar(source[i - 1])) {
      const marker = ch as Marker;
      const close = findClose(source, marker, i + 1);
      if (close !== -1) {
        pushText(out, buffer);
        buffer = "";
        out.push({ type: MARKERS[marker], children: parseWhatsAppText(source.slice(i + 1, close)) });
        i = close + 1;
        continue;
      }
    }

    buffer += ch;
    i += 1;
  }

  pushText(out, buffer);
  return out;
}

/** The text with its markers removed, for a preview line or a notification. */
export function plainWhatsAppText(input: string): string {
  const flatten = (tokens: RichToken[]): string =>
    tokens
      .map((token) => {
        if (token.type === "text" || token.type === "link") return token.value;
        if (token.type === "mono") return token.value;
        return flatten(token.children);
      })
      .join("");

  return flatten(parseWhatsAppText(input));
}
