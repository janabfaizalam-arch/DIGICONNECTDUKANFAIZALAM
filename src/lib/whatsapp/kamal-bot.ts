import "server-only";

import crypto from "crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import { createAdminNotification } from "@/lib/admin-notifications";
import { getRazorpayClient } from "@/lib/razorpay";
import { a1, sheets } from "@/lib/sheets/service-sheet";
import type { MetaInboundMessage } from "@/lib/whatsapp/meta-cloud";
import {
  KAMAL_SHEET_HEADERS,
  decideKamalReply,
  kamalSheetRow,
  maskAadhaar,
  paymentLinkFailedMessage,
  paymentToCheck,
  paymentWaitMessage,
  pinToLookUp,
  readKamalState,
  type KamalData,
  type KamalDecision,
  type KamalFeeKind,
  type KamalMessage,
  type KamalState,
  type PinLookup,
} from "@/lib/whatsapp/kamal-bot-core";

/** The team's CM KAMAL sheet; the bot writes to its own tab there. */
const DEFAULT_SHEET_ID = "1PtVgDQX-JCS0SHWI4_4bsC1mPdxcWRWLTFAz3U9CZlg";
const SHEET_TAB = "WhatsApp Bot";
/** Our WhatsApp number: Razorpay sends the person back here after paying. */
const BUSINESS_WA = "917571062710";

export type KamalOutcome =
  | { handled: false; exitToMenu: boolean }
  | { handled: true; sent: number; failed: number; handoff: boolean; step: string };

type Conv = { id: string; customer_name: string | null; phone_number: string | null; wa_id: string | null };

/**
 * Answer one inbound message for the CM KAMAL Yojana form, if it is part of
 * it. Called by the WhatsApp bot before its menu logic. Never throws.
 */
export async function runKamalBot(input: {
  supabase: SupabaseClient;
  message: MetaInboundMessage;
  conv: Conv;
  metadata: Record<string, unknown>;
  destination: string;
  staffRepliedRecently: boolean;
  optedOut: boolean;
  send: (message: KamalMessage, intent: string) => Promise<boolean>;
}): Promise<KamalOutcome> {
  const { supabase, message, conv, metadata, destination } = input;
  const state = readKamalState(metadata);
  const replyId = message.replyId ?? null;

  // Look up what the decision needs first: the PIN code, a fee payment.
  const pin = pinToLookUp(state, message.text);
  const pendingPayment = paymentToCheck(state, message.text, replyId);
  const decision = decideKamalReply({
    type: message.type,
    text: message.text,
    replyId,
    profileName: message.profileName,
    waNumber: destination,
    staffRepliedRecently: input.staffRepliedRecently,
    optedOut: input.optedOut,
    isFlowSubmission: Boolean(message.flowResponse?.responseJson),
    state,
    now: new Date(),
    pin: pin ? await lookupPincode(pin) : null,
    payment: pendingPayment ? await paymentLinkStatus(pendingPayment.linkId) : null,
    adText: message.referral ? `${message.referral.headline ?? ""} ${message.referral.body ?? ""}` : null,
  });

  if (decision.action === "none") {
    const exitToMenu = decision.reason === "exit_to_menu";
    if (exitToMenu && state) await saveState(supabase, conv.id, metadata, { ...state, step: "stopped" });
    return { handled: false, exitToMenu };
  }

  let nextState: KamalState = decision.nextState;
  const messages = [...decision.messages];
  let saveNow = Boolean(decision.effects?.saveLead);

  const link = decision.effects?.createPaymentLink;
  if (link) {
    const created = await createFeeLink({ kind: link.kind, amount: link.amount, conv, data: nextState.data, destination });
    const key = link.kind === "epic" ? "epicVerify" : "dbtCheck";
    if (created.ok) {
      nextState = { ...nextState, data: { ...nextState.data, [key]: { status: "unpaid", linkId: created.id, url: created.url } } };
      messages.push(paymentWaitMessage(link.kind, created.url));
    } else {
      // No link: carry on for free, the team checks this on the call.
      console.error("[kamal-bot] payment_link_failed", { kind: link.kind, error: created.error });
      const followUp = followUpAfterFailedLink(link.kind, { ...nextState, data: { ...nextState.data, [key]: { status: "skipped" } } });
      messages.push(paymentLinkFailedMessage());
      if (followUp.action === "send") {
        nextState = followUp.nextState;
        messages.push(...followUp.messages);
        saveNow = saveNow || Boolean(followUp.effects?.saveLead);
      }
    }
  }

  if (saveNow && !nextState.leadId) {
    const leadId = await saveLead(supabase, { conv, data: nextState.data, destination, referral: message.referral ?? null });
    nextState = { ...nextState, leadId };
  }

  let sent = 0;
  let failed = 0;
  for (const m of messages) {
    if (await input.send(m, `kamal_${nextState.step}`)) sent += 1;
    else failed += 1;
  }

  await saveState(supabase, conv.id, metadata, nextState);

  if (decision.handoff) {
    const who = nextState.data.name || conv.customer_name || message.profileName || "WhatsApp contact";
    await createAdminNotification(supabase, {
      type: "new_lead",
      title: "Kamal Yojana: team se baat karni hai",
      message: `${who} (${conv.phone_number ?? destination}) — form step: ${nextState.step}`,
      relatedType: "lead",
      relatedId: conv.id,
    });
  }

  console.info("[kamal-bot] replied", { step: nextState.step, sent, failed, handoff: decision.handoff });
  return { handled: true, sent, failed, handoff: decision.handoff, step: nextState.step };
}

/** What follows a fee offer when no payment link could be made: as if the person said no. */
function followUpAfterFailedLink(kind: KamalFeeKind, state: KamalState): KamalDecision {
  return decideKamalReply({
    type: "text",
    text: "nahi",
    replyId: null,
    profileName: null,
    waNumber: "",
    staffRepliedRecently: false,
    optedOut: false,
    isFlowSubmission: false,
    state: { ...state, step: kind === "epic" ? "epic_offer" : "dbt_offer" },
    now: new Date(),
  });
}

async function saveState(supabase: SupabaseClient, convId: string, metadata: Record<string, unknown>, state: KamalState) {
  const { error } = await supabase
    .from("whatsapp_conversations")
    .update({ metadata: { ...metadata, kamal_yojana: state } })
    .eq("id", convId);
  if (error) console.error("[kamal-bot] could not save state", { code: error.code });
}

/* ── PIN code ──────────────────────────────────────────────────────────── */

/** District, state and blocks for a PIN code, from India Post's public data. */
export async function lookupPincode(pin: string): Promise<PinLookup> {
  try {
    const response = await fetch(`https://api.postalpincode.in/pincode/${pin}`, {
      signal: AbortSignal.timeout(6000),
      cache: "no-store",
    });
    if (!response.ok) return { ok: false, reason: "unavailable" };
    const body = (await response.json()) as Array<{ Status?: string; PostOffice?: Array<Record<string, string>> | null }>;
    const offices = body?.[0]?.Status === "Success" ? (body[0].PostOffice ?? []) : [];
    if (!offices.length) return { ok: false, reason: "not_found" };
    const clean = (v: string | undefined) => String(v ?? "").trim();
    const usable = (v: string) => v && !/^(na|n\/a|-)$/i.test(v);
    const blocks = [...new Set(offices.map((o) => clean(o.Block)).filter(usable))];
    return {
      ok: true,
      state: clean(offices[0].State),
      district: clean(offices[0].District),
      blocks,
      postOffices: offices.map((o) => clean(o.Name)).filter(usable),
    };
  } catch (error) {
    console.warn("[kamal-bot] pincode_lookup_failed", { error: error instanceof Error ? error.message : String(error) });
    return { ok: false, reason: "unavailable" };
  }
}

/* ── Fees ──────────────────────────────────────────────────────────────── */

type RazorpayLink = { id?: string; short_url?: string; status?: string };

async function createFeeLink(input: {
  kind: KamalFeeKind;
  amount: number;
  conv: Conv;
  data: KamalData;
  destination: string;
}): Promise<{ ok: true; id: string; url: string } | { ok: false; error: string }> {
  const razorpay = getRazorpayClient();
  if (!razorpay) return { ok: false, error: "razorpay_not_configured" };
  const mobile = input.data.mobile ?? input.destination.slice(-10);
  try {
    const link = (await razorpay.paymentLink.create({
      amount: input.amount * 100,
      currency: "INR",
      accept_partial: false,
      description: input.kind === "epic" ? "CM KAMAL Yojana: EPIC verification" : "CM KAMAL Yojana: DBT bank account check",
      reference_id: `KMY-${input.kind}-${crypto.randomBytes(6).toString("hex")}`,
      customer: { name: (input.data.name ?? "Applicant").slice(0, 60), contact: `+91${mobile}` },
      notify: { sms: false, email: false },
      reminder_enable: false,
      expire_by: Math.floor(Date.now() / 1000) + 2 * 24 * 60 * 60,
      callback_url: `https://wa.me/${BUSINESS_WA}?text=${encodeURIComponent("Payment ho gaya")}`,
      callback_method: "get",
      notes: { purpose: `kamal_${input.kind}`, conversation_id: input.conv.id },
    })) as RazorpayLink;
    if (!link.id || !link.short_url) return { ok: false, error: "no_link_returned" };
    return { ok: true, id: link.id, url: link.short_url };
  } catch (error) {
    const message = (error as { error?: { description?: string } })?.error?.description ?? (error instanceof Error ? error.message : "unknown");
    return { ok: false, error: message };
  }
}

/** "paid" once Razorpay says the link is paid; "unknown" if it cannot be asked. */
async function paymentLinkStatus(linkId: string): Promise<"paid" | "unpaid" | "unknown"> {
  const razorpay = getRazorpayClient();
  if (!razorpay || !/^plink_[A-Za-z0-9]{6,40}$/.test(linkId)) return "unknown";
  try {
    const link = (await razorpay.paymentLink.fetch(linkId)) as RazorpayLink;
    return link.status === "paid" ? "paid" : "unpaid";
  } catch {
    return "unknown";
  }
}

/* ── The finished form ─────────────────────────────────────────────────── */

async function saveLead(
  supabase: SupabaseClient,
  input: { conv: Conv; data: KamalData; destination: string; referral: MetaInboundMessage["referral"] },
): Promise<string> {
  const { conv, data, destination } = input;
  const fee = (f: KamalData["epicVerify"]) => f?.status ?? "skipped";
  const { data: row, error } = await supabase
    .from("kamal_yojana_leads")
    .insert({
      conversation_id: conv.id,
      whatsapp_number: destination,
      applicant_name: data.name ?? null,
      mobile: data.mobile ?? null,
      aadhaar_number: data.aadhaar ?? null,
      epic_number: data.epic ?? null,
      pincode: data.pincode ?? null,
      state: data.state ?? null,
      district: data.district ?? null,
      block: data.block ?? null,
      post_office: data.postOffice ?? null,
      husband_name: data.husband ?? null,
      address: data.address ?? null,
      marital_status: data.marital ?? null,
      category: data.category ?? null,
      epic_verify: fee(data.epicVerify),
      dbt_check: fee(data.dbtCheck),
      payment_links: {
        epic: data.epicVerify?.linkId ?? null,
        dbt: data.dbtCheck?.linkId ?? null,
      },
      ad_referral: input.referral ?? null,
      status: "new",
    })
    .select("id")
    .maybeSingle();
  if (error) console.error("[kamal-bot] could not save lead", { code: error.code, message: error.message });
  const leadId = (row as { id?: string } | null)?.id ?? `wa-${conv.id.slice(0, 8)}-${Date.now()}`;

  const sheet = await appendToSheet(kamalSheetRow(data, destination, leadId, new Date()));
  if (!sheet.ok) console.error("[kamal-bot] sheet_append_failed", { error: sheet.error });

  await createAdminNotification(supabase, {
    type: "new_lead",
    title: "Naya CM Kamal Yojana form (WhatsApp)",
    message:
      `${data.name ?? "-"} · ${data.mobile ?? destination} · ${data.district ?? "-"} · ` +
      `Aadhaar ${data.aadhaar ? maskAadhaar(data.aadhaar) : "-"}${sheet.ok ? " · Sheet mein add" : " · Sheet FAIL"}`,
    relatedType: "lead",
    relatedId: conv.id,
  });
  return leadId;
}

async function appendToSheet(row: string[]): Promise<{ ok: true } | { ok: false; error: string }> {
  const spreadsheetId = process.env.KAMAL_YOJANA_SHEET_ID?.trim() || DEFAULT_SHEET_ID;
  const append = () =>
    sheets(
      `spreadsheets/${spreadsheetId}/values/${encodeURIComponent(a1(SHEET_TAB, "A1"))}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      { method: "POST", body: JSON.stringify({ values: [row] }) },
    );
  const header = () =>
    sheets(`spreadsheets/${spreadsheetId}/values/${encodeURIComponent(a1(SHEET_TAB, "A1"))}?valueInputOption=RAW`, {
      method: "PUT",
      body: JSON.stringify({ values: [KAMAL_SHEET_HEADERS] }),
    });
  const first = await append();
  if (first.ok) {
    // Keep the header row in step with the columns (they changed once).
    const top = await header();
    if (!top.ok) console.warn("[kamal-bot] sheet_header_failed", { error: top.error });
    return { ok: true };
  }
  if (!/unable to parse range/i.test(first.error)) return { ok: false, error: first.error };

  // First lead: make the tab, with its header row.
  const added = await sheets(`spreadsheets/${spreadsheetId}:batchUpdate`, {
    method: "POST",
    body: JSON.stringify({ requests: [{ addSheet: { properties: { title: SHEET_TAB, gridProperties: { frozenRowCount: 1 } } } }] }),
  });
  if (!added.ok) return { ok: false, error: added.error };
  const made = await header();
  if (!made.ok) return { ok: false, error: made.error };
  const second = await append();
  return second.ok ? { ok: true } : { ok: false, error: second.error };
}
