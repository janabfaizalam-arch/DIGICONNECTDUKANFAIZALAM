import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { createAdminNotification } from "@/lib/admin-notifications";
import { isOptOutMessage } from "@/lib/crm/whatsapp-inbound";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { sendWhatsAppInteractive, sendWhatsAppText } from "@/lib/whatsapp/client";
import type { MetaInboundMessage } from "@/lib/whatsapp/meta-cloud";
import { getSiteUrl } from "@/lib/site-url";
import { createJourneyLink, loadApplyCatalog, lookupApplicationsForMobile } from "@/lib/whatsapp/journey";
import { journeyLinkMessage, linkFailedMessage, statusMessage } from "@/lib/whatsapp/journey-core";
import { runItrBot } from "@/lib/whatsapp/itr-bot";
import { runKamalBot } from "@/lib/whatsapp/kamal-bot";
import { askAssistant } from "@/lib/whatsapp/assistant";
import { askBrain } from "@/lib/whatsapp/brain";
import { isBrainEnabledFor } from "@/lib/whatsapp/brain-core";
import { shouldAskAssistant } from "@/lib/whatsapp/assistant-core";
import { decideBotReply, isBareLink, readBotState, type BotDecision, type BotInput, type BotMessage } from "@/lib/whatsapp/vle-bot-core";

const STAFF_QUIET_MS = 2 * 60 * 60 * 1000;

/** Off with WHATSAPP_VLE_BOT=off (or false / 0); on otherwise. */
export function isVleBotEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = env.WHATSAPP_VLE_BOT?.trim().toLowerCase();
  return !(value === "off" || value === "false" || value === "0");
}

/** A copy sent to this many chats is a broadcast, not a conversation. */
const BLAST_MIN_CHATS = 3;
const BLAST_WINDOW_MS = 6 * 60 * 60 * 1000;

/**
 * Has the team really been talking in this chat? A bare link, or the same
 * text pasted into many chats, is a broadcast: the bot keeps answering.
 */
async function staffIsTalking(supabase: SupabaseClient, bodies: string[]): Promise<boolean> {
  const candidates = [...new Set(bodies.filter((b) => !isBareLink(b)))];
  if (!candidates.length) return false;
  const since = new Date(Date.now() - BLAST_WINDOW_MS).toISOString();
  for (const body of candidates) {
    if (!body.trim()) return true;
    const { count, error } = await supabase
      .from("whatsapp_messages")
      .select("id", { count: "exact", head: true })
      .eq("sender_type", "staff")
      .eq("message_body", body)
      .gte("created_at", since);
    if (error || (count ?? 0) < BLAST_MIN_CHATS) return true;
  }
  return false;
}

export type VleBotOutcome =
  | { ran: false; reason: string }
  | { ran: true; intent: string; sent: number; failed: number; handoff: boolean };

/**
 * Answer one stored inbound message with the VLE bot. Called by the Meta
 * webhook after the message is saved to the Shared Inbox. Never throws: a bot
 * failure must not make Meta redeliver the customer's message.
 */
export async function runVleBot(
  input: { message: MetaInboundMessage; conversationId: string; isNewConversation: boolean },
  supabaseOverride?: SupabaseClient | null,
): Promise<VleBotOutcome> {
  try {
    if (!isVleBotEnabled()) return { ran: false, reason: "disabled" };
    const supabase = supabaseOverride ?? getSupabaseAdmin();
    if (!supabase) return { ran: false, reason: "supabase_unavailable" };

    const { data: conv } = await supabase
      .from("whatsapp_conversations")
      .select("id, customer_id, customer_name, phone_number, wa_id, metadata")
      .eq("id", input.conversationId)
      .maybeSingle();
    if (!conv) return { ran: false, reason: "conversation_not_found" };

    const since = new Date(Date.now() - STAFF_QUIET_MS).toISOString();
    const { data: staffRows } = await supabase
      .from("whatsapp_messages")
      .select("message_body")
      .eq("conversation_id", conv.id)
      .eq("direction", "outbound")
      .eq("sender_type", "staff")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(5);
    const staffMsg = await staffIsTalking(supabase, (staffRows ?? []).map((r) => String(r.message_body ?? "")));

    let metadata = (conv.metadata && typeof conv.metadata === "object" ? conv.metadata : {}) as Record<string, unknown>;
    const destination = String(input.message.from || conv.wa_id || conv.phone_number);
    const optedOut = isOptOutMessage(input.message.text);

    // CM KAMAL Yojana form: answers it while the form is under way.
    const kamal = await runKamalBot({
      supabase,
      message: input.message,
      conv,
      metadata,
      destination,
      staffRepliedRecently: Boolean(staffMsg),
      optedOut,
      send: (botMessage, intent) => sendAndRecord(supabase, { conv, destination, botMessage, intent }),
    });
    if (kamal.handled) {
      return { ran: true, intent: `kamal:${kamal.step}`, sent: kamal.sent, failed: kamal.failed, handoff: kamal.handoff };
    }
    if (kamal.exitToMenu) {
      // The form was left with "menu": read the metadata again so the menu's
      // state is saved next to the stopped form, not over it.
      const { data: fresh } = await supabase.from("whatsapp_conversations").select("metadata").eq("id", conv.id).maybeSingle();
      if (fresh?.metadata && typeof fresh.metadata === "object") metadata = fresh.metadata as Record<string, unknown>;
    }

    // One AI for every typed message (WHATSAPP_BRAIN: "all" or listed numbers).
    // Taps, media and opt-outs stay with the rules below, and any AI failure
    // falls through to them too.
    const typed = String(input.message.text ?? "").trim();
    if (
      isBrainEnabledFor(destination) &&
      input.message.type === "text" &&
      !input.message.replyId &&
      typed &&
      !optedOut &&
      !staffMsg &&
      !input.message.flowResponse?.responseJson
    ) {
      const brainCatalog = await loadApplyCatalog();
      const brain = await askBrain({
        supabase,
        conversationId: conv.id,
        metadata,
        text: typed,
        profileName: input.message.profileName ?? null,
        catalog: brainCatalog,
      });
      if (brain) {
        const out: BotMessage[] = [{ kind: "text", body: brain.reply }, ...(await effectMessages(brain.effects, conv, destination))];
        let sent = 0;
        let failed = 0;
        for (const botMessage of out) {
          if (await sendAndRecord(supabase, { conv, destination, botMessage, intent: brain.intent })) sent += 1;
          else failed += 1;
        }
        metadata = { ...metadata, brain: brain.state };
        await supabase.from("whatsapp_conversations").update({ metadata }).eq("id", conv.id);
        if (brain.notifyTeam) {
          const who = conv.customer_name || input.message.profileName || "WhatsApp contact";
          await createAdminNotification(supabase, {
            type: "new_lead",
            title: "WhatsApp: team se baat karni hai",
            message: `${who} (${conv.phone_number}): ${brain.notifyTeam}`.slice(0, 300),
            relatedType: "lead",
            relatedId: conv.id,
          });
        }
        if (brain.startKamal) {
          // The CM KAMAL form is fixed questions: its own bot asks them.
          await runKamalBot({
            supabase,
            message: { ...input.message, text: "kamal" },
            conv,
            metadata,
            destination,
            staffRepliedRecently: false,
            optedOut: false,
            send: (botMessage, intent) => sendAndRecord(supabase, { conv, destination, botMessage, intent }),
          });
        }
        return { ran: true, intent: brain.intent, sent, failed, handoff: Boolean(brain.notifyTeam) };
      }
    }

    // ITR ₹75 ad: a short warm chat, then the apply-and-pay link.
    const itr = await runItrBot({
      supabase,
      message: input.message,
      conv,
      metadata,
      destination,
      staffRepliedRecently: Boolean(staffMsg),
      optedOut,
      send: (botMessage, intent) => sendAndRecord(supabase, { conv, destination, botMessage, intent }),
    });
    if (itr.handled) {
      return { ran: true, intent: `itr:${itr.step}`, sent: itr.sent, failed: itr.failed, handoff: itr.notified };
    }
    if (itr.exitToMenu) {
      const { data: fresh } = await supabase.from("whatsapp_conversations").select("metadata").eq("id", conv.id).maybeSingle();
      if (fresh?.metadata && typeof fresh.metadata === "object") metadata = fresh.metadata as Record<string, unknown>;
    }

    const catalog = await loadApplyCatalog();
    const botInput: BotInput = {
      type: input.message.type,
      text: input.message.text,
      replyId: input.message.replyId ?? null,
      profileName: input.message.profileName,
      isNewConversation: input.isNewConversation,
      fromAd: Boolean(input.message.referral),
      adId: input.message.referral?.sourceId ?? null,
      adText: input.message.referral ? `${input.message.referral.headline ?? ""} ${input.message.referral.body ?? ""}` : null,
      staffRepliedRecently: Boolean(staffMsg),
      optedOut,
      isFlowSubmission: Boolean(input.message.flowResponse?.responseJson),
      state: readBotState(metadata),
      now: new Date(),
      catalog,
    };
    let decision = decideBotReply(botInput);
    // Anything the rules can't place, in any language, gets a real answer.
    if (shouldAskAssistant(botInput, decision)) {
      const ai = await askAssistant({ supabase, conversationId: conv.id, bot: botInput, decision, catalog });
      if (ai) decision = ai;
    }
    if (decision.action === "none") return { ran: false, reason: decision.reason };

    const messages = [...decision.messages, ...(await effectMessages(decision.effects, conv, destination))];
    let sent = 0;
    let failed = 0;
    for (const botMessage of messages) {
      const ok = await sendAndRecord(supabase, { conv, destination, botMessage, intent: decision.intent });
      if (ok) sent += 1;
      else failed += 1;
    }

    // Save the state even if a send failed, so a retry does not loop the menu.
    await supabase
      .from("whatsapp_conversations")
      .update({ metadata: { ...metadata, vle_bot: decision.nextState } })
      .eq("id", conv.id);

    if (decision.handoff) {
      const who = conv.customer_name || input.message.profileName || "WhatsApp contact";
      await createAdminNotification(supabase, {
        type: "new_lead",
        title: "WhatsApp: team se baat karni hai",
        message: `${who} (${conv.phone_number}): ${String(input.message.text ?? `[${input.message.type}]`).slice(0, 140)}`,
        relatedType: "lead",
        relatedId: conv.id,
      });
    }

    console.info("[vle-bot] replied", { intent: decision.intent, sent, failed, handoff: decision.handoff });
    return { ran: true, intent: decision.intent, sent, failed, handoff: decision.handoff };
  } catch (error) {
    console.error("[vle-bot] failed", { error: error instanceof Error ? error.message : String(error) });
    return { ran: false, reason: "error" };
  }
}

/**
 * The messages a decision's effects produce: the personal application link,
 * or this number's application status.
 */
async function effectMessages(
  effects: Extract<BotDecision, { action: "send" }>["effects"],
  conv: { id: string; phone_number: string | null },
  destination: string,
): Promise<BotMessage[]> {
  const mobile = String(conv.phone_number || destination);
  const journey = effects?.createJourney;
  if (journey) {
    const link = await createJourneyLink({
      conversationId: conv.id,
      mobile,
      name: journey.name,
      serviceSlug: journey.slug,
      serviceTitle: journey.title,
      lang: journey.lang,
    });
    if (!link.ok) {
      console.error("[vle-bot] journey_link_failed", { error: link.error });
      return [linkFailedMessage(journey.lang)];
    }
    return [journeyLinkMessage({ lang: journey.lang, name: journey.name, serviceTitle: journey.title, url: link.url })];
  }
  const status = effects?.lookupStatus;
  if (status) {
    const applications = await lookupApplicationsForMobile(mobile);
    return [statusMessage({ lang: status.lang, applications, trackUrl: `${getSiteUrl()}/track-application` })];
  }
  return [];
}

export async function sendAndRecord(
  supabase: SupabaseClient,
  input: {
    conv: { id: string; customer_id: string | null };
    destination: string;
    botMessage: BotMessage;
    intent: string;
  },
): Promise<boolean> {
  const { conv, destination, botMessage } = input;
  const result =
    botMessage.kind === "text"
      ? await sendWhatsAppText({ destination, body: botMessage.body, source: "vle_bot", dedupe: false })
      : await sendWhatsAppInteractive({ destination, interactive: botMessage.interactive, source: "vle_bot" });

  const preview = botMessage.kind === "text" ? botMessage.body : botMessage.preview;
  const now = new Date().toISOString();
  const status = result.ok ? "sent" : "failed";

  // The inbox shows the bot's answers in the thread, marked as the bot.
  const { error } = await supabase.from("whatsapp_messages").insert({
    conversation_id: conv.id,
    customer_id: conv.customer_id,
    direction: "outbound",
    message_type: botMessage.kind === "text" ? "text" : "interactive",
    message_body: preview,
    message_status: status,
    status,
    sender_type: "bot",
    recipient: destination,
    meta_message_id: result.providerMessageId,
    provider_message_id: result.providerMessageId,
    error_details: result.ok ? null : (result.errorMessage ?? "Bot reply failed").slice(0, 400),
    timestamp: now,
    sent_at: result.ok ? now : null,
    failed_at: result.ok ? null : now,
    raw_metadata: { source: "vle_bot", intent: input.intent },
    safe_metadata: { source: "vle_bot", intent: input.intent },
    created_at: now,
  });
  if (error) console.error("[vle-bot] could not record reply", { code: error.code });

  if (result.ok) {
    await supabase
      .from("whatsapp_conversations")
      .update({ last_message_preview: preview.slice(0, 1000), last_message_at: now, updated_at: now })
      .eq("id", conv.id);
  }
  return result.ok;
}
