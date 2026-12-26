import "server-only";

import { randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import { updateConversationPreview } from "@/lib/whatsapp/conversation-columns";
import { loadMetaConfig, postMetaMessage, type MetaMessagePayload } from "@/lib/whatsapp/meta-cloud";

/**
 * Sends one free-form (24-hour window) message into a Shared Inbox
 * conversation and records it in `whatsapp_messages` first, so the inbox
 * shows it whether or not Meta accepts it. Used by the bot and by Flows.
 * The idempotency key makes a retry of the same logical send a no-op insert
 * failure instead of a second message.
 */
export type SessionSendInput = {
  conversationId: string;
  customerId: string | null;
  recipient: string;
  payload: MetaMessagePayload;
  preview: string;
  messageType: string;
  idempotencyKey: string;
  eventType: string;
  senderType: "bot" | "system";
  safeMetadata?: Record<string, unknown>;
  rawMetadata?: Record<string, unknown>;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  now?: Date;
};

export type SessionSendResult = { ok: boolean; messageId: string | null; providerMessageId?: string | null; reason?: string };

export async function sendRecordedSessionMessage(supabase: SupabaseClient, input: SessionSendInput): Promise<SessionSendResult> {
  const config = loadMetaConfig(input.env ?? process.env);
  if (!config.ok) return { ok: false, messageId: null, reason: config.code };

  const id = randomUUID();
  const at = (input.now ?? new Date()).toISOString();
  const { error: insertError } = await supabase.from("whatsapp_messages").insert({
    id,
    conversation_id: input.conversationId,
    customer_id: input.customerId,
    idempotency_key: input.idempotencyKey.slice(0, 240),
    channel: "whatsapp",
    event_type: input.eventType,
    provider: "meta",
    classification: "transactional",
    direction: "outbound",
    message_type: input.messageType,
    message_body: input.preview.slice(0, 4096),
    status: "processing",
    message_status: "processing",
    sender_type: input.senderType,
    recipient: input.recipient,
    timestamp: at,
    raw_metadata: input.rawMetadata ?? {},
    safe_metadata: input.safeMetadata ?? {},
    created_at: at,
    updated_at: at,
  });
  if (insertError) return { ok: false, messageId: null, reason: "outbound_insert_failed" };

  const outcome = await postMetaMessage(config.config, input.payload, { fetchImpl: input.fetchImpl, timeoutMs: 12_000 });
  const done = new Date().toISOString();
  if (outcome.ok) {
    await supabase
      .from("whatsapp_messages")
      .update({
        status: "sent",
        message_status: "sent",
        meta_message_id: outcome.messageId,
        provider_message_id: outcome.messageId,
        sent_at: done,
        attempt_count: 1,
        last_attempt_at: done,
        updated_at: done,
      })
      .eq("id", id);
    await updateConversationPreview(supabase, input.conversationId, input.preview, done);
    return { ok: true, messageId: id, providerMessageId: outcome.messageId };
  }
  await supabase
    .from("whatsapp_messages")
    .update({
      status: "failed",
      message_status: "failed",
      failure_code: outcome.code,
      error_details: `${outcome.code}${outcome.metaCode ? ` (${outcome.metaCode})` : ""}`,
      failed_at: done,
      attempt_count: 1,
      last_attempt_at: done,
      updated_at: done,
    })
    .eq("id", id);
  return { ok: false, messageId: id, reason: outcome.code };
}
