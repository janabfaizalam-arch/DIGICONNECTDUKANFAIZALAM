import "server-only";

import { loadMetaConfig, type MetaConfig } from "@/lib/whatsapp/meta-cloud";

/**
 * Putting a file on WhatsApp.
 *
 * Inbound media already worked — the panel fetches it from Meta by id and
 * streams it back. Outbound had nothing at all, so "customer ko PDF bhej nahi
 * pa rahe" was simply true: the composer could send text and an approved
 * template, and that was the whole list.
 *
 * Meta wants this in two steps, and they cannot be collapsed into one. First
 * the bytes go to `/{phone_number_id}/media` and come back as an id; then a
 * message is sent that refers to that id. The alternative Meta offers — a
 * public `link` it fetches for itself — is worse here: it would mean hosting
 * every customer document at a guessable URL for as long as Meta might retry.
 *
 * An uploaded id is Meta's for 30 days, which is longer than any reply needs.
 */

/** What WhatsApp will carry, and what it calls each one. */
export type WhatsAppMediaKind = "image" | "document" | "audio" | "video" | "sticker";

/**
 * Meta's own limits, in bytes.
 *
 * Checked here rather than left to Meta because the failure it returns for an
 * oversized upload is a generic 400, and an operator who has just waited for
 * a 40MB video to upload deserves to be told the size was the problem.
 */
export const MEDIA_LIMITS: Record<WhatsAppMediaKind, number> = {
  image: 5 * 1024 * 1024,
  document: 100 * 1024 * 1024,
  audio: 16 * 1024 * 1024,
  video: 16 * 1024 * 1024,
  sticker: 500 * 1024,
};

/**
 * Which kind a file is, from its MIME type.
 *
 * Anything unrecognised is a document, which is what WhatsApp does too: a
 * .zip or a .xlsx has no preview, it just arrives.
 */
export function mediaKindFor(mimeType: string): WhatsAppMediaKind {
  const type = String(mimeType ?? "").toLowerCase();
  if (type === "image/webp") return "sticker";
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("video/")) return "video";
  if (type.startsWith("audio/")) return "audio";
  return "document";
}

/**
 * The types Meta accepts, by kind.
 *
 * Meta rejects anything outside this list, so a file picked on a phone that
 * hands over `image/heic` should be told here rather than after the upload.
 */
const ACCEPTED: Record<WhatsAppMediaKind, string[]> = {
  image: ["image/jpeg", "image/png"],
  sticker: ["image/webp"],
  video: ["video/mp4", "video/3gp", "video/3gpp"],
  audio: ["audio/aac", "audio/mp4", "audio/mpeg", "audio/amr", "audio/ogg"],
  document: [], // anything else
};

export function isAcceptedMedia(mimeType: string): boolean {
  const kind = mediaKindFor(mimeType);
  if (kind === "document") return true;
  const type = String(mimeType ?? "").toLowerCase().split(";")[0].trim();
  return ACCEPTED[kind].includes(type);
}

export type MediaUploadResult =
  | { ok: true; mediaId: string; kind: WhatsAppMediaKind }
  | { ok: false; error: string; code: string };

/**
 * A size in words an operator can act on.
 *
 * "Image is over 5 MB" tells them to send it as a document or shrink it;
 * "400 Bad Request" does not.
 */
function describeLimit(kind: WhatsAppMediaKind): string {
  const mb = Math.round(MEDIA_LIMITS[kind] / (1024 * 1024));
  return mb >= 1 ? `${mb} MB` : `${Math.round(MEDIA_LIMITS[kind] / 1024)} KB`;
}

export async function uploadWhatsAppMedia(options: {
  bytes: ArrayBuffer | Uint8Array;
  mimeType: string;
  filename: string;
  config?: MetaConfig;
  fetchImpl?: typeof fetch;
}): Promise<MediaUploadResult> {
  const mimeType = String(options.mimeType ?? "").split(";")[0].trim().toLowerCase();
  if (!mimeType) return { ok: false, error: "The file has no type.", code: "missing_mime_type" };

  const kind = mediaKindFor(mimeType);

  if (!isAcceptedMedia(mimeType)) {
    return {
      ok: false,
      error: `WhatsApp does not accept ${mimeType} as ${kind === "sticker" ? "a sticker" : `a ${kind}`}. Send it as a document instead.`,
      code: "unsupported_media_type",
    };
  }

  const size = options.bytes instanceof Uint8Array ? options.bytes.byteLength : options.bytes.byteLength;
  if (size === 0) return { ok: false, error: "The file is empty.", code: "empty_file" };
  if (size > MEDIA_LIMITS[kind]) {
    return {
      ok: false,
      error: `This ${kind} is ${(size / (1024 * 1024)).toFixed(1)} MB. WhatsApp allows up to ${describeLimit(kind)}.`,
      code: "media_too_large",
    };
  }

  let config = options.config;
  if (!config) {
    const loaded = loadMetaConfig();
    if (!loaded.ok) return { ok: false, error: loaded.error, code: "meta_not_configured" };
    config = loaded.config;
  }

  const doFetch = options.fetchImpl ?? fetch;
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", mimeType);
  form.append(
    "file",
    new Blob([options.bytes instanceof Uint8Array ? (options.bytes.slice().buffer as ArrayBuffer) : options.bytes], {
      type: mimeType,
    }),
    options.filename || "upload",
  );

  try {
    const response = await doFetch(
      `${config.apiBase}/${config.graphVersion}/${config.phoneNumberId}/media`,
      {
        method: "POST",
        // No Content-Type header: fetch writes the multipart boundary itself,
        // and setting it by hand produces a body Meta cannot parse.
        headers: { Authorization: `Bearer ${config.accessToken}` },
        body: form,
      },
    );

    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;

    if (!response.ok) {
      const metaError = (body.error ?? {}) as Record<string, unknown>;
      return {
        ok: false,
        error: String(metaError.message ?? `WhatsApp refused the upload (HTTP ${response.status}).`),
        code: String(metaError.code ?? `http_${response.status}`),
      };
    }

    const mediaId = String(body.id ?? "").trim();
    if (!mediaId) return { ok: false, error: "WhatsApp returned no media id.", code: "no_media_id" };

    return { ok: true, mediaId, kind };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "The upload could not be sent to WhatsApp.",
      code: "upload_failed",
    };
  }
}

/**
 * The message body for a file already uploaded.
 *
 * A caption rides on an image, a video or a document; audio carries none,
 * which is Meta's rule and not a choice made here. A document also carries a
 * filename, because without it the customer sees "document" and nothing else.
 */
export function buildMetaMediaPayload(input: {
  to: string;
  kind: WhatsAppMediaKind;
  mediaId: string;
  caption?: string;
  filename?: string;
}): Record<string, unknown> {
  const media: Record<string, unknown> = { id: input.mediaId };

  const caption = String(input.caption ?? "").trim();
  if (caption && input.kind !== "audio" && input.kind !== "sticker") media.caption = caption;
  if (input.kind === "document" && input.filename) media.filename = input.filename;

  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: input.to,
    type: input.kind,
    [input.kind]: media,
  };
}
