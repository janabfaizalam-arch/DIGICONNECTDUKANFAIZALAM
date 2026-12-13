import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getSupabaseRouteHandlerClient } from "@/lib/supabase/server";
import { openJourneyLink } from "@/lib/whatsapp/journey";
import { isWellFormedJourneyToken } from "@/lib/whatsapp/journey-core";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Continue from a WhatsApp application link (/w/<token>).
 *
 * POST only, from our own page: link-preview crawlers fetch with GET and never
 * submit forms, so a preview cannot spend the one-time sign-in. The token is
 * the credential; it was delivered only to the customer's WhatsApp number.
 */
/**
 * Refuse only a post that is clearly from another site.
 *
 * In-app browsers (WhatsApp's included) and pages with a strict referrer
 * policy send `Origin: null` for our own form, and behind Vercel the request
 * URL's host is not always the public one — so the Origin is compared with
 * the Host the browser used, and `null` is decided by Sec-Fetch-Site.
 */
function isCrossSite(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site") return true;
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") return false;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  try {
    const originHost = new URL(origin).host;
    // www.rnos.in and rnos.in are the same site.
    const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");
    return bare(originHost) !== bare(host.split(",")[0].trim());
  } catch {
    return true;
  }
}

export async function POST(request: Request) {
  const rate = checkRateLimit(`wa-journey-open:${getClientIp(request)}`, 20, 60_000);
  if (!rate.ok) return rateLimitResponse(rate.retryAfter);

  const url = new URL(request.url);
  if (isCrossSite(request)) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  let token = "";
  const type = request.headers.get("content-type") ?? "";
  try {
    if (type.includes("application/json")) {
      token = String(((await request.json()) as { token?: unknown }).token ?? "");
    } else {
      token = String((await request.formData()).get("token") ?? "");
    }
  } catch {
    token = "";
  }
  if (!isWellFormedJourneyToken(token)) {
    return NextResponse.redirect(new URL("/w/expired", url.origin), 303);
  }

  const user = await getCurrentUser();
  const result = await openJourneyLink({
    token,
    currentUserId: user?.id ?? null,
    signIn: async (email) => {
      const admin = getSupabaseAdmin();
      const session = await getSupabaseRouteHandlerClient();
      if (!admin || !session) return false;
      const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
      const tokenHash = data?.properties?.hashed_token;
      if (error || !tokenHash) return false;
      const verified = await session.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
      return !verified.error && Boolean(verified.data.session);
    },
  });

  if (!result.ok) return NextResponse.redirect(new URL("/w/expired", url.origin), 303);
  console.info("[wa-journey] opened", { kind: result.kind });
  return NextResponse.redirect(new URL(result.redirectTo, url.origin), 303);
}
