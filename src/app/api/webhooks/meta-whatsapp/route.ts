import { after, NextResponse } from "next/server";

import { secretsEqual } from "@/lib/communications/secrets";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/rate-limit";
import { verifyMetaSignature } from "@/lib/whatsapp/meta-cloud";
import { runBotJobs, type BotJob } from "@/lib/whatsapp/bot/engine";
import { handleMetaWebhookPayload, type WebhookHandleResult } from "@/lib/whatsapp/webhook-handler";
import { isWebhookQueueEnabled, receiveWebhookWithQueue } from "@/lib/whatsapp/webhook-queue";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Meta WhatsApp Cloud API webhook — public by design: Meta calls it with no
 * session or JWT (middleware passes /api/* through untouched). It is
 * protected by Meta's own mechanisms instead:
 *
 * GET  — the "Verify and save" handshake: echo hub.challenge when
 *        hub.mode=subscribe and hub.verify_token equals
 *        META_WHATSAPP_WEBHOOK_VERIFY_TOKEN; otherwise 403.
 * POST — only with a valid X-Hub-Signature-256 (HMAC-SHA256 of the raw body
 *        with META_APP_SECRET). Applies delivery statuses to the outbox and
 *        puts customer messages into the CRM, both idempotent on the wamid.
 *        Answers 200 once handled; 500 only when an inbound message could not
 *        be stored, so Meta redelivers it. With WHATSAPP_WEBHOOK_QUEUE=on the
 *        payload is stored in whatsapp_webhook_events first and a failure is
 *        retried by our own cron, so the answer is 200 (see webhook-queue.ts).
 *
 * Nothing here logs a secret, a token or a message body.
 */
export async function GET(request: Request) {
  const expected = process.env.META_WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim() ?? "";
  if (!expected) {
    return NextResponse.json({ ok: false, error: "Webhook not configured." }, { status: 503 });
  }
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token") ?? "";
  const challenge = url.searchParams.get("hub.challenge") ?? "";
  if (mode === "subscribe" && token && secretsEqual(token, expected) && /^[\w-]{1,200}$/.test(challenge)) {
    return new NextResponse(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
}

export async function POST(request: Request) {
  const rate = checkRateLimit(`meta-webhook:${getClientIp(request)}`, 600, 60_000);
  if (!rate.ok) return rateLimitResponse(rate.retryAfter);

  const appSecret = process.env.META_APP_SECRET?.trim() ?? "";
  if (!appSecret) {
    return NextResponse.json({ ok: false, error: "Webhook not configured." }, { status: 503 });
  }

  const raw = await request.text();
  if (raw.length > 256_000) {
    return NextResponse.json({ ok: false, error: "Payload too large." }, { status: 413 });
  }
  if (!(await verifyMetaSignature(raw, request.headers.get("x-hub-signature-256"), appSecret))) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = raw ? JSON.parse(raw) : null;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  // Queue on: store the verified payload first, then process. A failure is
  // retried by /api/cron/whatsapp-webhook-events, so Meta gets 200.
  if (isWebhookQueueEnabled()) {
    const queued = await receiveWebhookWithQueue(raw, payload);
    if (queued.mode === "duplicate") {
      console.info("[meta-webhook] duplicate payload", { eventId: queued.eventId, status: queued.status });
      return NextResponse.json({ ok: true, duplicate: true });
    }
    logHandled(queued.result, queued.mode);
    scheduleBot(queued.result.botJobs);
    if (queued.mode === "unqueued" && queued.result.failed) {
      // The store was down too: only Meta's redelivery can save this payload.
      return NextResponse.json({ ok: false, error: "Inbound message not stored; retry." }, { status: 500 });
    }
    return okResponse(queued.result);
  }

  const result = await handleMetaWebhookPayload(payload);
  logHandled(result, "inline");
  scheduleBot(result.botJobs);
  if (result.failed) {
    // Meta retries non-2xx deliveries; everything above is idempotent, so a retry is safe.
    return NextResponse.json({ ok: false, error: "Inbound message not stored; retry." }, { status: 500 });
  }
  return okResponse(result);
}

/**
 * The bot (Gemini can take seconds) runs after Meta has its 200, so a slow
 * model never makes Meta time out and redeliver. Outside a request scope
 * (`after` throws there) it runs without waiting.
 */
function scheduleBot(jobs: BotJob[]) {
  if (!jobs.length) return;
  const run = async () => {
    const outcomes = await runBotJobs(jobs);
    console.info("[meta-webhook] bot", { outcomes: outcomes.map((o) => ("reason" in o ? `${o.status}:${o.reason}` : o.status)) });
  };
  try {
    after(run);
  } catch {
    void run();
  }
}

function okResponse(result: WebhookHandleResult) {
  return NextResponse.json({
    ok: true,
    statuses: result.statuses,
    statusesUpdated: result.statusesUpdated,
    inbound: result.inbound,
  });
}

/** Counts and reason codes only — no phone numbers or message text. */
function logHandled(result: WebhookHandleResult, mode: string) {
  if (!result.statuses && !result.inboundTotal) return;
  console.info("[meta-webhook] handled", {
    mode,
    statuses: result.statuses,
    statusesUpdated: result.statusesUpdated,
    inboundTotal: result.inboundTotal,
    inbound: result.inbound,
    outcomes: result.outcomes,
    failed: result.failed,
    failureReasons: result.failureReasons,
  });
}
