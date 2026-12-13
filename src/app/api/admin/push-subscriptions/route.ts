import { NextResponse } from "next/server";

import { getCurrentUser, getCurrentUserRole, isAdminRole } from "@/lib/auth";
import { getVapidConfig, sendWebPush } from "@/lib/push/web-push";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

function jsonError(message: string, status: number) {
  return NextResponse.json({ ok: false, message, error: message }, { status });
}

async function requireAdmin() {
  const user = await getCurrentUser();
  const role = await getCurrentUserRole(user);

  if (!user) return { user: null, error: jsonError("Please log in first.", 401) };
  if (!isAdminRole(role)) return { user: null, error: jsonError("Admin access required.", 403) };

  return { user, error: null };
}

type SubscriptionBody = {
  endpoint?: unknown;
  keys?: { p256dh?: unknown; auth?: unknown };
};

function parseSubscription(body: SubscriptionBody | null) {
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint : "";
  const p256dh = typeof body?.keys?.p256dh === "string" ? body.keys.p256dh : "";
  const auth = typeof body?.keys?.auth === "string" ? body.keys.auth : "";

  let validEndpoint = false;
  try {
    validEndpoint = new URL(endpoint).protocol === "https:";
  } catch {
    validEndpoint = false;
  }

  if (!validEndpoint || endpoint.length > 1000 || !p256dh || p256dh.length > 200 || !auth || auth.length > 100) {
    return null;
  }
  return { endpoint, p256dh, auth };
}

/** Save this device so it gets alerts even when the admin panel is closed. */
export async function POST(request: Request) {
  const { user, error } = await requireAdmin();
  if (error) return error;

  const vapid = getVapidConfig();
  if (!vapid) return jsonError("Push notifications are not configured on the server.", 503);

  const supabase = getSupabaseAdmin();
  if (!supabase) return jsonError("Supabase service role key is missing.", 500);

  const subscription = parseSubscription((await request.json().catch(() => null)) as SubscriptionBody | null);
  if (!subscription) return jsonError("Invalid push subscription.", 400);

  const { error: upsertError } = await supabase.from("admin_push_subscriptions").upsert(
    {
      user_id: user.id,
      endpoint: subscription.endpoint,
      p256dh: subscription.p256dh,
      auth: subscription.auth,
      user_agent: request.headers.get("user-agent")?.slice(0, 300) ?? null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "endpoint" },
  );

  if (upsertError) return jsonError("Push subscription could not be saved.", 500);

  const url = new URL(request.url);
  if (url.searchParams.get("test") === "1") {
    const result = await sendWebPush(
      subscription,
      { title: "DigiConnect test alert ✅", body: "Ye notification dikh raha hai to alerts sahi chal rahe hain.", url: "/admin", tag: `test-${Date.now()}` },
      vapid,
    );
    return NextResponse.json({ ok: true, test: result });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const { user, error } = await requireAdmin();
  if (error) return error;

  const supabase = getSupabaseAdmin();
  if (!supabase) return jsonError("Supabase service role key is missing.", 500);

  const body = (await request.json().catch(() => null)) as { endpoint?: unknown } | null;
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint : "";
  if (!endpoint) return jsonError("Endpoint is required.", 400);

  await supabase.from("admin_push_subscriptions").delete().eq("endpoint", endpoint).eq("user_id", user.id);
  return NextResponse.json({ ok: true });
}
