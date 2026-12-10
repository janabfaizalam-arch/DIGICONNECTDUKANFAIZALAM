/**
 * The message the daily run sends, and the template that carries it.
 *
 * Written for a DC Partner, not a customer. The greeting the shop had been
 * using was a reply — "How may I help you today?" — which is the right thing
 * to say to somebody who has just written in and the wrong thing to arrive
 * unasked at nine in the morning. A partner already knows what the business
 * is; what is worth their attention is what they can file today and who to
 * reach when a case is stuck.
 *
 * No Namaste and no Salaam, on the owner's instruction: the partner list runs
 * across communities and a greeting that belongs to one of them does not sit
 * right coming from the company every morning.
 *
 * The services are the live categories in `agent_services`, not a guess:
 * Government IDs, Government Schemes, TAX, Driving Licence, Finance. The
 * version of this message the owner first drafted ended "...Services,
 * including:" with nothing after it.
 */

export const PARTNER_GREETING_TEMPLATE_NAME = "partner_daily_greeting";
export const PARTNER_GREETING_TEMPLATE_LANGUAGE = "en";
export const PARTNER_GREETING_TEMPLATE_CATEGORY = "MARKETING";

/**
 * `{{1}}` is the partner's own name.
 *
 * Every one of the 98 active partners has a `full_name`, so nobody receives a
 * blank — and the run refuses to send a message with an empty placeholder
 * rather than deliver "Hello  ".
 */
export const PARTNER_GREETING_TEMPLATE_BODY = `Hello {{1}}

*DigiConnect Dukaan* — RNOS India Pvt Ltd

Your DC Partner account is active. From your shop you can file:

• Aadhaar, PAN, Voter ID, Passport
• Ration Card, E-Shram, ABHA, Labour Card
• GST Registration and ITR
• Driving Licence, Police Verification, CIBIL Report

🌐 www.rnos.in
📩 support@rnos.in
📞 7007595931, 9305086491

Send us your customer's requirement and we will handle the filing.

*DigiConnect Dukaan — Your Digital Service Partner*`;

/**
 * The whole preset, in the shape the template form and Meta both want.
 *
 * Kept here rather than typed into the panel because a template cannot be
 * edited once Meta approves it, and deleting one blocks its name for thirty
 * days — so the text is reviewed in a diff before it is ever submitted.
 */
export const PARTNER_GREETING_TEMPLATE = {
  name: PARTNER_GREETING_TEMPLATE_NAME,
  language: PARTNER_GREETING_TEMPLATE_LANGUAGE,
  category: PARTNER_GREETING_TEMPLATE_CATEGORY,
  body: PARTNER_GREETING_TEMPLATE_BODY,
  // Meta reviews the template against a filled-in example, and refuses a
  // placeholder with nothing to show for it.
  bodyExamples: ["Ramesh"],
} as const;

/** The partner's name as the greeting should address them. */
export function partnerGreetingName(fullName: unknown): string {
  const full = String(fullName ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!full) return "";

  // First name only: "Hello Ramesh" reads like a person wrote it, where the
  // full legal name as recorded for KYC reads like a database did.
  const first = full.split(" ")[0];
  // A one- or two-letter fragment is an initial, not a name worth greeting.
  return first.length >= 3 ? first : full;
}
