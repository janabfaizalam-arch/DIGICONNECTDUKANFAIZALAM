import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { createAdminNotification } from "@/lib/admin-notifications";
import { ensureCustomerCode } from "@/lib/customerMaster";
import { sendWhatsAppText } from "@/lib/whatsapp/client";
import { upsertCustomerProfile } from "@/lib/auth/customer-account";
import { findAuthUserByEmailOrMobile } from "@/lib/customer-identity";
import { recordApplicationAssignmentEvent } from "@/lib/automation/producers/assignment";
import { applicationReference } from "@/lib/applications/reference";
import { ingestLead } from "@/lib/crm/leads";
import { isValidLeadMobile, normalizeLeadMobile } from "@/lib/crm/leads-core";
import { isRemovedServiceSlug } from "@/lib/removed-services";
import { getPublicServices } from "@/lib/services";
import { getSiteUrl } from "@/lib/site-url";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  JOURNEY_LINK_TTL_MS,
  JOURNEY_SIGNIN_TTL_MS,
  accountDetailsMessage,
  createCustomerPassword,
  createJourneyToken,
  hashJourneyToken,
  isWellFormedJourneyToken,
  journeyLinkUrl,
  type CatalogService,
  type JourneyLang,
  type StatusApplication,
} from "@/lib/whatsapp/journey-core";

/**
 * WhatsApp → website application journey — the IO.
 *
 * 1. The bot (vle-bot.ts) calls `createJourneyLink` once it knows the service
 *    and the name: the CRM lead moves to "service selected" and a personal
 *    link is minted (only its hash is stored).
 * 2. `/w/<token>` shows a welcome; continuing POSTs to
 *    /api/whatsapp-journey/open, which calls `openJourneyLink` and signs the
 *    customer in (the link went only to their WhatsApp number).
 * 3. The existing /apply/<service> page does details, documents and Razorpay.
 * 4. Payment settlement calls `onApplicationsPaid`: journey → paid, lead →
 *    won, team assigned and notified. The customer's WhatsApp payment
 *    confirmation and status updates are the existing automation.
 */

const LEAD_CLOSED_STAGES = new Set(["won", "lost"]);

/* ── Catalog ───────────────────────────────────────────────────────────── */

let catalogCache: { at: number; rows: CatalogService[] } | null = null;
const CATALOG_TTL_MS = 5 * 60 * 1000;

/** Services a customer can apply for on /apply/<slug>, cached for 5 minutes. */
export async function loadApplyCatalog(): Promise<CatalogService[]> {
  if (catalogCache && Date.now() - catalogCache.at < CATALOG_TTL_MS) return catalogCache.rows;
  try {
    const services = await getPublicServices();
    const rows = services
      .filter((s) => s.ctaType === "apply" && /^[a-z0-9-]{2,80}$/.test(s.slug) && !isRemovedServiceSlug(s.slug))
      .map((s) => ({ slug: s.slug, title: s.title }));
    catalogCache = { at: Date.now(), rows };
    return rows;
  } catch (error) {
    console.error("[wa-journey] catalog_failed", { error: error instanceof Error ? error.message : String(error) });
    return catalogCache?.rows ?? [];
  }
}

/* ── 1. Create ─────────────────────────────────────────────────────────── */

export type CreateJourneyResult =
  | { ok: true; url: string; journeyId: string; leadId: string | null }
  | { ok: false; error: string };

export async function createJourneyLink(
  input: {
    conversationId: string;
    mobile: string;
    name: string;
    serviceSlug: string;
    serviceTitle: string;
    lang: JourneyLang;
  },
  supabaseOverride?: SupabaseClient | null,
): Promise<CreateJourneyResult> {
  const supabase = supabaseOverride ?? getSupabaseAdmin();
  if (!supabase) return { ok: false, error: "supabase_unavailable" };

  const mobile = normalizeLeadMobile(input.mobile);
  if (!isValidLeadMobile(mobile)) return { ok: false, error: "invalid_mobile" };

  const leadId = await upsertJourneyLead(supabase, { ...input, mobile });

  // One live link per conversation and service: an older one stops working.
  await supabase
    .from("whatsapp_journey_links")
    .update({ status: "revoked", updated_at: new Date().toISOString() })
    .eq("conversation_id", input.conversationId)
    .eq("service_slug", input.serviceSlug)
    .in("status", ["sent", "opened"]);

  const token = createJourneyToken();
  const now = Date.now();
  const { data, error } = await supabase
    .from("whatsapp_journey_links")
    .insert({
      token_hash: hashJourneyToken(token),
      conversation_id: input.conversationId,
      lead_id: leadId,
      mobile,
      customer_name: input.name.slice(0, 80),
      service_slug: input.serviceSlug,
      service_title: input.serviceTitle.slice(0, 120),
      language: input.lang,
      status: "sent",
      expires_at: new Date(now + JOURNEY_LINK_TTL_MS).toISOString(),
      signin_expires_at: new Date(now + JOURNEY_SIGNIN_TTL_MS).toISOString(),
      created_at: new Date(now).toISOString(),
    })
    .select("id")
    .single();
  if (error || !data) {
    console.error("[wa-journey] link_insert_failed", { code: error?.code });
    return { ok: false, error: "link_insert_failed" };
  }

  if (leadId) {
    await supabase.from("lead_activities").insert({
      lead_id: leadId,
      activity_type: "whatsapp_outbound",
      body: `Bot ne ${input.serviceTitle} ka personal application link bheja.`,
      actor_role: "system",
      metadata: { source: "wa_journey", journey_id: data.id, service_slug: input.serviceSlug },
    });
  }

  return { ok: true, url: journeyLinkUrl(getSiteUrl(), token), journeyId: String(data.id), leadId };
}

/** Reuse the open lead the inbound pipeline made for this number, or create one. */
async function upsertJourneyLead(
  supabase: SupabaseClient,
  input: { conversationId: string; mobile: string; name: string; serviceTitle: string; serviceSlug: string },
): Promise<string | null> {
  try {
    const { data: recent } = await supabase
      .from("leads")
      .select("id, name, pipeline_stage")
      .eq("mobile_normalized", input.mobile)
      .order("last_activity_at", { ascending: false })
      .limit(5);
    const open = (recent ?? []).find((row) => !LEAD_CLOSED_STAGES.has(String(row.pipeline_stage ?? "")));

    let leadId = open?.id ? String(open.id) : null;
    if (!leadId) {
      const created = await ingestLead({
        source: "whatsapp",
        name: input.name,
        mobile: input.mobile,
        service: input.serviceTitle,
        message: `WhatsApp bot: ${input.serviceTitle} ke liye apply`,
        campaignAttribution: "whatsapp_bot_journey",
        externalId: `wa_journey:${input.conversationId}:${input.serviceSlug}`,
      });
      if (!created.ok) return null;
      leadId = created.leadId;
    }

    const now = new Date().toISOString();
    const placeholderName = !open?.name || /^whatsapp (customer|contact)$/i.test(String(open.name));
    const fromStage = String(open?.pipeline_stage ?? "new");
    const advance = ["new", "contact_attempted", "contacted", "qualified"].includes(fromStage);
    await supabase
      .from("leads")
      .update({
        service: input.serviceTitle,
        ...(placeholderName ? { name: input.name, customer_name: input.name } : {}),
        ...(advance ? { pipeline_stage: "service_selected" } : {}),
        last_activity_at: now,
        updated_at: now,
      })
      .eq("id", leadId);
    if (advance) {
      await supabase.from("lead_stage_history").insert({
        lead_id: leadId,
        from_stage: fromStage,
        to_stage: "service_selected",
        changed_by: null,
        changed_by_system: true,
        note: `WhatsApp bot: ${input.serviceTitle}`,
        metadata: { source: "wa_journey" },
      });
    }

    // The Shared Inbox shows which lead the chat belongs to.
    const { data: conv } = await supabase
      .from("whatsapp_conversations")
      .select("metadata, customer_name")
      .eq("id", input.conversationId)
      .maybeSingle();
    const metadata = (conv?.metadata && typeof conv.metadata === "object" ? conv.metadata : {}) as Record<string, unknown>;
    await supabase
      .from("whatsapp_conversations")
      .update({
        metadata: { ...metadata, crm_lead_id: leadId },
        ...(!conv?.customer_name || /^whatsapp (customer|contact)$/i.test(String(conv.customer_name))
          ? { customer_name: input.name }
          : {}),
        updated_at: now,
      })
      .eq("id", input.conversationId);

    return leadId;
  } catch (error) {
    console.error("[wa-journey] lead_failed", { error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

/* ── 2. Open ───────────────────────────────────────────────────────────── */

export type JourneyRow = {
  id: string;
  mobile: string;
  customer_name: string;
  service_slug: string;
  service_title: string;
  language: JourneyLang;
  status: string;
  expires_at: string;
  signin_expires_at: string;
  signin_used_at: string | null;
  signed_in_user_id: string | null;
  lead_id: string | null;
  conversation_id: string | null;
  open_count: number;
};

const JOURNEY_SELECT =
  "id, mobile, customer_name, service_slug, service_title, language, status, expires_at, signin_expires_at, signin_used_at, signed_in_user_id, lead_id, conversation_id, open_count";

/** Look a link up without using it (the welcome page). */
export async function peekJourneyLink(token: string): Promise<JourneyRow | null> {
  if (!isWellFormedJourneyToken(token)) return null;
  const supabase = getSupabaseAdmin();
  if (!supabase) return null;
  const { data } = await supabase
    .from("whatsapp_journey_links")
    .select(JOURNEY_SELECT)
    .eq("token_hash", hashJourneyToken(token))
    .maybeSingle();
  if (!data) return null;
  const row = data as JourneyRow;
  if (!["sent", "opened", "paid"].includes(row.status)) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) return null;
  return row;
}

/** `/apply/<slug>` with the journey id, so the page can greet and prefill. */
export function journeyApplyPath(row: Pick<JourneyRow, "id" | "service_slug">): string {
  return `/apply/${encodeURIComponent(row.service_slug)}?wj=${encodeURIComponent(row.id)}`;
}

export type OpenJourneyResult =
  | { ok: true; kind: "signed_in" | "already_signed_in"; redirectTo: string; userId: string }
  | { ok: true; kind: "login_required"; redirectTo: string }
  | { ok: false; kind: "invalid" };

/**
 * Use a link: sign the customer in (once, within 48 hours, customer accounts
 * only) and say where to go. `signIn` is the route's Supabase session client,
 * which writes the session cookie.
 */
export async function openJourneyLink(input: {
  token: string;
  currentUserId: string | null;
  signIn: (email: string) => Promise<boolean>;
}): Promise<OpenJourneyResult> {
  const row = await peekJourneyLink(input.token);
  const supabase = getSupabaseAdmin();
  if (!row || !supabase) return { ok: false, kind: "invalid" };

  const applyPath = journeyApplyPath(row);
  const now = new Date().toISOString();
  await supabase
    .from("whatsapp_journey_links")
    .update({
      status: row.status === "sent" ? "opened" : row.status,
      opened_at: now,
      open_count: (row.open_count ?? 0) + 1,
      updated_at: now,
    })
    .eq("id", row.id);
  if (row.status === "sent") await recordLeadActivity(supabase, row, "Customer ne WhatsApp application link khola.");

  const owner = await findCustomerAccount(supabase, row.mobile);

  // Already signed in as this number's customer (or nobody owns it yet and they are signed in).
  if (input.currentUserId && (!owner || owner.id === input.currentUserId)) {
    await claimJourney(supabase, row.id, input.currentUserId);
    return { ok: true, kind: "already_signed_in", redirectTo: applyPath, userId: input.currentUserId };
  }

  const loginPath = `/customer/login?redirect=${encodeURIComponent(applyPath)}`;
  /*
    The link signs in every time it is opened within 48 hours, not once.
    Customers open it twice (back button, Chrome after WhatsApp, a second
    sitting), and a one-time sign-in sent all of those to the login page —
    where they left. The token went only to this WhatsApp number.
  */
  const signinOpen = new Date(row.signin_expires_at).getTime() > Date.now();
  // A privileged account (admin, partner, agent) never signs in from a link.
  if (!signinOpen || (owner && owner.role !== "customer")) {
    return { ok: true, kind: "login_required", redirectTo: loginPath };
  }

  if (!row.signin_used_at) {
    await supabase.from("whatsapp_journey_links").update({ signin_used_at: now, updated_at: now }).eq("id", row.id);
  }

  const account = owner ?? (await createWhatsAppCustomer(supabase, row));
  if (!account) return { ok: true, kind: "login_required", redirectTo: loginPath };

  const email = await loginEmailFor(supabase, account.id, row.mobile);
  if (!email || !(await input.signIn(email))) {
    console.error("[wa-journey] signin_failed", { journeyId: row.id });
    return { ok: true, kind: "login_required", redirectTo: loginPath };
  }

  await claimJourney(supabase, row.id, account.id);
  return { ok: true, kind: "signed_in", redirectTo: applyPath, userId: account.id };
}

async function claimJourney(supabase: SupabaseClient, journeyId: string, userId: string) {
  await supabase
    .from("whatsapp_journey_links")
    .update({ signed_in_user_id: userId, updated_at: new Date().toISOString() })
    .eq("id", journeyId);
}

export async function findCustomerAccount(
  supabase: SupabaseClient,
  mobile: string,
): Promise<{ id: string; role: string } | null> {
  /*
    The customer's own profile first. An account made on the website before
    WhatsApp existed can have a profiles row with this mobile and no customers
    row — missing it here created a second, profile-less account for the same
    number, which then had no wallet and could not pay.
  */
  const variants = [mobile, `91${mobile}`, `+91${mobile}`, `+91 ${mobile}`];
  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, role, created_at")
    .in("mobile", variants)
    .order("created_at", { ascending: true });
  const customerProfile = (profiles ?? []).find((p) => String(p.role ?? "customer").toLowerCase() === "customer");
  if (customerProfile?.id) return { id: String(customerProfile.id), role: "customer" };

  const { data: customers } = await supabase
    .from("customers")
    .select("id")
    .eq("mobile", mobile)
    .order("created_at", { ascending: false })
    .limit(1);
  const id = customers?.[0]?.id ? String(customers[0].id) : null;
  if (!id) return null;
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", id).maybeSingle();
  return { id, role: String(profile?.role ?? "customer").toLowerCase() };
}

/** Supabase sessions are minted by email; a WhatsApp-only customer gets an internal one. */
function internalEmailFor(mobile: string): string {
  return `wa-${mobile}@customers.rnos.invalid`;
}

async function loginEmailFor(supabase: SupabaseClient, userId: string, mobile: string): Promise<string | null> {
  const { data, error } = await supabase.auth.admin.getUserById(userId);
  if (error || !data?.user) return null;
  if (data.user.email) return data.user.email;
  const email = internalEmailFor(mobile);
  const { error: updateError } = await supabase.auth.admin.updateUserById(userId, { email, email_confirm: true });
  return updateError ? null : email;
}

async function createWhatsAppCustomer(
  supabase: SupabaseClient,
  row: JourneyRow,
): Promise<{ id: string; role: string } | null> {
  const email = internalEmailFor(row.mobile);
  const password = createCustomerPassword();
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { role: "customer", signup_source: "whatsapp" },
    user_metadata: {
      role: "customer",
      full_name: row.customer_name,
      mobile: row.mobile,
      phone: row.mobile,
      signup_source: "whatsapp",
    },
  });
  let userId = data?.user?.id ?? null;
  const createdNow = Boolean(userId && !error);
  if (error || !userId) {
    // Created on an earlier attempt that failed later: find it by its email.
    // Email only: a number shared with a partner or agent account must never sign in here.
    const existing = await findAuthUserByEmailOrMobile(supabase, email, "").catch(() => null);
    userId = existing?.id ? String(existing.id) : null;
    if (!userId) {
      console.error("[wa-journey] create_user_failed", { status: error?.status });
      return null;
    }
    // Its password was never delivered, so give it the one sent below.
    await supabase.auth.admin.updateUserById(userId, { password });
  }
  const profile = await upsertCustomerProfile({
    userId,
    fullName: row.customer_name || "Customer",
    email: "",
    mobile: row.mobile,
    address: "",
    pincode: "",
    city: "",
    district: "",
    state: "",
  });
  if (!profile.ok) {
    // An account without a profiles row cannot hold a wallet, so it cannot
    // pay. Never hand one out: undo it and send the customer to sign in.
    console.error("[wa-journey] profile_failed", { userId });
    if (createdNow) await supabase.auth.admin.deleteUser(userId).catch(() => undefined);
    return null;
  }
  await sendAccountDetails(supabase, row, userId, password);
  return { id: userId, role: "customer" };
}

/**
 * Customer ID and login on WhatsApp, so the customer can come back without
 * the link. Best effort: a failed send never blocks the application.
 *
 * The password goes to the WhatsApp number that asked for the account and
 * nowhere else; the inbox records that it was sent, never the password.
 */
async function sendAccountDetails(
  supabase: SupabaseClient,
  row: JourneyRow,
  userId: string,
  password: string,
): Promise<void> {
  try {
    const code = await ensureCustomerCode({ customerId: userId, mobile: row.mobile, name: row.customer_name });
    const message = accountDetailsMessage(row.language, {
      customerCode: code.ok ? code.customerCode : null,
      mobile: row.mobile,
      password,
      loginUrl: `${getSiteUrl()}/customer/login`,
    });
    if (message.kind !== "text") return;
    const destination = `91${row.mobile}`;
    const result = await sendWhatsAppText({ destination, body: message.body, source: "wa_journey_account", dedupe: false });
    const now = new Date().toISOString();
    if (row.conversation_id) {
      await supabase.from("whatsapp_messages").insert({
        conversation_id: row.conversation_id,
        direction: "outbound",
        message_type: "text",
        message_body: `Login details bheje gaye (Customer ID ${code.ok ? code.customerCode : "—"}, password chhupaya gaya).`,
        message_status: result.ok ? "sent" : "failed",
        status: result.ok ? "sent" : "failed",
        sender_type: "bot",
        recipient: destination,
        meta_message_id: result.providerMessageId,
        provider_message_id: result.providerMessageId,
        timestamp: now,
        sent_at: result.ok ? now : null,
        failed_at: result.ok ? null : now,
        raw_metadata: { source: "wa_journey_account" },
        safe_metadata: { source: "wa_journey_account" },
        created_at: now,
      });
    }
    if (!result.ok) console.error("[wa-journey] account_details_send_failed", { userId });
  } catch (error) {
    console.error("[wa-journey] account_details_failed", { message: error instanceof Error ? error.message : "unknown" });
  }
}

/** For the apply page: the journey, if it belongs to this signed-in customer. */
export async function getJourneyForApplyPage(
  journeyId: string | null | undefined,
  userId: string,
): Promise<{ name: string; mobile: string; serviceSlug: string; serviceTitle: string; lang: JourneyLang } | null> {
  if (!journeyId || !/^[0-9a-f-]{36}$/i.test(journeyId)) return null;
  const supabase = getSupabaseAdmin();
  if (!supabase) return null;
  const { data } = await supabase
    .from("whatsapp_journey_links")
    .select(JOURNEY_SELECT)
    .eq("id", journeyId)
    .maybeSingle();
  const row = data as JourneyRow | null;
  if (!row || new Date(row.expires_at).getTime() < Date.now()) return null;
  if (row.signed_in_user_id !== userId) {
    // Signed in with a password instead (e.g. the one-time sign-in was used):
    // still theirs if this account owns the WhatsApp number.
    if (row.signed_in_user_id) return null;
    const { data: customer } = await supabase.from("customers").select("mobile").eq("id", userId).maybeSingle();
    if (normalizeLeadMobile(String(customer?.mobile ?? "")) !== row.mobile) return null;
    await claimJourney(supabase, row.id, userId);
  }
  return {
    name: row.customer_name,
    mobile: row.mobile,
    serviceSlug: row.service_slug,
    serviceTitle: row.service_title,
    lang: row.language,
  };
}

async function recordLeadActivity(supabase: SupabaseClient, row: Pick<JourneyRow, "id" | "lead_id">, body: string) {
  if (!row.lead_id) return;
  const now = new Date().toISOString();
  await supabase.from("lead_activities").insert({
    lead_id: row.lead_id,
    activity_type: "note",
    body,
    actor_role: "system",
    metadata: { source: "wa_journey", journey_id: row.id },
  });
  await supabase.from("leads").update({ last_activity_at: now }).eq("id", row.lead_id);
}

/* ── Status (bot) ──────────────────────────────────────────────────────── */

export async function lookupApplicationsForMobile(
  mobileInput: string,
  supabaseOverride?: SupabaseClient | null,
): Promise<StatusApplication[]> {
  const supabase = supabaseOverride ?? getSupabaseAdmin();
  const mobile = normalizeLeadMobile(mobileInput);
  if (!supabase || !isValidLeadMobile(mobile)) return [];
  const { data, error } = await supabase
    .from("applications")
    .select("id, service_name, status, payment_status, created_at")
    .or(`customer_mobile_normalized.eq.${mobile},customer_mobile.eq.${mobile}`)
    .neq("status", "draft")
    .order("created_at", { ascending: false })
    .limit(5);
  if (error) {
    console.error("[wa-journey] status_lookup_failed", { code: error.code });
    return [];
  }
  return (data ?? []).map((row) => ({
    code: applicationReference(row),
    serviceName: String(row.service_name ?? "Application"),
    status: String(row.status ?? ""),
    paymentStatus: String(row.payment_status ?? ""),
  }));
}

/* ── 4. Paid ───────────────────────────────────────────────────────────── */

type PaidRow = {
  id: string;
  user_id: string | null;
  customer_mobile: string | null;
  service_slug: string | null;
  service_name: string | null;
  assigned_agent_id: string | null;
};

/**
 * After a payment is verified (once per application): close the WhatsApp
 * journey, win the CRM lead, assign the team. Never throws — settlement must
 * not fail because of a follow-up step.
 */
export async function onApplicationsPaid(supabase: SupabaseClient, applicationIds: string[]): Promise<void> {
  if (!applicationIds.length) return;
  try {
    const { data } = await supabase
      .from("applications")
      .select("id, user_id, customer_mobile, service_slug, service_name, assigned_agent_id")
      .in("id", applicationIds);
    const rows = (data ?? []) as PaidRow[];
    for (const row of rows) {
      await linkJourney(supabase, row);
    }
    await autoAssignApplications(supabase, rows);
  } catch (error) {
    console.error("[wa-journey] on_paid_failed", { error: error instanceof Error ? error.message : String(error) });
  }
}

async function linkJourney(supabase: SupabaseClient, app: PaidRow) {
  const mobile = normalizeLeadMobile(String(app.customer_mobile ?? ""));
  const filters = [app.user_id ? `signed_in_user_id.eq.${app.user_id}` : null, isValidLeadMobile(mobile) ? `mobile.eq.${mobile}` : null]
    .filter(Boolean)
    .join(",");
  if (!filters) return;

  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const { data: candidates } = await supabase
    .from("whatsapp_journey_links")
    .select("id, lead_id, service_slug, application_ids, status, conversation_id")
    .or(filters)
    .in("status", ["sent", "opened", "paid"])
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(10);
  const list = candidates ?? [];
  const journey =
    list.find((j) => j.service_slug === app.service_slug && j.status !== "paid") ??
    list.find((j) => j.status !== "paid") ??
    null;
  if (!journey) return;

  const now = new Date().toISOString();
  const ids = Array.from(new Set([...(journey.application_ids ?? []), app.id]));
  await supabase
    .from("whatsapp_journey_links")
    .update({ status: "paid", paid_at: now, application_ids: ids, updated_at: now })
    .eq("id", journey.id);

  if (journey.lead_id) {
    const { data: lead } = await supabase.from("leads").select("pipeline_stage").eq("id", journey.lead_id).maybeSingle();
    const from = String(lead?.pipeline_stage ?? "new");
    if (from !== "won") {
      await supabase
        .from("leads")
        .update({
          pipeline_stage: "won",
          status: "converted",
          converted_application_id: app.id,
          converted_customer_id: app.user_id,
          converted_at: now,
          last_activity_at: now,
          updated_at: now,
        })
        .eq("id", journey.lead_id);
      await supabase.from("lead_stage_history").insert({
        lead_id: journey.lead_id,
        from_stage: from,
        to_stage: "won",
        changed_by: null,
        changed_by_system: true,
        note: "Application paid from WhatsApp link",
        metadata: { source: "wa_journey", application_id: app.id },
      });
    }
    await supabase.from("lead_activities").insert({
      lead_id: journey.lead_id,
      activity_type: "converted",
      body: `${app.service_name ?? "Application"} ka payment verify hua — application team ko gayi.`,
      actor_role: "system",
      metadata: { source: "wa_journey", journey_id: journey.id, application_id: app.id },
    });
  }

  await createAdminNotification(supabase, {
    type: "new_application",
    title: "WhatsApp se paid application",
    message: `${app.service_name ?? "Application"} — WhatsApp bot journey se payment verify hua.`,
    relatedType: "application",
    relatedId: app.id,
  });
}

/* ── Assignment ────────────────────────────────────────────────────────── */

const OPEN_WORK_EXCLUDED = ["completed", "rejected", "cancelled"];

/**
 * Which agents take new paid applications.
 *
 * APPLICATION_AUTO_ASSIGN_AGENT_IDS (comma-separated user ids) names them;
 * otherwise APPLICATION_AUTO_ASSIGN=on uses every active agent. Unset: no
 * auto-assignment (the admin assigns from the CRM, as before).
 */
export async function autoAssignPool(
  supabase: SupabaseClient,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string[]> {
  const explicit = String(env.APPLICATION_AUTO_ASSIGN_AGENT_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => /^[0-9a-f-]{36}$/i.test(s));
  const mode = String(env.APPLICATION_AUTO_ASSIGN ?? "").trim().toLowerCase();
  if (!explicit.length && !["on", "true", "1"].includes(mode)) return [];

  let query = supabase.from("profiles").select("id, active, is_active").eq("role", "agent");
  if (explicit.length) query = query.in("id", explicit);
  const { data } = await query;
  return (data ?? [])
    .filter((p) => p.active !== false && p.is_active !== false)
    .map((p) => String(p.id));
}

async function autoAssignApplications(supabase: SupabaseClient, rows: PaidRow[]) {
  const pending = rows.filter((r) => !r.assigned_agent_id);
  if (!pending.length) return;
  const pool = await autoAssignPool(supabase);
  if (!pool.length) return;

  // Least open work first.
  const load = new Map<string, number>(pool.map((id) => [id, 0]));
  const { data: open } = await supabase
    .from("applications")
    .select("assigned_agent_id")
    .in("assigned_agent_id", pool)
    .not("status", "in", `(${OPEN_WORK_EXCLUDED.join(",")})`)
    .limit(5000);
  for (const r of open ?? []) {
    const id = String(r.assigned_agent_id);
    load.set(id, (load.get(id) ?? 0) + 1);
  }

  for (const app of pending) {
    const agentId = [...load.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))[0]?.[0];
    if (!agentId) return;
    const { data: updated } = await supabase
      .from("applications")
      .update({ assigned_agent_id: agentId, updated_at: new Date().toISOString() })
      .eq("id", app.id)
      .is("assigned_agent_id", null)
      .select("id")
      .maybeSingle();
    if (!updated) continue; // someone assigned it meanwhile
    load.set(agentId, (load.get(agentId) ?? 0) + 1);

    await supabase.from("assignments").upsert(
      { application_id: app.id, agent_id: agentId, assigned_by: null, active: true, note: "Auto-assigned after payment." },
      { onConflict: "application_id,agent_id" },
    );
    const { data: history } = await supabase
      .from("application_assignment_history")
      .insert({
        application_id: app.id,
        assigned_user_id: agentId,
        assigned_role: "assignee",
        assignment_reason: "auto_assign_after_payment",
        assigned_by: null,
        assigned_by_system: true,
        metadata: { source: "auto_assign", strategy: "least_open_work" },
      })
      .select("id")
      .maybeSingle();
    if (history?.id) {
      await recordApplicationAssignmentEvent({
        applicationId: app.id,
        assignmentHistoryId: String(history.id),
        assigneeUserId: agentId,
        actorId: null,
        actorOrigin: "system",
        reason: "auto_assign_after_payment",
      });
    }
  }
}
