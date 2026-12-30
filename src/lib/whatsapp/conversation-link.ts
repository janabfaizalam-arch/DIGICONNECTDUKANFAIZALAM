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
 * Does not create one; `findOrCreateConversationForPhone` does that where it
 * is wanted.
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
    /**
     * Open a thread when the person has none. True where the message actually
     * reached them; false for a send that failed, which is filed against an
     * existing chat but never opens one.
     */
    createIfMissing?: boolean;
  },
): Promise<LinkResult> {
  try {
    const conversationId = input.createIfMissing
      ? await findOrCreateConversationForPhone(supabase, input.recipient)
      : await findConversationForPhone(supabase, input.recipient);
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

/**
 * The conversation for this number, creating one if the business has just
 * messaged somebody who had no thread yet.
 *
 * THIS REVERSES AN EARLIER DECISION, and the earlier one was wrong.
 *
 * The first version of this file refused to create a conversation, reasoning
 * that a notification is not a thread and that a chat nobody can reply to
 * would be noise. Production then said otherwise: 158 messages to 94 people
 * had reached their phones with no chat in the inbox to show it. The operator
 * saw nothing — the exact complaint, twice over.
 *
 * The reasoning was wrong in the way it framed the question. A WhatsApp
 * message that arrives on somebody's phone IS a conversation; it is one from
 * the customer's side the moment they read it, and if they reply, the reply
 * lands in a thread whose history starts blank. Whether the 24-hour window is
 * open decides whether a free-form reply can be sent — not whether the
 * operator is allowed to see what the business said.
 *
 * Only called where a message actually reached the customer. A send that
 * failed is linked to a chat that already exists, but does not open a new
 * one: there is no thread when nothing arrived.
 */
export async function findOrCreateConversationForPhone(
  supabase: SupabaseClient,
  phone: unknown,
): Promise<string | null> {
  const existing = await findConversationForPhone(supabase, phone);
  if (existing) return existing;

  const tail = phoneTail(phone);
  if (tail.length !== 10) return null;

  const digits = String(phone ?? "").replace(/\D/g, "");
  // `wa_id` is how Meta addresses the person, which is always the full
  // international number; `phone_number` follows the ten-digit form the rest
  // of these rows use, so the list and the lookups keep matching.
  const waId = digits.length >= 11 ? digits : `91${tail}`;
  const now = new Date().toISOString();

  const { data, error } = await supabase
    .from("whatsapp_conversations")
    .insert({
      wa_id: waId,
      phone_number: tail,
      /*
        No name, deliberately.

        The obvious candidate is the name in the status update, and it is the
        wrong one. These numbers belong to CSC partners who file applications
        for walk-in customers: production has numbers that received updates
        for two and three different applicants days apart. The name in the
        template is the APPLICANT's, not the phone owner's, so writing it here
        would label a chat with a third party's name — and an operator would
        open it and greet the wrong person.

        Left null, the list shows the number, which is true. The name fills in
        by itself the moment they message in: the webhook writes Meta's
        `profile_name`, which is the phone owner's own WhatsApp name.
      */
      customer_name: null,
      status: "open",
      last_message_at: now,
      // Nothing is unread: the business sent this, nobody is waiting on the
      // operator to read their own message.
      unread_count: 0,
      metadata: { opened_by: "outbound_notification" },
      created_at: now,
      updated_at: now,
    })
    .select("id")
    .maybeSingle();

  if (error || !data?.id) {
    /*
      Two sends to the same new customer can race here, and the loser sees a
      unique-constraint error rather than a row. Looking again is the answer:
      by now the winner's conversation exists.
    */
    return await findConversationForPhone(supabase, phone);
  }

  return String(data.id);
}
