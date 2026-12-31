import "server-only";

import { randomBytes } from "crypto";

import { upsertCustomerProfile } from "@/lib/auth/customer-account";
import { findAuthUserByEmailOrMobile } from "@/lib/customer-identity";
import { ensureCustomerCode } from "@/lib/customerMaster";
import { isValidLeadMobile, normalizeLeadMobile } from "@/lib/crm/leads-core";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { creditSignupBonus } from "@/lib/wallet-ledger";
import { findCustomerAccount } from "@/lib/whatsapp/journey";

/*
  Apply without signing up.

  A new customer opening an apply link (shared, from an ad, from the bot)
  gives a name and a mobile number and goes straight on to the form: the
  account is made here and the browser signed in. Its password is not shown
  now — it is set and sent on WhatsApp with the payment confirmation
  (`credentials_pending`), so the customer gets one message with everything.

  A number that already has an account is never signed in from here: typing
  someone's mobile must not open their documents. That customer logs in, or
  gets a sign-in link from the WhatsApp bot.
*/

export type GuestStartResult =
  | { kind: "created"; email: string; userId: string }
  | { kind: "existing" }
  | { kind: "invalid"; error: string }
  | { kind: "failed" };

export function guestInternalEmail(mobile: string): string {
  return `wa-${mobile}@customers.rnos.invalid`;
}

export async function startGuestApplication(input: { name: string; mobile: string }): Promise<GuestStartResult> {
  const name = String(input.name ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  const mobile = normalizeLeadMobile(String(input.mobile ?? ""));
  if (name.length < 2) return { kind: "invalid", error: "Apna naam likhiye." };
  if (!isValidLeadMobile(mobile)) return { kind: "invalid", error: "10 ankon ka sahi mobile number likhiye." };

  const supabase = getSupabaseAdmin();
  if (!supabase) return { kind: "failed" };

  if (await findCustomerAccount(supabase, mobile)) return { kind: "existing" };

  const email = guestInternalEmail(mobile);
  // Never shown or sent: the real password is set after payment.
  const password = `Dc@${randomBytes(18).toString("base64url")}9a`;
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { role: "customer", signup_source: "apply_link", credentials_pending: true },
    user_metadata: { role: "customer", full_name: name, mobile, phone: mobile, signup_source: "apply_link" },
  });

  let userId = data?.user?.id ?? null;
  const createdNow = Boolean(userId && !error);
  if (!userId) {
    // Same internal email from an earlier half-finished attempt (email only:
    // a number shared with a partner account must never be signed in here).
    const existing = await findAuthUserByEmailOrMobile(supabase, email, "").catch(() => null);
    const role = String(existing?.app_metadata?.role ?? "customer").toLowerCase();
    if (!existing?.id || role !== "customer") {
      console.error("[guest-apply] create_user_failed", { status: error?.status, code: error?.code });
      return { kind: "failed" };
    }
    userId = String(existing.id);
    await supabase.auth.admin.updateUserById(userId, {
      app_metadata: { ...(existing.app_metadata ?? {}), role: "customer", credentials_pending: true },
    });
  }

  const profile = await upsertCustomerProfile({
    userId,
    fullName: name,
    email: "",
    mobile,
    address: "",
    pincode: "",
    city: "",
    district: "",
    state: "",
  });
  if (!profile.ok) {
    // Without a profiles row the account cannot hold a wallet, so it cannot pay.
    console.error("[guest-apply] profile_failed", { userId });
    if (createdNow) await supabase.auth.admin.deleteUser(userId).catch(() => undefined);
    return { kind: "failed" };
  }
  await ensureCustomerCode({ customerId: userId, mobile, name }).catch(() => undefined);
  // The ₹500 signup bonus is credited now, so the wallet covers part of the
  // very first checkout. Idempotent per user, so a retry never pays twice.
  await creditSignupBonus(userId, null).catch((error) => {
    console.error("[guest-apply] signup_bonus_failed", { error: error instanceof Error ? error.message : "unknown" });
  });

  return { kind: "created", email, userId };
}
