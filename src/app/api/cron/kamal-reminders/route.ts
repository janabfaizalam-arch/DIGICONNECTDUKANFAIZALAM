import { NextResponse } from "next/server";

import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { runKamalReminders } from "@/lib/whatsapp/kamal-reminders";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Every 5 minutes: a gentle nudge for CM KAMAL forms left half-way. */
export async function GET(request: Request) {
  const expected = process.env.CRON_SECRET;
  if (!expected) {
    return NextResponse.json({ message: "CRON_SECRET is not configured." }, { status: 500 });
  }
  if (request.headers.get("authorization") !== `Bearer ${expected}`) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }
  const supabase = getSupabaseAdmin();
  if (!supabase) return NextResponse.json({ ok: false, skipped: "supabase_unavailable" }, { status: 500 });
  const run = await runKamalReminders(supabase);
  if (run.sent || run.failed) console.info("[cron/kamal-reminders]", run);
  return NextResponse.json({ ok: true, ...run });
}
