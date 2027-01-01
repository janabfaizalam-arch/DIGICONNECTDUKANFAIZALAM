import { NextResponse } from "next/server";

import { resolveCommsCronSecret, secretsEqual } from "@/lib/communications/secrets";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/rate-limit";
import { drainWebhookEvents, isWebhookQueueEnabled } from "@/lib/whatsapp/webhook-queue";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Retries stored Meta webhook payloads that failed or were abandoned, and
 * purges processed ones after 30 days (src/lib/whatsapp/webhook-queue.ts).
 *
 * Auth: Authorization: Bearer <COMMS_CRON_SECRET|CRON_SECRET>, as for
 * /api/cron/comms-outbox. While WHATSAPP_WEBHOOK_QUEUE is not "on" it answers
 * 200 without touching the database, so the schedule is harmless before the
 * migration is applied.
 */
export async function GET(request: Request) {
  return run(request);
}

export async function POST(request: Request) {
  return run(request);
}

async function run(request: Request) {
  const rate = checkRateLimit(`wa-webhook-cron:${getClientIp(request)}`, 30, 60_000);
  if (!rate.ok) return rateLimitResponse(rate.retryAfter);

  const url = new URL(request.url);
  if (url.searchParams.has("secret") || url.searchParams.has("token") || url.searchParams.has("key")) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const resolved = resolveCommsCronSecret();
  if (!resolved.ok) {
    return NextResponse.json({ ok: false, error: "Scheduler not configured." }, { status: 503 });
  }
  const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") || "");
  const provided = match?.[1] ?? "";
  if (!provided || !secretsEqual(provided, resolved.secret)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  if (!isWebhookQueueEnabled()) {
    return NextResponse.json({ ok: true, skipped: "queue_disabled" });
  }

  const summary = await drainWebhookEvents({ batchSize: 10, timeBudgetMs: 20_000 });
  console.info("[wa-webhook-cron] drained", summary);
  if (summary.error) {
    return NextResponse.json({ ok: false, error: summary.error, summary }, { status: 500 });
  }
  return NextResponse.json({ ok: true, summary });
}
