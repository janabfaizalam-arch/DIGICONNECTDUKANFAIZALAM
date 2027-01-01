import "server-only";

import { randomBytes, randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { loadPublishedDefinition } from "@/lib/whatsapp/flows/store";
import { buildMetaFlowPayload, MetaPayloadError } from "@/lib/whatsapp/meta-cloud";
import { sendRecordedSessionMessage } from "@/lib/whatsapp/session-send";

/**
 * Sends the published version of a Flow into a Shared Inbox conversation.
 *
 * Creates a `whatsapp_flow_sessions` row with a fresh 256-bit flow_token
 * first, then the interactive Flow message (flow_action "data_exchange", so
 * Meta asks our endpoint for the first screen). Like any free-form message it
 * only reaches the customer inside the 24-hour service window; outside it Meta
 * rejects the send and the session is marked failed.
 */

export type SendFlowResult =
  | { ok: true; sessionId: string; messageId: string | null }
  | { ok: false; status: number; reason: string };

export function newFlowToken(): string {
  return randomBytes(32).toString("base64url");
}

export async function sendFlowToConversation(input: {
  flowKey: string;
  conversationId: string;
  /** Who asked: "staff:<uuid>" or "bot". Stored on the message, not shown to the customer. */
  requestedBy: string;
  supabase?: SupabaseClient | null;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  now?: Date;
}): Promise<SendFlowResult> {
  const supabase = input.supabase ?? getSupabaseAdmin();
  if (!supabase) return { ok: false, status: 503, reason: "database_unavailable" };
  const env = input.env ?? process.env;
  const now = input.now ?? new Date();

  const definition = await loadPublishedDefinition(supabase, input.flowKey);
  if (!definition) return { ok: false, status: 404, reason: "flow_not_published" };

  const { data: conv } = await supabase
    .from("whatsapp_conversations")
    .select("id, customer_id, wa_id, phone_number")
    .eq("id", input.conversationId)
    .maybeSingle();
  if (!conv) return { ok: false, status: 404, reason: "conversation_not_found" };
  const recipient = String(conv.wa_id || conv.phone_number || "").replace(/\D/g, "");
  if (!recipient) return { ok: false, status: 422, reason: "no_recipient" };

  const { data: optOut } = await supabase
    .from("whatsapp_contact_consents")
    .select("id")
    .eq("phone_number", recipient.length === 12 && recipient.startsWith("91") ? recipient.slice(2) : recipient)
    .eq("consent_status", "opted_out")
    .limit(1)
    .maybeSingle();
  if (optOut) return { ok: false, status: 409, reason: "opted_out" };

  const flowToken = newFlowToken();
  let payload;
  try {
    payload = buildMetaFlowPayload({
      to: recipient,
      body: definition.bodyText,
      flowId: definition.metaFlowId,
      flowToken,
      ctaText: definition.ctaText,
      action: "data_exchange",
      mode: env.WHATSAPP_FLOWS_DRAFT_MODE === "on" ? "draft" : "published",
    });
  } catch (error) {
    if (error instanceof MetaPayloadError) return { ok: false, status: 422, reason: "invalid_flow_definition" };
    throw error;
  }

  const expiresAt = new Date(now.getTime() + definition.sessionTtlMinutes * 60_000).toISOString();
  const sessionId = randomUUID();
  const { error: sessionError } = await supabase
    .from("whatsapp_flow_sessions")
    .insert({
      id: sessionId,
      flow_token: flowToken,
      definition_id: definition.id,
      conversation_id: conv.id,
      status: "sent",
      expires_at: expiresAt,
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    });
  if (sessionError) return { ok: false, status: 500, reason: "session_insert_failed" };

  const sent = await sendRecordedSessionMessage(supabase, {
    conversationId: String(conv.id),
    customerId: conv.customer_id ? String(conv.customer_id) : null,
    recipient,
    payload,
    preview: `[Form] ${definition.name}`,
    messageType: "interactive",
    idempotencyKey: `flow_send:${sessionId}`,
    eventType: "flow_sent",
    senderType: input.requestedBy === "bot" ? "bot" : "system",
    safeMetadata: { source: "whatsapp_flow", flow_key: definition.key, flow_version: definition.version, flow_session_id: sessionId },
    rawMetadata: { requested_by: input.requestedBy.slice(0, 80) },
    env,
    fetchImpl: input.fetchImpl,
    now,
  });

  await supabase
    .from("whatsapp_flow_sessions")
    .update({
      sent_message_id: sent.messageId,
      ...(sent.ok ? {} : { status: "failed" }),
      updated_at: new Date().toISOString(),
    })
    .eq("id", sessionId);

  if (!sent.ok) return { ok: false, status: 502, reason: sent.reason ?? "send_failed" };
  return { ok: true, sessionId, messageId: sent.messageId };
}
