import "server-only";

import { applyProviderDeliveryEvent } from "@/lib/communications/delivery-status";
import { WHATSAPP_PROVIDER } from "@/lib/communications/provider-adapter";
import { recordInboundWhatsAppMessage } from "@/lib/crm/whatsapp-inbound";
import { parseMetaInboundMessages, parseMetaStatusEvents, type MetaInboundMessage } from "@/lib/whatsapp/meta-cloud";
import { recordInboundInboxMessage, recordSharedInboxStatusEvent } from "@/lib/whatsapp/inbox-storage";
import { isBotEnabled, type BotJob } from "@/lib/whatsapp/bot/engine";
import { runVleBot } from "@/lib/whatsapp/vle-bot";

/**
 * What one verified Meta webhook payload does, in one place, so the webhook
 * route (inline) and the retry cron (from `whatsapp_webhook_events`) run the
 * same code. Every step is idempotent on Meta's ids (wamid; wamid + status),
 * so running a payload twice is safe.
 */

/**
 * Phone number IDs that were accepted before this module existed, kept as the
 * default so nothing changes when the env var is unset. They are Meta object
 * ids, not credentials. Override with META_WHATSAPP_ALLOWED_PHONE_NUMBER_IDS
 * (comma separated).
 */
const DEFAULT_ALLOWED_PHONE_NUMBER_IDS = ["1303931342795977", "1500996433093294"];

export function allowedPhoneNumberIds(env: NodeJS.ProcessEnv = process.env): Set<string> {
  const fromEnv = String(env.META_WHATSAPP_ALLOWED_PHONE_NUMBER_IDS ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter((v) => /^\d{5,32}$/.test(v));
  const own = env.META_WHATSAPP_PHONE_NUMBER_ID?.trim();
  const waba = env.META_WHATSAPP_WABA_ID?.trim();
  return new Set(
    [...(fromEnv.length ? fromEnv : DEFAULT_ALLOWED_PHONE_NUMBER_IDS), own, waba].filter((v): v is string => Boolean(v)),
  );
}

/**
 * Same rule as before: a message without a recipient id is accepted, one to a
 * known id is accepted, and when META_WHATSAPP_PHONE_NUMBER_ID is not set at
 * all everything is accepted (single-number setups).
 */
export function isOwnInboundMessage(message: MetaInboundMessage, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!message.toPhoneNumberId) return true;
  if (allowedPhoneNumberIds(env).has(message.toPhoneNumberId)) return true;
  return !env.META_WHATSAPP_PHONE_NUMBER_ID?.trim();
}

export type WebhookHandleResult = {
  statuses: number;
  statusesUpdated: number;
  inboundTotal: number;
  inbound: number;
  outcomes: Record<string, number>;
  /** Inbound messages that could not be stored; non-zero means "retry this payload". */
  failed: number;
  /** Reason codes only — never message text or phone numbers. */
  failureReasons: string[];
  /**
   * Newly stored inbound messages for the bot (empty unless
   * WHATSAPP_BOT_ENABLED=on). The caller runs them — after the response on
   * the webhook, inline in the cron.
   */
  botJobs: BotJob[];
};

export async function handleMetaWebhookPayload(
  payload: unknown,
  env: NodeJS.ProcessEnv = process.env,
): Promise<WebhookHandleResult> {
  const statuses = parseMetaStatusEvents(payload);
  let statusesUpdated = 0;
  for (const event of statuses) {
    const result = await applyProviderDeliveryEvent(WHATSAPP_PROVIDER, {
      providerMessageId: event.messageId,
      providerEventId: `${event.messageId}:${event.status}`,
      deliveryStatus: event.status,
      errorCode: event.errorCode,
      errorMessage: event.errorMessage,
    });
    const inboxStatusResult = await recordSharedInboxStatusEvent(event);
    const inboxUpdated = "messageUpdated" in inboxStatusResult && Boolean(inboxStatusResult.messageUpdated);
    if (result.outboxUpdated || result.otpDeliveryMetaUpdated || inboxUpdated) statusesUpdated += 1;
  }

  const allInbound = parseMetaInboundMessages(payload);
  const inbound = allInbound.filter((message) => isOwnInboundMessage(message, env));

  const outcomes: Record<string, number> = {};
  const failureReasons: string[] = [];
  const botJobs: BotJob[] = [];
  const botOn = isBotEnabled(env);
  let failed = 0;
  for (const message of inbound) {
    // 1. CRM lead pipeline & timeline activity
    const outcome = await recordInboundWhatsAppMessage(message);
    outcomes[outcome.status] = (outcomes[outcome.status] ?? 0) + 1;
    if (outcome.status === "error") {
      failed += 1;
      failureReasons.push(`crm:${outcome.reason}`);
    }
    // 2. Shared Inbox conversation & message
    const inboxOutcome = await recordInboundInboxMessage(message);
    if (!inboxOutcome.ok && inboxOutcome.status === "error") {
      failed += 1;
      failureReasons.push(`inbox:${inboxOutcome.reason}`);
    } else if (inboxOutcome.ok && inboxOutcome.status === "created") {
      if (botOn) {
        // 3a. V2 bot (WHATSAPP_BOT_ENABLED=on) runs after the response. It
        // replaces the VLE bot so a customer never gets two answers.
        botJobs.push({ message, conversationId: inboxOutcome.conversationId });
      } else {
        // 3b. VLE bot: instant answer and guide to partner signup. Only for a
        // message stored just now (not a redelivery); it never throws.
        await runVleBot({
          message,
          conversationId: inboxOutcome.conversationId,
          isNewConversation: inboxOutcome.isNewConversation,
        });
      }
    }
  }

  return {
    statuses: statuses.length,
    statusesUpdated,
    inboundTotal: allInbound.length,
    inbound: inbound.length,
    outcomes,
    failed,
    failureReasons: failureReasons.slice(0, 20),
    botJobs,
  };
}
