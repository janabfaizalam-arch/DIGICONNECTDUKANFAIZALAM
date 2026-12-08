import { NextResponse } from "next/server";

import { drainOutboxAfterResponse } from "@/lib/communications/drain-now";
import { secretsEqual } from "@/lib/communications/secrets";
import { runPartnerDailyBroadcast } from "@/lib/whatsapp/partner-daily-broadcast";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * The daily message to every active DC partner. Scheduled in vercel.json for
 * 03:30 UTC, which is 09:00 IST.
 *
 * Auth: `Authorization: Bearer <CRON_SECRET>` only — what Vercel Cron sends.
 *
 * Sends nothing unless PARTNER_DAILY_GREETING_TEMPLATE names a template Meta
 * has approved. Clearing that variable in the Vercel dashboard stops the send
 * on the next run with no deploy, which is the brake a daily send to the whole
 * partner list needs to have.
 */
export async function GET(request: Request) {
  const expected = process.env.CRON_SECRET?.trim();
  if (!expected) {
    return NextResponse.json({ message: "CRON_SECRET is not configured." }, { status: 503 });
  }
  const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") || "");
  if (!match || !secretsEqual(match[1], expected)) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const summary = await runPartnerDailyBroadcast();

  if (!summary.ok) {
    // Not an incident when it is simply switched off; everything else is.
    const off = summary.code === "not_configured";
    console[off ? "info" : "error"]("[partner-daily] not sent", summary);
    return NextResponse.json(summary, { status: off ? 200 : 500 });
  }

  console.info("[partner-daily] queued", summary);

  // 9am means 9am, not 9am plus however long until the next drain.
  if (summary.queued > 0) drainOutboxAfterResponse(`partner-daily:${summary.day}`);

  return NextResponse.json(summary);
}
