import "server-only";

import { randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import { getApplicationStatusLabel } from "@/lib/application-status";
import { getSiteUrl } from "@/lib/site-url";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { askGemini } from "@/lib/whatsapp/bot/ai-responder";
import { detectIntent, matchServiceByText, type BotIntent } from "@/lib/whatsapp/bot/intents";
import {
  aiTextReply,
  applicationStatusReply,
  fallbackReply,
  handoverReply,
  menuReply,
  serviceDetailReply,
  servicesListReply,
  thanksReply,
  welcomeReply,
  type BotApplication,
  type BotReply,
  type BotService,
} from "@/lib/whatsapp/bot/replies";
import { sendFlowToConversation } from "@/lib/whatsapp/flows/send";
import { MetaPayloadError, type MetaInboundMessage } from "@/lib/whatsapp/meta-cloud";
import { sendRecordedSessionMessage } from "@/lib/whatsapp/session-send";

/**
 * The WhatsApp bot: rules first, Gemini for the rest, a person whenever in doubt.
 *
 * Runs after an inbound message is stored in the Shared Inbox (never before,
 * so the team always sees what the customer wrote). Off unless
 * WHATSAPP_BOT_ENABLED=on; Gemini additionally needs WHATSAPP_AI_ENABLED=on.
 * WHATSAPP_BOT_TEST_NUMBERS (comma separated wa_ids) limits it to those
 * numbers for a staged rollout.
 *
 * It stays quiet when:
 * - a person owns the chat (bot_state handed_over, or staff replied in the last 12 h),
 * - the chat is paused, the message is a STOP/START keyword, a Flow submission,
 *   a reaction/system/unsupported message, or older than 15 minutes (a late retry),
 * - it already sent 8 messages in that chat in the last hour.
 *
 * One `whatsapp_bot_interactions` row per inbound wamid is claimed first, so a
 * redelivered webhook or a cron retry can never make it answer twice.
 * Nothing here throws: a bot failure must not fail the webhook.
 */

export const BOT_STAFF_QUIET_HOURS = 12;
export const BOT_MAX_REPLIES_PER_HOUR = 8;
export const BOT_STALE_MESSAGE_MINUTES = 15;
const UNKNOWN_BEFORE_HANDOVER = 2;
const SKIP_TYPES = new Set(["reaction", "system", "unsupported", "unknown", "order", "ephemeral"]);

export function isBotEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return String(env.WHATSAPP_BOT_ENABLED ?? "").trim().toLowerCase() === "on";
}

export function isAiEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return String(env.WHATSAPP_AI_ENABLED ?? "").trim().toLowerCase() === "on" && Boolean(env.GEMINI_API_KEY?.trim());
}

function testNumbers(env: NodeJS.ProcessEnv): Set<string> | null {
  const list = String(env.WHATSAPP_BOT_TEST_NUMBERS ?? "")
    .split(",")
    .map((v) => v.replace(/\D/g, ""))
    .filter(Boolean);
  return list.length ? new Set(list) : null;
}

function aiDailyLimit(env: NodeJS.ProcessEnv): number {
  const n = Number(env.WHATSAPP_AI_DAILY_LIMIT);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 200;
}

export type BotJob = { message: MetaInboundMessage; conversationId: string };

export type BotOutcome =
  | { status: "skipped"; reason: string }
  | { status: "replied" | "handed_over"; intent: string; source: "rule" | "ai" | "fallback" }
  | { status: "failed"; reason: string };

export type BotDeps = {
  supabase?: SupabaseClient | null;
  env?: NodeJS.ProcessEnv;
  now?: Date;
  fetchImpl?: typeof fetch;
  loadServices?: () => Promise<BotService[]>;
  ai?: typeof askGemini;
  /** Key of the published Flow for a service slug, if any (Phase 5 service Flows). */
  findServiceFlow?: (supabase: SupabaseClient, serviceSlug: string) => Promise<string | null>;
  sendFlow?: typeof sendFlowToConversation;
};

async function defaultFindServiceFlow(supabase: SupabaseClient, serviceSlug: string): Promise<string | null> {
  const { data } = await supabase
    .from("whatsapp_flow_definitions")
    .select("key")
    .eq("service_slug", serviceSlug)
    .eq("status", "published")
    .limit(1);
  const key = Array.isArray(data) && data[0]?.key ? String(data[0].key) : null;
  return key;
}

/* ── catalogue ─────────────────────────────────────────────────────────── */

let catalogueCache: { at: number; services: BotService[] } | null = null;

async function defaultLoadServices(): Promise<BotService[]> {
  if (catalogueCache && Date.now() - catalogueCache.at < 10 * 60_000) return catalogueCache.services;
  const { getPublicServices } = await import("@/lib/services");
  const items = await getPublicServices();
  const services = items.map((s) => ({
    slug: s.slug,
    title: s.title,
    shortDescription: s.shortDescription ?? "",
    priceLabel: s.priceLabel ?? "",
    amount: Number(s.amount) || 0,
    documents: Array.isArray(s.documents) ? s.documents.filter((d) => typeof d === "string") : [],
  }));
  catalogueCache = { at: Date.now(), services };
  return services;
}

/** Test helper. */
export function __resetBotCatalogueCache() {
  catalogueCache = null;
}

/* ── helpers ───────────────────────────────────────────────────────────── */

function localMobile(waId: string): string {
  const digits = waId.replace(/\D/g, "");
  return digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
}

async function loadApplications(supabase: SupabaseClient, waId: string): Promise<BotApplication[]> {
  const mobile = localMobile(waId);
  if (!/^[6-9]\d{9}$/.test(mobile)) return [];
  const { data } = await supabase
    .from("applications")
    .select("service_name, status, updated_at")
    .eq("customer_mobile_normalized", mobile)
    .order("updated_at", { ascending: false })
    .limit(3);
  return (Array.isArray(data) ? data : []).map((row: Record<string, unknown>) => ({
    serviceName: String(row.service_name ?? "Service").slice(0, 60),
    statusLabel: getApplicationStatusLabel(row.status),
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  }));
}

async function aiCallsToday(supabase: SupabaseClient, now: Date): Promise<number> {
  // IST day boundary (UTC+5:30).
  const ist = new Date(now.getTime() + 330 * 60_000);
  const startUtc = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 330 * 60_000);
  const { count } = await supabase
    .from("whatsapp_bot_interactions")
    .select("id", { count: "exact", head: true })
    .eq("source", "ai")
    .gte("created_at", startUtc.toISOString());
  return Number(count ?? 0);
}

async function sendBotReply(
  supabase: SupabaseClient,
  input: { job: BotJob; reply: BotReply; env: NodeJS.ProcessEnv; now: Date; fetchImpl?: typeof fetch; customerId: string | null },
): Promise<{ ok: boolean; messageId: string | null; reason?: string }> {
  const result = await sendRecordedSessionMessage(supabase, {
    conversationId: input.job.conversationId,
    customerId: input.customerId,
    recipient: input.job.message.from,
    payload: input.reply.payload,
    preview: input.reply.preview,
    messageType: input.reply.messageType,
    idempotencyKey: `bot_reply:${input.job.message.messageId}`,
    eventType: "bot_reply",
    senderType: "bot",
    rawMetadata: { in_reply_to: input.job.message.messageId },
    safeMetadata: { source: "whatsapp_bot" },
    env: input.env,
    fetchImpl: input.fetchImpl,
    now: input.now,
  });
  return { ok: result.ok, messageId: result.messageId, reason: result.reason };
}

/* ── the bot ───────────────────────────────────────────────────────────── */

type Decision = {
  reply: BotReply | null;
  intent: string;
  source: "rule" | "ai" | "fallback";
  handover?: string;
  confidence?: number;
  flags?: string[];
  model?: string;
  latencyMs?: number;
  unknownCount: number;
  /** Send this service's Flow instead of the text reply (the reply stays as the fallback). */
  serviceSlug?: string;
};

export async function runWhatsAppBot(job: BotJob, deps: BotDeps = {}): Promise<BotOutcome> {
  const env = deps.env ?? process.env;
  if (!isBotEnabled(env)) return { status: "skipped", reason: "disabled" };
  const message = job.message;
  const allow = testNumbers(env);
  if (allow && !allow.has(message.from.replace(/\D/g, ""))) return { status: "skipped", reason: "not_in_test_numbers" };
  if (message.flowResponse) return { status: "skipped", reason: "flow_submission" };
  if (SKIP_TYPES.has(message.type)) return { status: "skipped", reason: `type_${message.type}` };

  const now = deps.now ?? new Date();
  const sentAt = message.timestamp ? Number(message.timestamp) * 1000 : now.getTime();
  if (now.getTime() - sentAt > BOT_STALE_MESSAGE_MINUTES * 60_000) return { status: "skipped", reason: "stale" };

  const detected = detectIntent({ text: message.text, replyId: message.replyId, type: message.type });
  if (detected.intent === "opt_out" || detected.intent === "opt_in") {
    return { status: "skipped", reason: detected.intent };
  }

  const supabase = deps.supabase ?? getSupabaseAdmin();
  if (!supabase) return { status: "failed", reason: "supabase_unavailable" };

  // Claim this inbound message. A second delivery stops here.
  const interactionId = randomUUID();
  const claim = await supabase.from("whatsapp_bot_interactions").insert({
    id: interactionId,
    conversation_id: job.conversationId,
    inbound_meta_message_id: message.messageId,
    status: "processing",
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
  });
  if (claim.error) {
    const duplicate = /23505|duplicate|unique/i.test(`${claim.error.code ?? ""} ${claim.error.message ?? ""}`);
    return duplicate ? { status: "skipped", reason: "duplicate" } : { status: "failed", reason: "claim_failed" };
  }

  const finish = async (patch: Record<string, unknown>) => {
    await supabase
      .from("whatsapp_bot_interactions")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", interactionId);
  };

  try {
    const { data: conv } = await supabase
      .from("whatsapp_conversations")
      .select("id, customer_id, customer_name, status, bot_state, bot_paused_until, bot_context")
      .eq("id", job.conversationId)
      .maybeSingle();
    if (!conv) {
      await finish({ status: "skipped", skip_reason: "no_conversation", intent: detected.intent });
      return { status: "skipped", reason: "no_conversation" };
    }

    const skip = async (reason: string): Promise<BotOutcome> => {
      await finish({ status: "skipped", skip_reason: reason, intent: detected.intent });
      return { status: "skipped", reason };
    };

    const state = String(conv.bot_state ?? "active");
    if (state === "handed_over") return skip("human_owns");
    if (state === "paused" && (!conv.bot_paused_until || Date.parse(String(conv.bot_paused_until)) > now.getTime())) {
      return skip("paused");
    }

    const since = new Date(now.getTime() - BOT_STAFF_QUIET_HOURS * 3_600_000).toISOString();
    const { data: staff } = await supabase
      .from("whatsapp_messages")
      .select("id")
      .eq("conversation_id", job.conversationId)
      .eq("direction", "outbound")
      .eq("sender_type", "staff")
      .gte("created_at", since)
      .limit(1);
    if (Array.isArray(staff) && staff.length) return skip("agent_active");

    const hourAgo = new Date(now.getTime() - 3_600_000).toISOString();
    const { count: recentBot } = await supabase
      .from("whatsapp_messages")
      .select("id", { count: "exact", head: true })
      .eq("conversation_id", job.conversationId)
      .eq("sender_type", "bot")
      .gte("created_at", hourAgo);
    if (Number(recentBot ?? 0) >= BOT_MAX_REPLIES_PER_HOUR) return skip("rate_limited");

    const context = (conv.bot_context && typeof conv.bot_context === "object" ? conv.bot_context : {}) as Record<
      string,
      unknown
    >;
    const unknownCount = Math.max(0, Number(context.unknown_count) || 0);
    const to = message.from;
    const siteUrl = getSiteUrl().replace(/\/$/, "");
    const loadServices = deps.loadServices ?? defaultLoadServices;
    const name = message.profileName ?? (conv.customer_name ? String(conv.customer_name) : null);

    const decide = async (): Promise<Decision> => {
      const rule = (intent: BotIntent | string, reply: BotReply | null, handover?: string): Decision => ({
        reply,
        intent,
        source: "rule",
        handover,
        unknownCount: 0,
      });
      switch (detected.intent) {
        case "greeting":
          return rule("greeting", welcomeReply(to, name));
        case "menu":
          return rule("menu", menuReply(to));
        case "services":
          return rule("services", servicesListReply(to, await loadServices(), siteUrl));
        case "service_detail": {
          const services = await loadServices();
          const found = services.find((s) => s.slug === detected.serviceSlug);
          return found
            ? { ...rule("service_detail", serviceDetailReply(to, found, siteUrl)), serviceSlug: found.slug }
            : rule("services", servicesListReply(to, services, siteUrl));
        }
        case "application_status":
          return rule("application_status", applicationStatusReply(to, await loadApplications(supabase, to), siteUrl));
        case "human":
          return rule("human", handoverReply(to, "requested"), "customer_requested");
        case "complaint":
          return rule("complaint", handoverReply(to, "complaint"), "complaint");
        case "thanks":
          return rule("thanks", thanksReply(to));
        default:
          break;
      }

      const services = await loadServices();
      const byName = message.text ? matchServiceByText(message.text, services) : null;
      if (byName) return { ...rule("service_detail", serviceDetailReply(to, byName, siteUrl)), serviceSlug: byName.slug };

      if (message.text && isAiEnabled(env) && (await aiCallsToday(supabase, now)) < aiDailyLimit(env)) {
        const ai = await (deps.ai ?? askGemini)({ customerText: message.text, services, siteUrl, env });
        if (ai.ok) {
          const common = {
            source: "ai" as const,
            intent: ai.intent,
            confidence: ai.confidence,
            flags: ai.flags,
            model: ai.model,
            latencyMs: ai.latencyMs,
          };
          if (ai.action === "reply") return { ...common, reply: aiTextReply(to, ai.reply), unknownCount: 0 };
          return { ...common, reply: handoverReply(to, "ai_unsure"), handover: `ai_${ai.reason}`, unknownCount: 0 };
        }
        // Gemini down: fall through to the plain fallback; the audit row says why.
      }

      const next = unknownCount + 1;
      if (next >= UNKNOWN_BEFORE_HANDOVER) {
        return { reply: handoverReply(to, "not_understood"), intent: "unknown", source: "fallback", handover: "not_understood", unknownCount: 0 };
      }
      return { reply: fallbackReply(to), intent: "unknown", source: "fallback", unknownCount: next };
    };

    let decision: Decision;
    try {
      decision = await decide();
    } catch (caught) {
      if (caught instanceof MetaPayloadError) {
        // A catalogue row Meta would reject (e.g. no title): plain fallback instead.
        decision = { reply: fallbackReply(to), intent: detected.intent, source: "fallback", unknownCount };
      } else {
        throw caught;
      }
    }

    // A service with a published Flow gets the form; any failure falls back to the text reply.
    let flowSent: { ok: boolean; messageId: string | null; reason?: string } | null = null;
    if (decision.serviceSlug && !decision.handover) {
      const flowKey = await (deps.findServiceFlow ?? defaultFindServiceFlow)(supabase, decision.serviceSlug).catch(() => null);
      if (flowKey) {
        const result = await (deps.sendFlow ?? sendFlowToConversation)({
          flowKey,
          conversationId: job.conversationId,
          requestedBy: "bot",
          supabase,
          env,
          fetchImpl: deps.fetchImpl,
          now,
        }).catch(() => null);
        if (result?.ok) {
          flowSent = { ok: true, messageId: result.messageId };
          decision.intent = "service_flow";
        }
      }
    }

    const sent = flowSent
      ? flowSent
      : decision.reply
      ? await sendBotReply(supabase, {
          job,
          reply: decision.reply,
          env,
          now,
          fetchImpl: deps.fetchImpl,
          customerId: conv.customer_id ? String(conv.customer_id) : null,
        })
      : { ok: true, messageId: null };

    const convPatch: Record<string, unknown> = {
      bot_context: { ...context, unknown_count: decision.unknownCount, last_intent: decision.intent },
      updated_at: new Date().toISOString(),
    };
    if (decision.handover) {
      Object.assign(convPatch, {
        bot_state: "handed_over",
        handover_reason: decision.handover.slice(0, 60),
        handover_at: now.toISOString(),
        status: "open",
      });
    }
    await supabase.from("whatsapp_conversations").update(convPatch).eq("id", job.conversationId);

    const status = decision.handover ? "handed_over" : sent.ok ? "replied" : "failed";
    await finish({
      status,
      intent: decision.intent.slice(0, 60),
      source: decision.source,
      confidence: decision.confidence ?? null,
      guardrail_flags: decision.flags ?? [],
      ai_model: decision.model ?? null,
      latency_ms: decision.latencyMs ?? null,
      reply_message_id: sent.messageId,
      skip_reason: sent.ok ? null : `send_${sent.reason ?? "failed"}`.slice(0, 60),
    });
    if (status === "failed") return { status: "failed", reason: sent.reason ?? "send_failed" };
    return { status, intent: decision.intent, source: decision.source };
  } catch (caught) {
    console.error("[whatsapp-bot] failed", {
      conversationId: job.conversationId,
      error: caught instanceof Error ? caught.name : "unknown",
    });
    await finish({ status: "failed", skip_reason: "exception", intent: detected.intent }).catch(() => undefined);
    return { status: "failed", reason: "exception" };
  }
}

/** Run jobs one after another (one chat's replies must stay in order). Never throws. */
export async function runBotJobs(jobs: BotJob[], deps: BotDeps = {}): Promise<BotOutcome[]> {
  const out: BotOutcome[] = [];
  for (const job of jobs) {
    try {
      out.push(await runWhatsAppBot(job, deps));
    } catch {
      out.push({ status: "failed", reason: "exception" });
    }
  }
  return out;
}
