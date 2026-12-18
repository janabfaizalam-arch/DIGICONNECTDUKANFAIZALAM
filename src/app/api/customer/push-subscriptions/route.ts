import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth";
import { getVapidConfig, sendWebPush } from "@/lib/push/web-push";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

function jsonError(message: string, status: number) {
  return NextResponse.json({ ok: false, message, error: message }, { status });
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

/** Save this device so the signed-in customer gets application updates as notifications. */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Please log in first.", 401);

  const vapid = getVapidConfig();
  if (!vapid) return jsonError("Push notifications are not configured on the server.", 503);

  const supabase = getSupabaseAdmin();
  if (!supabase) return jsonError("Notifications are not configured on the server.", 500);

  const subscription = parseSubscription((await request.json().catch(() => null)) as SubscriptionBody | null);
  if (!subscription) return jsonError("Invalid push subscription.", 400);

  const { error } = await supabase.from("customer_push_subscriptions").upsert(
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
  if (error) return jsonError("Push subscription could not be saved.", 500);

  if (new URL(request.url).searchParams.get("test") === "1") {
    const result = await sendWebPush(
      subscription,
      {
        title: "DigiConnect updates chalu ✅",
        body: "Aapki application ka har update ab yahan notification mein milega.",
        url: "/customer/dashboard",
        tag: "customer-push-enabled",
      },
      vapid,
    );
    return NextResponse.json({ ok: true, test: result });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const user = await getCurrentUser();
  if (!user) return jsonError("Please log in first.", 401);

  const supabase = getSupabaseAdmin();
  if (!supabase) return jsonError("Notifications are not configured on the server.", 500);

  const body = (await request.json().catch(() => null)) as { endpoint?: unknown } | null;
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint : "";
  if (!endpoint) return jsonError("Endpoint is required.", 400);

  await supabase.from("customer_push_subscriptions").delete().eq("endpoint", endpoint).eq("user_id", user.id);
  return NextResponse.json({ ok: true });
}
