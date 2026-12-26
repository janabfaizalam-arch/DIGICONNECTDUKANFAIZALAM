import { NextResponse } from "next/server";
import { z } from "zod";

import { getCurrentUser, getCurrentUserRole, isAdminRole } from "@/lib/auth";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { normalizeWhatsAppDestination, sendWhatsAppReaction } from "@/lib/whatsapp/client";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * The emoji under a message.
 *
 * A reaction is its own message type at Meta, not a property of the message
 * it sits under, and it is addressed by Meta's `wamid.…` rather than by our
 * row id — so a message that never reached WhatsApp cannot be reacted to.
 *
 * An empty emoji removes the reaction. That is Meta's own convention, and it
 * means undoing one needs no second endpoint.
 */
const schema = z.object({
  metaMessageId: z.string().min(1).max(256),
  // Short, because Meta takes a single emoji; "" clears it.
  emoji: z.string().max(16),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const rate = checkRateLimit(`admin-inbox-react:${getClientIp(request)}`, 60, 60_000);
  if (!rate.ok) return rateLimitResponse(rate.retryAfter);

  const user = await getCurrentUser();
  const role = await getCurrentUserRole(user);
  if (!user || !isAdminRole(role)) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid reaction payload." }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) return NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 503 });

  const { data: conv } = await supabase
    .from("whatsapp_conversations")
    .select("id, wa_id, phone_number")
    .eq("id", id)
    .maybeSingle();

  if (!conv) return NextResponse.json({ ok: false, error: "Conversation not found" }, { status: 404 });

  const destination = normalizeWhatsAppDestination(conv.phone_number || conv.wa_id);
  if (!destination.ok) {
    return NextResponse.json({ ok: false, error: destination.error }, { status: 400 });
  }

  const outcome = await sendWhatsAppReaction({
    destination: destination.destination,
    metaMessageId: parsed.data.metaMessageId,
    emoji: parsed.data.emoji,
    source: "shared_inbox_reaction",
  });

  if (!outcome.ok) {
    return NextResponse.json(
      { ok: false, error: outcome.errorMessage || "WhatsApp refused the reaction.", code: outcome.errorCode },
      { status: 400 },
    );
  }

  /*
    Recorded on the message it belongs to, not as a message of its own.

    A reaction is not a line in the conversation; showing it as one would
    double the length of a thread where somebody is thumbs-upping every
    reply. `raw_metadata` is merged rather than replaced, so a reaction does
    not wipe the ad referral or the filename already stored there.
  */
  const { data: target } = await supabase
    .from("whatsapp_messages")
    .select("id, raw_metadata")
    .eq("meta_message_id", parsed.data.metaMessageId)
    .maybeSingle();

  if (target?.id) {
    await supabase
      .from("whatsapp_messages")
      .update({
        raw_metadata: {
          ...((target.raw_metadata ?? {}) as Record<string, unknown>),
          our_reaction: parsed.data.emoji || null,
          our_reaction_at: new Date().toISOString(),
        },
        updated_at: new Date().toISOString(),
      })
      .eq("id", target.id);
  }

  console.info("[inbox-reaction]", { by: user.id, conversationId: id, cleared: !parsed.data.emoji });

  return NextResponse.json({ ok: true });
}
