import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { isOptOutMessage } from "@/lib/crm/whatsapp-inbound";
import { KAMAL_REMIND_UNTIL_MS, kamalReminder, readKamalState } from "@/lib/whatsapp/kamal-bot-core";
import { sendAndRecord } from "@/lib/whatsapp/vle-bot";

const ACTIVE_STEPS = [
  "name", "mobile", "aadhaar", "epic", "epic_offer", "pincode", "pin_confirm", "district",
  "block", "block_text", "village", "marital", "husband", "category", "dbt_offer",
];
const STAFF_QUIET_MS = 24 * 60 * 60 * 1000;

export type KamalReminderRun = { checked: number; sent: number; skipped: number; failed: number };

/**
 * Nudge each CM KAMAL form left half-way: one WhatsApp message with the
 * question it is waiting on. Never while the team is talking to her, never
 * after she said stop, and only inside WhatsApp's 24-hour window.
 */
export async function runKamalReminders(supabase: SupabaseClient, now = new Date()): Promise<KamalReminderRun> {
  const run: KamalReminderRun = { checked: 0, sent: 0, skipped: 0, failed: 0 };
  const { data: convs, error } = await supabase
    .from("whatsapp_conversations")
    .select("id, customer_id, phone_number, wa_id, metadata")
    .in("metadata->kamal_yojana->>step", ACTIVE_STEPS)
    .gte("updated_at", new Date(now.getTime() - KAMAL_REMIND_UNTIL_MS).toISOString())
    .limit(200);
  if (error) {
    console.error("[kamal-reminders] query failed", { code: error.code });
    return run;
  }

  for (const conv of convs ?? []) {
    run.checked += 1;
    const metadata = (conv.metadata && typeof conv.metadata === "object" ? conv.metadata : {}) as Record<string, unknown>;
    const destination = String(conv.wa_id || conv.phone_number || "").replace(/\D/g, "");
    const reminder = destination ? kamalReminder(readKamalState(metadata), destination, now) : null;
    if (!reminder || !(await mayRemind(supabase, conv, now))) {
      run.skipped += 1;
      continue;
    }

    // Save first: a crash mid-send must not nudge her twice.
    const { error: saveError } = await supabase
      .from("whatsapp_conversations")
      .update({ metadata: { ...metadata, kamal_yojana: reminder.nextState } })
      .eq("id", conv.id);
    if (saveError) {
      run.failed += 1;
      continue;
    }
    for (const botMessage of reminder.messages) {
      const ok = await sendAndRecord(supabase, { conv, destination, botMessage, intent: "kamal_reminder" });
      if (ok) run.sent += 1;
      else run.failed += 1;
    }
  }
  return run;
}

/** No reminder while the team is in the chat, or once she opted out. */
async function mayRemind(
  supabase: SupabaseClient,
  conv: { id: string; customer_id: string | null },
  now: Date,
): Promise<boolean> {
  const { data: staffMsg } = await supabase
    .from("whatsapp_messages")
    .select("id")
    .eq("conversation_id", conv.id)
    .eq("direction", "outbound")
    .eq("sender_type", "staff")
    .gte("created_at", new Date(now.getTime() - STAFF_QUIET_MS).toISOString())
    .limit(1)
    .maybeSingle();
  if (staffMsg) return false;

  const { data: lastIn } = await supabase
    .from("whatsapp_messages")
    .select("message_body")
    .eq("conversation_id", conv.id)
    .eq("direction", "inbound")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (lastIn && isOptOutMessage(lastIn.message_body)) return false;

  if (conv.customer_id) {
    const { data: prefs } = await supabase
      .from("customer_communication_preferences")
      .select("opt_out_promotional")
      .eq("customer_id", conv.customer_id)
      .maybeSingle();
    if (prefs?.opt_out_promotional) return false;
  }
  return true;
}
