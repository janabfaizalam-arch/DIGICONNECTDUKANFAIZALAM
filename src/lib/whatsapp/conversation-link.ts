import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Putting an outbound message into the customer's chat.
 *
 * Every status update the shop sends — payment received, application
 * submitted, documents required, completed — goes out through the outbox,
 * and the outbox wrote its rows with no `conversation_id` and no
 * `message_body`. The thread reads by `conversation_id`, so none of them
 * ever appeared: 41 messages in a week that the customer got and the
 * operator could not see. "Messages ja rahe hain lekin dikh nahi rahe."
 *
 * Linking them is not cosmetic. An operator looking at a chat was being
 * shown a conversation with its own half missing, and answering on that.
 */

/**
 * The last ten digits, which is how a phone number is matched here.
 *
 * `whatsapp_conversations.phone_number` holds a bare ten-digit number for
 * most rows and a 91-prefixed one for others, because they were written by
 * different code paths over a year. Comparing the tails is what makes a
 * lookup find the row either way, and ten digits is specific enough that two
 * different Indian mobiles cannot collide.
 */
export function phoneTail(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "").slice(-10);
}

/**
 * A line a person can read, from a template and its parameters.
 *
 * The outbox stores the template name and its parameters, never the text
 * Meta renders — that is composed on Meta's side from the approved body. So
 * the thread cannot show the exact words, and pretending otherwise would be
 * inventing them.
 *
 * What it can show is what was actually sent: the parameters, which for
 * these templates are the whole content — the customer's name, the service,
 * the reference and the status. A line of the form "Passport · <reference> ·
 * Documents required" tells the operator what the customer just read. An
 * empty bubble does not.
 */
export function describeTemplateSend(templateName: string, params: unknown): string {
  const list = Array.isArray(params) ? params.map((p) => String(p ?? "").trim()).filter(Boolean) : [];
  if (list.length) return list.join(" · ");
  return templateName ? `Sent template: ${templateName}` : "Sent a WhatsApp template";
}

type LinkResult = { linked: boolean; conversationId: string | null };

/**
 * Find the conversation this number is already talking in, if any.
 *
 * Deliberately does NOT create one. A conversation row means "there is a
 * thread with this person"; a status update to somebody who has never
 * messaged the business is not a thread, and inventing one would fill the
 * inbox with chats nobody can reply to — the 24-hour window would be shut
 * on every one of them.
 */
export async function findConversationForPhone(
  supabase: SupabaseClient,
  phone: unknown,
): Promise<string | null> {
  const tail = phoneTail(phone);
  if (tail.length !== 10) return null;

  const { data } = await supabase
    .from("whatsapp_conversations")
    .select("id, phone_number, wa_id, last_message_at")
    .or(`phone_number.like.%${tail},wa_id.like.%${tail}`)
    .order("last_message_at", { ascending: false })
    .limit(1);

  const row = Array.isArray(data) ? data[0] : null;
  return row?.id ? String(row.id) : null;
}

/**
 * Attach an already-written outbox row to its chat, and give it words.
 *
 * Called after the row exists rather than folded into the insert, because
 * the outbox's insert is shared by email and SMS too, and only WhatsApp has
 * conversations. Failures here are swallowed: a status update that reached
 * the customer must not be reported as failed because the panel could not
 * file it.
 */
export async function linkOutboundToConversation(
  supabase: SupabaseClient,
  input: {
    messageId: string;
    recipient: unknown;
    templateName?: string | null;
    templateParams?: unknown;
    sentAt?: string | null;
  },
): Promise<LinkResult> {
  try {
    const conversationId = await findConversationForPhone(supabase, input.recipient);
    if (!conversationId) return { linked: false, conversationId: null };

    const body = describeTemplateSend(String(input.templateName ?? ""), input.templateParams);
    const when = input.sentAt || new Date().toISOString();

    await supabase
      .from("whatsapp_messages")
      .update({
        conversation_id: conversationId,
        direction: "outbound",
        message_type: "template",
        message_body: body,
        sender_type: "system",
        timestamp: when,
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.messageId);

    /*
      The chat list orders by `last_message_at`, so a status update that did
      not touch it would appear inside the thread while the list still showed
      an older line — two screens disagreeing about the same chat.
    */
    await supabase
      .from("whatsapp_conversations")
      .update({
        last_message: body.slice(0, 1000),
        last_message_preview: body.slice(0, 1000),
        last_message_at: when,
        updated_at: new Date().toISOString(),
      })
      .eq("id", conversationId);

    return { linked: true, conversationId };
  } catch {
    return { linked: false, conversationId: null };
  }
}
