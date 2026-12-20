/**
 * DC Partner signup application — shape, validation and lifecycle, with no
 * I/O so it can be tested directly.
 *
 * An application is not a partner. Nothing here grants access: approving a row
 * is what provisions the auth user and the `agency_partners` record, and until
 * that happens the applicant cannot log in, sell, or earn. Keeping that
 * boundary explicit is the point of the separate table.
 */

import type { DigiPartnerType } from "@/lib/ap/partner-type";

export const PARTNER_APPLICATION_STATUSES = [
  "pending",
  "under_review",
  "approved",
  "rejected",
] as const;

export type PartnerApplicationStatus = (typeof PARTNER_APPLICATION_STATUSES)[number];

export function isPartnerApplicationStatus(value: unknown): value is PartnerApplicationStatus {
  return typeof value === "string" && (PARTNER_APPLICATION_STATUSES as readonly string[]).includes(value);
}

/**
 * Where a review can go next.
 *
 * `approved` is terminal because approving provisions a live partner account —
 * re-approving would try to provision a second one, and "un-approving" would
 * leave a working login behind a rejected application. `rejected` is terminal
 * so a decision cannot be quietly reversed; the applicant re-applies instead.
 */
const ALLOWED_TRANSITIONS: Record<PartnerApplicationStatus, PartnerApplicationStatus[]> = {
  pending: ["under_review", "approved", "rejected"],
  under_review: ["approved", "rejected"],
  approved: [],
  rejected: [],
};

export function allowedApplicationTransitions(from: PartnerApplicationStatus): PartnerApplicationStatus[] {
  return ALLOWED_TRANSITIONS[from] ?? [];
}

export function canTransitionApplication(
  from: PartnerApplicationStatus,
  to: PartnerApplicationStatus,
): boolean {
  return allowedApplicationTransitions(from).includes(to);
}

/** Statuses that still occupy the "one open application per mobile" slot. */
export function isOpenApplicationStatus(status: PartnerApplicationStatus): boolean {
  return status === "pending" || status === "under_review";
}

export const PARTNER_APPLICATION_STATUS_LABELS: Record<PartnerApplicationStatus, string> = {
  pending: "Pending review",
  under_review: "Under review",
  approved: "Approved",
  rejected: "Not approved",
};

export type PartnerApplicationInput = {
  fullName: string;
  businessName: string | null;
  partnerType: DigiPartnerType;
  mobile: string;
  whatsapp: string | null;
  /**
   * Optional, and not a credential.
   *
   * The form used to demand this and promise it would be the partner login.
   * The login is a username; see provisionPartnerAccount. A shop owner with a
   * WhatsApp number and no working email was being turned away at the first
   * screen for a field nothing depended on.
   */
  email: string | null;
  address: string | null;
  state: string | null;
  district: string | null;
  pin: string | null;
  aadhaarNumber: string | null;
  panNumber: string | null;
  gstin: string | null;
  referralSource: string | null;
  about: string | null;
  /**
   * The password the applicant chose. Never stored in the application row:
   * it goes straight to their (not yet usable) Supabase Auth user, which only
   * becomes a login when an admin approves the application.
   */
  password: string;
};

export type ValidationResult =
  | { ok: true; value: PartnerApplicationInput }
  | { ok: false; error: string; field: string };

function trimmedOrNull(value: unknown): string | null {
  const s = String(value ?? "").trim();
  return s.length ? s : null;
}

/** Indian mobile numbers are stored as the last 10 digits everywhere else. */
export function normalizeMobile(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "").slice(-10);
}

export function isValidMobile(value: string): boolean {
  return /^[6-9]\d{9}$/.test(value);
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function isValidPan(value: string): boolean {
  return /^[A-Z]{5}\d{4}[A-Z]$/.test(value);
}

/**
 * A tracking code the applicant can quote to check progress.
 *
 * Deliberately unguessable rather than sequential: the status lookup takes
 * this code alone, so a predictable one would let anyone enumerate other
 * people's applications.
 */
export function generateTrackingCode(randomBytes: () => string = defaultRandom): string {
  return `DPA-${randomBytes().toUpperCase()}`;
}

function defaultRandom(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Validate and normalise a public signup submission.
 *
 * Everything optional here is genuinely optional — an applicant filling this
 * on a phone should not be blocked on a GSTIN they may not have. Only what an
 * admin needs to contact and identify them is required.
 */
export function validatePartnerApplication(raw: unknown): ValidationResult {
  const body = (raw ?? {}) as Record<string, unknown>;

  const fullName = String(body.fullName ?? "").trim();
  if (fullName.length < 3) {
    return { ok: false, error: "Enter your full name.", field: "fullName" };
  }
  if (fullName.length > 120) {
    return { ok: false, error: "Name must be 120 characters or fewer.", field: "fullName" };
  }

  const mobile = normalizeMobile(body.mobile);
  if (!isValidMobile(mobile)) {
    return { ok: false, error: "Enter a valid 10-digit mobile number.", field: "mobile" };
  }

  const emailRaw = trimmedOrNull(body.email);
  const email = emailRaw ? emailRaw.toLowerCase() : null;
  // Required: it is where the partner's password reset link is sent.
  if (!email || !isValidEmail(email)) {
    return { ok: false, error: "Enter a valid email address (Gmail).", field: "email" };
  }

  // There is one kind of partner now: the DC Partner (stored as business_partner).
  const partnerType: DigiPartnerType = "business_partner";

  const businessName = trimmedOrNull(body.businessName);
  if (!businessName) {
    return { ok: false, error: "Enter your shop name.", field: "businessName" };
  }
  if (businessName.length > 160) {
    return { ok: false, error: "Shop name must be 160 characters or fewer.", field: "businessName" };
  }

  const whatsappRaw = trimmedOrNull(body.whatsapp);
  const whatsapp = whatsappRaw ? normalizeMobile(whatsappRaw) : null;
  if (whatsapp && !isValidMobile(whatsapp)) {
    return { ok: false, error: "Enter a valid 10-digit WhatsApp number.", field: "whatsapp" };
  }

  const pinRaw = trimmedOrNull(body.pin);
  const pin = pinRaw ? pinRaw.replace(/\D/g, "").slice(0, 6) : null;
  if (!pin || pin.length !== 6) {
    return { ok: false, error: "Enter your 6-digit PIN code.", field: "pin" };
  }

  const password = String(body.password ?? "");
  if (password.length < 8) {
    return { ok: false, error: "Password must be at least 8 characters.", field: "password" };
  }
  if (password.length > 72) {
    return { ok: false, error: "Password must be 72 characters or fewer.", field: "password" };
  }

  const aadhaarRaw = trimmedOrNull(body.aadhaarNumber);
  const aadhaarNumber = aadhaarRaw ? aadhaarRaw.replace(/\D/g, "").slice(0, 12) : null;
  if (aadhaarNumber && aadhaarNumber.length !== 12) {
    return { ok: false, error: "Aadhaar number must be 12 digits.", field: "aadhaarNumber" };
  }

  const panRaw = trimmedOrNull(body.panNumber);
  const panNumber = panRaw ? panRaw.toUpperCase() : null;
  if (panNumber && !isValidPan(panNumber)) {
    return { ok: false, error: "Enter a valid PAN, e.g. ABCDE1234F.", field: "panNumber" };
  }

  const about = trimmedOrNull(body.about);
  if (about && about.length > 1000) {
    return { ok: false, error: "Keep the description under 1000 characters.", field: "about" };
  }

  return {
    ok: true,
    value: {
      fullName,
      businessName,
      partnerType,
      mobile,
      whatsapp,
      email,
      address: trimmedOrNull(body.address),
      state: trimmedOrNull(body.state),
      district: trimmedOrNull(body.district),
      pin,
      aadhaarNumber,
      panNumber,
      gstin: trimmedOrNull(body.gstin)?.toUpperCase() ?? null,
      // Where they came from, e.g. "facebook / paid / dc_partner_signup" (see
      // lib/marketing/attribution.ts). Free text from the browser: capped.
      referralSource: trimmedOrNull(body.referralSource)?.slice(0, 120) ?? null,
      about,
      password,
    },
  };
}

/** Map a validated application onto the table's column names. */
export function toApplicationRow(
  input: PartnerApplicationInput,
  trackingCode: string,
): Record<string, unknown> {
  return {
    full_name: input.fullName,
    business_name: input.businessName,
    partner_type: input.partnerType,
    mobile: input.mobile,
    whatsapp: input.whatsapp,
    email: input.email,
    address: input.address,
    state: input.state,
    district: input.district,
    pin: input.pin,
    aadhaar_number: input.aadhaarNumber,
    pan_number: input.panNumber,
    gstin: input.gstin,
    referral_source: input.referralSource,
    about: input.about,
    status: "pending",
    tracking_code: trackingCode,
  };
}

/**
 * The character classes Supabase is configured to require.
 *
 * Each ambiguous character is left out on purpose: the admin reads this down
 * a phone line, and `I`/`l`/`1` and `O`/`0` are the pairs that get written
 * down wrong. The symbols are the ones with an unmistakable spoken name.
 */
const PASSWORD_CLASSES = [
  "abcdefghijkmnopqrstuvwxyz",
  "ABCDEFGHJKLMNPQRSTUVWXYZ",
  "23456789",
  "!@#$%*+=?",
] as const;

const PASSWORD_LENGTH = 12;

/** An index into `max` with no modulo bias. */
function randomIndex(max: number): number {
  // 256 % max of the byte values would otherwise map to a low index twice.
  const limit = Math.floor(256 / max) * max;
  const byte = new Uint8Array(1);
  for (;;) {
    crypto.getRandomValues(byte);
    if (byte[0] < limit) return byte[0] % max;
  }
}

/**
 * A temporary password for a newly approved partner.
 *
 * Shown to the reviewing admin once so they can pass it on, and never stored
 * by us — Supabase owns the credential from the moment it is set.
 *
 * One character is taken from every class before the rest are filled in, and
 * that is the whole point rather than a nicety. This drew from a single
 * alphabet with no symbols in it, so a Supabase project configured to require
 * one rejected every password it made and no partner application could be
 * approved at all — the admin only saw "Partner credentials could not be
 * registered."
 *
 * Adding symbols to that alphabet would not have been enough. Digits were
 * eight characters in fifty-six, so about one draw in six contained no digit,
 * and roughly one approval in six would have gone on failing for a reason
 * nobody would have reproduced on the first try.
 */
export function generateTemporaryPassword(): string {
  const pool = PASSWORD_CLASSES.join("");
  const characters = PASSWORD_CLASSES.map((set) => set[randomIndex(set.length)]);

  while (characters.length < PASSWORD_LENGTH) {
    characters.push(pool[randomIndex(pool.length)]);
  }

  // Shuffle, or the first four characters would always be one per class in a
  // fixed order, which is a quarter of the password given away.
  for (let i = characters.length - 1; i > 0; i -= 1) {
    const j = randomIndex(i + 1);
    [characters[i], characters[j]] = [characters[j], characters[i]];
  }

  return characters.join("");
}

/** A partner row, as far as spotting a duplicate applicant goes. */
export type PartnerIdentityRow = {
  mobile?: unknown;
  email?: unknown;
  partner_code?: unknown;
};

export type IdentityConflict = {
  /** The form field to show it against — the one that actually matched. */
  field: "mobile" | "email";
  error: string;
};

/**
 * Whether an applicant is already a partner, and on which detail.
 *
 * The screen used to blame the mobile field whatever matched, so somebody
 * applying with a *new* number and an email already on a partner account was
 * told their number was taken — and it was not. The number was free; the email
 * was the duplicate, and nothing said so. An applicant could not work that out,
 * and it cost a support round trip to discover.
 *
 * The mobile is checked first because it is the login: a match there means
 * "this is your account, sign in". An email match is a different sentence,
 * since the account they already have answers to a different number.
 */
export function describeIdentityConflict(
  rows: PartnerIdentityRow[],
  input: { mobile: string; email?: string | null },
): IdentityConflict | null {
  const mobile = String(input.mobile ?? "").trim();
  const email = String(input.email ?? "").trim().toLowerCase();

  const mobileMatch = mobile ? rows.find((row) => String(row.mobile ?? "").trim() === mobile) : undefined;
  const emailMatch = email
    ? rows.find((row) => String(row.email ?? "").trim().toLowerCase() === email)
    : undefined;

  const hit = mobileMatch ?? emailMatch;
  if (!hit) return null;

  const code = String(hit.partner_code ?? "").trim();
  const named = code ? ` (${code})` : "";

  return mobileMatch
    ? {
        field: "mobile",
        error: `This mobile number already belongs to a DC Partner account${named}. Please sign in instead.`,
      }
    : {
        field: "email",
        error: `This email already belongs to a DC Partner account${named}. Sign in with that account's mobile number, or apply with a different email.`,
      };
}
