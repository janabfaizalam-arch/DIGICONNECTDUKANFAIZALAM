import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * `whatsapp_conversations` holds the last message under two names.
 *
 * Production was created before `20261118120000_whatsapp_shared_inbox.sql`
 * and calls the column `last_message_preview`; a database built only from the
 * repository's migrations calls it `last_message` (and, from
 * `20261211045912_whatsapp_inbox_schema_reconcile.sql`, has both).
 * Writing the wrong one fails, and Supabase does not throw, so it failed
 * silently: an agent's reply never moved the conversation's preview or time.
 *
 * Write `last_message_preview` first; only a column error falls back to
 * `last_message`.
 */
export const CONVERSATION_PREVIEW_COLUMN = "last_message_preview";
const LEGACY_PREVIEW_COLUMN = "last_message";

export function isMissingColumnError(error: { message?: string; code?: string } | null, column: string): boolean {
  if (!error) return false;
  const text = `${error.code ?? ""} ${error.message ?? ""}`;
  return text.includes(column) && /column|schema cache|42703|PGRST204/i.test(text);
}

export async function updateConversationPreview(
  supabase: SupabaseClient,
  conversationId: string,
  body: string,
  at: string,
): Promise<{ ok: boolean }> {
  const preview = String(body ?? "").slice(0, 1000);
  const base = { last_message_at: at, updated_at: at };
  const first = await supabase
    .from("whatsapp_conversations")
    .update({ ...base, [CONVERSATION_PREVIEW_COLUMN]: preview })
    .eq("id", conversationId);
  if (!first.error) return { ok: true };
  if (!isMissingColumnError(first.error, CONVERSATION_PREVIEW_COLUMN)) return { ok: false };

  const second = await supabase
    .from("whatsapp_conversations")
    .update({ ...base, [LEGACY_PREVIEW_COLUMN]: preview })
    .eq("id", conversationId);
  return { ok: !second.error };
}
