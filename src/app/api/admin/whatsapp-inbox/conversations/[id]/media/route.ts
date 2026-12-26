import { NextResponse } from "next/server";

import { getCurrentUser, getCurrentUserRole, isAdminRole } from "@/lib/auth";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/rate-limit";
import { sendInboxReply } from "@/lib/whatsapp/inbox-send";
import { mediaKindFor, uploadWhatsAppMedia } from "@/lib/whatsapp/media-upload";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Sending a file to the customer.
 *
 * Two steps at Meta — the bytes become a media id, then a message refers to
 * that id — and both happen here, in one request from the browser, because
 * an id with no message is litter and a message with no id is an error. If
 * the upload fails, nothing is written to `whatsapp_messages` at all.
 *
 * Multipart rather than base64 JSON: a 10MB PDF is 13MB once base64'd, and
 * it would be held in memory as a string on the way through.
 *
 * `maxDuration` because the default would cut off a large upload on a slow
 * connection mid-way, leaving the operator looking at a spinner that never
 * resolves and a customer who got nothing.
 */
export const maxDuration = 60;

/** Meta's largest allowance is 100MB for a document; refuse past that early. */
const HARD_LIMIT = 100 * 1024 * 1024;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  // Lower than the text limit: each of these carries a file.
  const rate = checkRateLimit(`admin-inbox-media-send:${getClientIp(request)}`, 20, 60_000);
  if (!rate.ok) return rateLimitResponse(rate.retryAfter);

  const user = await getCurrentUser();
  const role = await getCurrentUserRole(user);
  if (!user || !isAdminRole(role)) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  if (!id) return NextResponse.json({ ok: false, error: "Missing conversation ID" }, { status: 400 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ ok: false, error: "Expected a file upload." }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ ok: false, error: "No file was attached." }, { status: 400 });
  }

  if (file.size > HARD_LIMIT) {
    return NextResponse.json(
      { ok: false, error: "WhatsApp will not carry a file over 100 MB.", code: "media_too_large" },
      { status: 400 },
    );
  }

  const caption = String(form.get("caption") ?? "").trim();
  const requestId = String(form.get("requestId") ?? "").trim() || undefined;
  /*
    The browser's own type, or a guess from the name.

    A phone recording a voice note reports `audio/webm;codecs=opus`, which
    WhatsApp does not take — the composer converts before it gets here, and
    the check in `uploadWhatsAppMedia` is what refuses it if it does not.
  */
  const mimeType = file.type || "application/octet-stream";
  const filename = file.name || "file";

  const uploaded = await uploadWhatsAppMedia({
    bytes: await file.arrayBuffer(),
    mimeType,
    filename,
  });

  if (!uploaded.ok) {
    console.warn("[inbox-media] upload_refused", {
      by: user.id,
      conversationId: id,
      mimeType,
      size: file.size,
      code: uploaded.code,
    });
    return NextResponse.json({ ok: false, error: uploaded.error, code: uploaded.code }, { status: 400 });
  }

  const result = await sendInboxReply({
    conversationId: id,
    type: "media",
    media: {
      mediaId: uploaded.mediaId,
      kind: uploaded.kind,
      filename,
      caption,
      mimeType,
    },
    actorId: user.id,
    requestId,
  });

  if (!result.ok) {
    const isConflict =
      result.code === "outside_service_window" ||
      result.code === "duplicate_send_in_progress" ||
      result.code === "previous_attempt_unknown" ||
      result.code === "meta_api_ambiguous_timeout";
    return NextResponse.json(
      { ok: false, error: result.error, code: result.code, messageId: result.messageId },
      { status: isConflict ? 409 : 400 },
    );
  }

  console.info("[inbox-media] sent", {
    by: user.id,
    conversationId: id,
    kind: uploaded.kind,
    size: file.size,
  });

  return NextResponse.json({ ...result, kind: mediaKindFor(mimeType) });
}
