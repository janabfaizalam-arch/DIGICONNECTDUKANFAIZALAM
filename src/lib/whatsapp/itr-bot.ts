import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { createAdminNotification } from "@/lib/admin-notifications";
import { createJourneyLink } from "@/lib/whatsapp/journey";
import type { MetaInboundMessage } from "@/lib/whatsapp/meta-cloud";
import { askItrAi } from "@/lib/whatsapp/itr-ai";
import { decideItrReply, readItrState, shouldAskItrAi, type ItrInput, type ItrMessage, type ItrState } from "@/lib/whatsapp/itr-bot-core";
import { isMsmeChat, readBotState } from "@/lib/whatsapp/vle-bot-core";

export type ItrOutcome =
  | { handled: false; exitToMenu: boolean }
  | { handled: true; sent: number; failed: number; notified: boolean; step: string };

type Conv = { id: string; customer_name: string | null; phone_number: string | null; wa_id: string | null };

/**
 * Answer one inbound message for the ITR chat, if it is part of it. Called by
 * the WhatsApp bot after the Kamal form and before its menu. Never throws.
 */
/**
 * Has the customer moved on to another flow since this ITR chat? The main
 * bot's state is newer (an MSME or other application under way), or this
 * message is about MSME. Only matters once the ITR chat itself has ended.
 */
function otherFlowActive(metadata: Record<string, unknown>, state: ItrState | null, message: MetaInboundMessage): boolean {
  const adText = message.referral ? `${message.referral.headline ?? ""} ${message.referral.body ?? ""}` : null;
  if (isMsmeChat({ text: message.text ?? null, adId: message.referral?.sourceId ?? null, adText })) return true;
  const main = readBotState(metadata);
  if (!main || !state) return false;
  return Date.parse(main.updatedAt || "") > Date.parse(state.updatedAt || "");
}

export async function runItrBot(input: {
  supabase: SupabaseClient;
  message: MetaInboundMessage;
  conv: Conv;
  metadata: Record<string, unknown>;
  destination: string;
  staffRepliedRecently: boolean;
  optedOut: boolean;
  send: (message: ItrMessage, intent: string) => Promise<boolean>;
}): Promise<ItrOutcome> {
  const { supabase, message, conv, metadata, destination } = input;
  const state = readItrState(metadata);
  const itrInput: ItrInput = {
    type: message.type,
    text: message.text,
    replyId: message.replyId ?? null,
    profileName: message.profileName,
    staffRepliedRecently: input.staffRepliedRecently,
    optedOut: input.optedOut,
    state,
    now: new Date(),
    adText: message.referral ? `${message.referral.headline ?? ""} ${message.referral.body ?? ""}` : null,
    adId: message.referral?.sourceId ?? null,
    otherFlowActive: otherFlowActive(metadata, state, message),
  };
  let decision = decideItrReply(itrInput);
  // Free text gets a real, human answer from the AI; the rules stay as the fallback.
  if (shouldAskItrAi(itrInput, decision)) {
    const ai = await askItrAi(supabase, conv.id, itrInput);
    if (ai) decision = ai;
  }

  if (decision.action === "none") {
    const exitToMenu = decision.reason === "exit_to_menu";
    if (exitToMenu && state) await saveState(supabase, conv.id, metadata, { ...state, step: "stopped" });
    return { handled: false, exitToMenu };
  }

  const nextState: ItrState = decision.nextState;
  const messages = [...decision.messages];
  let notify = decision.notify;

  if (decision.sendApplyLink) {
    const link = await createJourneyLink(
      {
        conversationId: conv.id,
        mobile: destination,
        name: nextState.data.name || conv.customer_name || message.profileName || "WhatsApp customer",
        serviceSlug: "itr-filing",
        serviceTitle: "ITR Filing",
        lang: nextState.lang === "hi" ? "hi" : "hinglish",
      },
      supabase,
    );
    if (link.ok) {
      messages.push({ kind: "text", body: `👉 ${link.url}` });
    } else {
      console.error("[itr-bot] apply_link_failed", { error: link.error });
      messages.push({
        kind: "text",
        body:
          nextState.lang === "hi"
            ? "लिंक बनाने में थोड़ी दिक्कत आ गई 🙏 चिंता मत कीजिए, हमारी टीम आपको कॉल करके सब भर देगी।"
            : "Link banane mein thodi dikkat aa gayi 🙏 Chinta mat kijiye, hamari team aapko call karke sab bhar degi.",
      });
      notify = notify ?? "ITR: link nahi bana, call karke bharna hai";
    }
    if (link.ok) {
      messages.push({
        kind: "interactive",
        preview: "Link mein dikkat ho to team call karke bhar degi [📞 Call karwa do]",
        interactive: {
          type: "button",
          body: {
            text:
              nextState.lang === "hi"
                ? "लिंक में दिक्कत हो या ख़ुद भरना मुश्किल लगे, तो टेंशन मत लीजिए, *टीम कॉल करके* भर देगी 😊"
                : "Link mein dikkat ho ya khud bharna mushkil lage, to tension mat lijiye, *team call karke* bhar degi 😊",
          },
          footer: { text: "DigiConnect Dukan" },
          action: {
            buttons: [{ type: "reply", reply: { id: "itr_call", title: nextState.lang === "hi" ? "📞 कॉल करवा दो" : "📞 Call karwa do" } }],
          },
        },
      });
    }
  }

  let sent = 0;
  let failed = 0;
  for (const m of messages) {
    if (await input.send(m, `itr_${nextState.step}`)) sent += 1;
    else failed += 1;
  }

  await saveState(supabase, conv.id, metadata, notify ? { ...nextState, notified: true } : nextState);

  if (notify) {
    const who = nextState.data.name || conv.customer_name || message.profileName || "WhatsApp contact";
    await createAdminNotification(supabase, {
      type: "new_lead",
      title: "ITR ₹75: team se baat karni hai",
      message: `${who} (${conv.phone_number ?? destination}) — ${notify}`.slice(0, 300),
      relatedType: "lead",
      relatedId: conv.id,
    });
  }

  console.info("[itr-bot] replied", { step: nextState.step, sent, failed, notified: Boolean(notify) });
  return { handled: true, sent, failed, notified: Boolean(notify), step: nextState.step };
}

async function saveState(supabase: SupabaseClient, convId: string, metadata: Record<string, unknown>, state: ItrState) {
  const { error } = await supabase
    .from("whatsapp_conversations")
    .update({ metadata: { ...metadata, itr_bot: state } })
    .eq("id", convId);
  if (error) console.error("[itr-bot] could not save state", { code: error.code });
}
