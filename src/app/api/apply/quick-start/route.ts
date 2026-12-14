import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";
import { startGuestApplication } from "@/lib/crm/guest-apply";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getSupabaseRouteHandlerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Name + mobile on the apply page → a new customer account, signed in, so
 * the form and payment continue with no signup page. See guest-apply.ts.
 */
export async function POST(request: Request) {
  const rate = checkRateLimit(`apply-quick-start:${getClientIp(request)}`, 8, 60_000);
  if (!rate.ok) return rateLimitResponse(rate.retryAfter);
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  if (await getCurrentUser()) return NextResponse.json({ ok: true, kind: "signed_in" });

  let body: { name?: unknown; mobile?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }

  const result = await startGuestApplication({ name: String(body.name ?? ""), mobile: String(body.mobile ?? "") });
  if (result.kind === "invalid") return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
  if (result.kind === "existing") return NextResponse.json({ ok: false, kind: "existing" }, { status: 409 });
  if (result.kind === "failed") {
    return NextResponse.json({ ok: false, error: "Abhi dikkat aa rahi hai, thodi der baad try karein." }, { status: 503 });
  }

  const admin = getSupabaseAdmin();
  const session = await getSupabaseRouteHandlerClient();
  if (!admin || !session) return NextResponse.json({ ok: false, error: "Service unavailable." }, { status: 503 });
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: result.email });
  const tokenHash = data?.properties?.hashed_token;
  const verified = tokenHash && !error ? await session.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" }) : null;
  if (!verified || verified.error || !verified.data.session) {
    console.error("[apply-quick-start] signin_failed", { userId: result.userId });
    return NextResponse.json({ ok: false, error: "Abhi dikkat aa rahi hai, thodi der baad try karein." }, { status: 503 });
  }

  console.info("[apply-quick-start] created", { userId: result.userId });
  return NextResponse.json({ ok: true, kind: "created" });
}
