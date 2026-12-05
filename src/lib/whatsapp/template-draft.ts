/**
 * Composing a WhatsApp template, before it is sent to Meta.
 *
 * Meta rejects a bad template with a numbered error and no hint about which
 * field it meant, and a rejected name cannot be reused for 30 days. So the
 * rules it enforces are checked here first, where the person composing can see
 * which field is wrong while they are still looking at it.
 *
 * Pure — no network. The API call lives in `template-admin.ts`.
 */

export const TEMPLATE_CATEGORIES = ["AUTHENTICATION", "UTILITY", "MARKETING"] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

export type TemplateDraft = {
  name: string;
  language: string;
  category: TemplateCategory;
  /** AUTHENTICATION only: how long the code is valid, shown in the footer. */
  codeExpirationMinutes?: number;
  /** UTILITY and MARKETING: the message, with {{1}} style placeholders. */
  body?: string;
  /** One sample value per placeholder — Meta refuses a variable with no example. */
  bodyExamples?: string[];
  footer?: string;
};

/** Meta's own rule: lowercase letters, digits and underscores. */
const NAME_PATTERN = /^[a-z0-9_]+$/;
const BODY_LIMIT = 1024;
const FOOTER_LIMIT = 60;

/** The {{n}} placeholders in a body, in the order they appear. */
export function extractPlaceholders(text: string): number[] {
  const out: number[] = [];
  for (const match of String(text ?? "").matchAll(/\{\{\s*(\d+)\s*\}\}/g)) {
    out.push(Number(match[1]));
  }
  return out;
}

export type DraftProblem = { field: string; message: string };

/**
 * Everything wrong with a draft, not just the first thing.
 *
 * Returning one error at a time turns composing a template into a guessing
 * game against a remote API, which is what this is here to stop.
 */
export function validateTemplateDraft(draft: TemplateDraft): DraftProblem[] {
  const problems: DraftProblem[] = [];
  const name = String(draft.name ?? "").trim();

  if (!name) {
    problems.push({ field: "name", message: "A template needs a name." });
  } else if (!NAME_PATTERN.test(name)) {
    problems.push({
      field: "name",
      message: "Only lowercase letters, numbers and underscores — Meta rejects anything else.",
    });
  } else if (name.length > 512) {
    problems.push({ field: "name", message: "Name is longer than Meta's 512 characters." });
  }

  if (!String(draft.language ?? "").trim()) {
    problems.push({ field: "language", message: "A template needs a language code, such as en or hi." });
  }

  if (!TEMPLATE_CATEGORIES.includes(draft.category)) {
    problems.push({ field: "category", message: "Category must be Authentication, Utility or Marketing." });
  }

  if (draft.category === "AUTHENTICATION") {
    // Meta writes the body of an authentication template itself, so there is
    // nothing to compose and anything typed would be silently dropped.
    if (String(draft.body ?? "").trim()) {
      problems.push({
        field: "body",
        message: "Meta writes the text of an authentication template. Leave the message empty.",
      });
    }
    const minutes = draft.codeExpirationMinutes;
    if (minutes !== undefined && (!Number.isInteger(minutes) || minutes < 1 || minutes > 90)) {
      problems.push({ field: "codeExpirationMinutes", message: "Code expiry must be between 1 and 90 minutes." });
    }
    return problems;
  }

  const body = String(draft.body ?? "").trim();
  if (!body) {
    problems.push({ field: "body", message: "A utility or marketing template needs a message." });
  } else if (body.length > BODY_LIMIT) {
    problems.push({ field: "body", message: `Message is over Meta's ${BODY_LIMIT} characters.` });
  }

  const placeholders = extractPlaceholders(body);
  const expected = placeholders.map((_, index) => index + 1);
  if (placeholders.length && placeholders.join(",") !== expected.join(",")) {
    problems.push({
      field: "body",
      message: `Placeholders must run {{1}}, {{2}}, … in order. Found ${placeholders.map((n) => `{{${n}}}`).join(" ")}.`,
    });
  }

  const examples = (draft.bodyExamples ?? []).map((value) => String(value ?? "").trim());
  if (placeholders.length && examples.filter(Boolean).length < placeholders.length) {
    problems.push({
      field: "bodyExamples",
      message: `Give a sample value for each placeholder — Meta rejects a variable with no example (${placeholders.length} needed).`,
    });
  }

  if (String(draft.footer ?? "").trim().length > FOOTER_LIMIT) {
    problems.push({ field: "footer", message: `Footer is over Meta's ${FOOTER_LIMIT} characters.` });
  }

  return problems;
}

type MetaComponent = Record<string, unknown>;

export type CreateTemplatePayload = {
  name: string;
  language: string;
  category: TemplateCategory;
  components: MetaComponent[];
};

/**
 * The draft as Meta's create endpoint wants it.
 *
 * An authentication template is almost entirely fixed: Meta owns the body
 * text, the security line and the button, and the only real choice is how long
 * the code lasts. Composing one by hand is how you end up with a template that
 * is approved but which `sendWhatsAppOtp` cannot fill, because the app sends
 * exactly one body parameter and one URL button.
 */
export function buildCreateTemplatePayload(draft: TemplateDraft): CreateTemplatePayload {
  const name = String(draft.name ?? "").trim();
  const language = String(draft.language ?? "").trim();

  if (draft.category === "AUTHENTICATION") {
    return {
      name,
      language,
      category: "AUTHENTICATION",
      components: [
        { type: "BODY", add_security_recommendation: true },
        { type: "FOOTER", code_expiration_minutes: draft.codeExpirationMinutes ?? 5 },
        { type: "BUTTONS", buttons: [{ type: "OTP", otp_type: "COPY_CODE" }] },
      ],
    };
  }

  const body = String(draft.body ?? "").trim();
  const placeholderCount = extractPlaceholders(body).length;
  const examples = (draft.bodyExamples ?? []).map((value) => String(value ?? "").trim()).slice(0, placeholderCount);

  const bodyComponent: MetaComponent = { type: "BODY", text: body };
  if (placeholderCount) {
    // Meta takes the examples as one row of values, nested in an array.
    bodyComponent.example = { body_text: [examples] };
  }

  const components: MetaComponent[] = [bodyComponent];
  const footer = String(draft.footer ?? "").trim();
  if (footer) components.push({ type: "FOOTER", text: footer });

  return { name, language, category: draft.category, components };
}
