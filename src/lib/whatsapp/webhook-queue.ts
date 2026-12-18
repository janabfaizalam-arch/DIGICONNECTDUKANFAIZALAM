import "server-only";

import { createHash, randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import { createOpsAlert } from "@/lib/automation/alerts";
import { computeBackoffSeconds } from "@/lib/communications/comms-core";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { runBotJobs } from "@/lib/whatsapp/bot/engine";
import { handleMetaWebhookPayload, type WebhookHandleResult } from "@/lib/whatsapp/webhook-handler";

/**
 * Durable inbound webhook queue (`whatsapp_webhook_events`).
 *
 * With WHATSAPP_WEBHOOK_QUEUE=on the webhook route stores each verified
 * payload first (status `processing`, short lease), processes it inline as
 * before, then marks it `processed` or `failed` with a backoff. The cron
 * `/api/cron/whatsapp-webhook-events` retries `failed` rows and rows whose
 * lease ran out, up to `max_attempts`, then marks them `dead` and tells the
 * admins. With the flag off none of this runs and the route behaves exactly
 * as it did before.
 */

export const WEBHOOK_INLINE_LEASE_SECONDS = 90;
export const WEBHOOK_RETENTION_DAYS = 30;

export function isWebhookQueueEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return String(env.WHATSAPP_WEBHOOK_QUEUE ?? "").trim().toLowerCase() === "on";
}

export function payloadSha256(raw: string): string {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

export type PersistResult =
  | { ok: true; id: string; duplicate: false }
  | { ok: true; id: string | null; duplicate: true; status: string | null }
  | { ok: false; reason: string };

function isUniqueViolation(error: { code?: string; message?: string } | null): boolean {
  return Boolean(error && /23505|duplicate|unique/i.test(`${error.code ?? ""} ${error.message ?? ""}`));
}

/** Store a verified payload before processing it. The body hash makes a byte-identical redelivery a duplicate. */
export async function persistWebhookEvent(
  raw: string,
  payload: unknown,
  options: { supabase?: SupabaseClient | null; owner?: string; now?: Date } = {},
): Promise<PersistResult> {
  const supabase = options.supabase ?? getSupabaseAdmin();
  if (!supabase) return { ok: false, reason: "supabase_unavailable" };
  const now = options.now ?? new Date();
  const sha = payloadSha256(raw);
  const id = randomUUID();

  const { data, error } = await supabase
    .from("whatsapp_webhook_events")
    .insert({
      id,
      payload_sha256: sha,
      payload,
      status: "processing",
      attempts: 1,
      processing_owner: options.owner ?? `inline:${randomUUID()}`,
      processing_lease_until: new Date(now.getTime() + WEBHOOK_INLINE_LEASE_SECONDS * 1000).toISOString(),
      received_at: now.toISOString(),
      updated_at: now.toISOString(),
    })
    .select("id")
    .single();

  if (!error && data) return { ok: true, id, duplicate: false };
  if (isUniqueViolation(error)) {
    const { data: existing } = await supabase
      .from("whatsapp_webhook_events")
      .select("id, status")
      .eq("payload_sha256", sha)
      .maybeSingle();
    return {
      ok: true,
      id: existing?.id ? String(existing.id) : null,
      duplicate: true,
      status: existing?.status ? String(existing.status) : null,
    };
  }
  return { ok: false, reason: "insert_failed" };
}

function summaryOf(result: WebhookHandleResult) {
  return {
    statuses: result.statuses,
    statusesUpdated: result.statusesUpdated,
    inboundTotal: result.inboundTotal,
    inbound: result.inbound,
    outcomes: result.outcomes,
    failed: result.failed,
  };
}

/**
 * Record how processing went. Only the owner that holds the row may finish it,
 * so a slow inline run cannot overwrite a cron retry that took over.
 */
export async function finishWebhookEvent(
  supabase: SupabaseClient,
  input: { id: string; owner: string; attempts: number; maxAttempts?: number; result: WebhookHandleResult; now?: Date },
): Promise<{ ok: boolean; dead: boolean }> {
  const now = input.now ?? new Date();
  const base = {
    processing_owner: null,
    processing_lease_until: null,
    summary: summaryOf(input.result),
    updated_at: now.toISOString(),
  };
  let patch: Record<string, unknown>;
  let dead = false;
  if (input.result.failed === 0) {
    patch = { ...base, status: "processed", processed_at: now.toISOString(), last_error: null, next_attempt_at: null };
  } else {
    dead = input.attempts >= (input.maxAttempts ?? 8);
    patch = {
      ...base,
      status: dead ? "dead" : "failed",
      last_error: input.result.failureReasons.join(",").slice(0, 500) || "unknown",
      next_attempt_at: dead
        ? null
        : new Date(now.getTime() + computeBackoffSeconds(input.attempts, 30, 3600) * 1000).toISOString(),
    };
  }
  const { error } = await supabase
    .from("whatsapp_webhook_events")
    .update(patch)
    .eq("id", input.id)
    .eq("processing_owner", input.owner);
  return { ok: !error, dead };
}

async function reportDead(id: string, reason: string) {
  console.error("[whatsapp-webhook-queue] event dead", { id, reason });
  await createOpsAlert({
    alertType: "whatsapp_webhook_dead",
    severity: "critical",
    title: "WhatsApp message could not be stored",
    safeSummary: `A WhatsApp webhook event failed after all retries (${reason.slice(0, 200) || "unknown"}).`,
    relatedEntityType: "whatsapp_webhook_event",
    relatedEntityId: id,
    idempotencyParts: [id],
  }).catch(() => undefined);
}

export type InlineOutcome =
  | { mode: "processed" | "failed_queued"; eventId: string; result: WebhookHandleResult }
  | { mode: "duplicate"; eventId: string | null; status: string | null }
  | { mode: "unqueued"; result: WebhookHandleResult };

/**
 * The webhook route's path with the queue on. If the store itself is down the
 * payload is processed anyway (`unqueued`) and the route falls back to the
 * old answer — 500 on failure — so Meta's redelivery still covers it.
 */
export async function receiveWebhookWithQueue(
  raw: string,
  payload: unknown,
  options: { supabase?: SupabaseClient | null; env?: NodeJS.ProcessEnv } = {},
): Promise<InlineOutcome> {
  const supabase = options.supabase ?? getSupabaseAdmin();
  const owner = `inline:${randomUUID()}`;
  const stored = supabase ? await persistWebhookEvent(raw, payload, { supabase, owner }) : null;

  if (!stored || !stored.ok || !supabase) {
    return { mode: "unqueued", result: await handleMetaWebhookPayload(payload, options.env) };
  }
  if (stored.duplicate) {
    return { mode: "duplicate", eventId: stored.id, status: stored.status };
  }

  const result = await handleMetaWebhookPayload(payload, options.env);
  const finished = await finishWebhookEvent(supabase, { id: stored.id, owner, attempts: 1, result });
  if (finished.dead) await reportDead(stored.id, result.failureReasons.join(","));
  return { mode: result.failed ? "failed_queued" : "processed", eventId: stored.id, result };
}

export type DrainSummary = {
  claimed: number;
  processed: number;
  failed: number;
  dead: number;
  purged: number;
  error?: string;
};

/** Cron: retry failed / abandoned events, then purge old processed ones. */
export async function drainWebhookEvents(
  input: { batchSize?: number; timeBudgetMs?: number; supabase?: SupabaseClient | null; env?: NodeJS.ProcessEnv } = {},
): Promise<DrainSummary> {
  const summary: DrainSummary = { claimed: 0, processed: 0, failed: 0, dead: 0, purged: 0 };
  const supabase = input.supabase ?? getSupabaseAdmin();
  if (!supabase) return { ...summary, error: "supabase_unavailable" };

  const started = Date.now();
  const budget = input.timeBudgetMs ?? 20_000;
  const owner = `cron:${randomUUID()}`;

  const claim = await supabase.rpc("claim_whatsapp_webhook_events", {
    p_batch_size: input.batchSize ?? 10,
    p_worker_id: owner,
    p_lease_seconds: 120,
  });
  if (claim.error) return { ...summary, error: "claim_failed" };

  const rows = (Array.isArray(claim.data) ? claim.data : []) as Array<{
    id: string;
    payload: unknown;
    attempts: number;
    max_attempts: number;
  }>;
  summary.claimed = rows.length;

  for (const row of rows) {
    // Out of time: leave the rest claimed; their lease expires and the next run takes them.
    if (Date.now() - started > budget) break;
    const result = await handleMetaWebhookPayload(row.payload, input.env);
    // No response to hurry here: the bot answers retried messages inline (it skips stale ones itself).
    if (result.botJobs.length) await runBotJobs(result.botJobs, { supabase, env: input.env });
    const finished = await finishWebhookEvent(supabase, {
      id: String(row.id),
      owner,
      attempts: Number(row.attempts ?? 1),
      maxAttempts: Number(row.max_attempts ?? 8),
      result,
    });
    if (result.failed === 0) summary.processed += 1;
    else if (finished.dead) {
      summary.dead += 1;
      await reportDead(String(row.id), result.failureReasons.join(","));
    } else summary.failed += 1;
  }

  const cutoff = new Date(Date.now() - WEBHOOK_RETENTION_DAYS * 86_400_000).toISOString();
  const purge = await supabase
    .from("whatsapp_webhook_events")
    .delete({ count: "exact" })
    .eq("status", "processed")
    .lt("processed_at", cutoff);
  if (!purge.error) summary.purged = purge.count ?? 0;

  return summary;
}
