import { describe, expect, it, vi } from "vitest";

import {
  buildMetaMediaPayload,
  isAcceptedMedia,
  mediaKindFor,
  uploadWhatsAppMedia,
  MEDIA_LIMITS,
} from "@/lib/whatsapp/media-upload";

const config = {
  apiBase: "https://graph.facebook.com",
  graphVersion: "v23.0",
  phoneNumberId: "PHONE",
  accessToken: "TOKEN",
  wabaId: "WABA",
} as Parameters<typeof uploadWhatsAppMedia>[0]["config"];

describe("what kind of thing a file is", () => {
  it("reads the kind from the MIME type", () => {
    expect(mediaKindFor("image/jpeg")).toBe("image");
    expect(mediaKindFor("video/mp4")).toBe("video");
    expect(mediaKindFor("audio/ogg")).toBe("audio");
    expect(mediaKindFor("application/pdf")).toBe("document");
  });

  it("treats a webp as a sticker, as WhatsApp does", () => {
    expect(mediaKindFor("image/webp")).toBe("sticker");
  });

  it("falls back to document for anything it does not know", () => {
    // A .xlsx or a .zip has no preview; it just arrives.
    expect(mediaKindFor("application/vnd.ms-excel")).toBe("document");
    expect(mediaKindFor("application/octet-stream")).toBe("document");
  });
});

describe("what WhatsApp will accept", () => {
  it("takes jpeg and png but not heic", () => {
    // A photo straight off an iPhone is often heic, and Meta rejects it.
    expect(isAcceptedMedia("image/jpeg")).toBe(true);
    expect(isAcceptedMedia("image/png")).toBe(true);
    expect(isAcceptedMedia("image/heic")).toBe(false);
  });

  it("takes any document", () => {
    expect(isAcceptedMedia("application/pdf")).toBe(true);
    expect(isAcceptedMedia("application/zip")).toBe(true);
  });

  it("ignores a charset on the type", () => {
    expect(isAcceptedMedia("image/jpeg; charset=binary")).toBe(true);
  });
});

describe("the size is checked before the bytes are sent", () => {
  it("refuses an oversized image with a number the operator can act on", async () => {
    const tooBig = new Uint8Array(MEDIA_LIMITS.image + 1);
    const result = await uploadWhatsAppMedia({
      bytes: tooBig,
      mimeType: "image/jpeg",
      filename: "big.jpg",
      config,
      fetchImpl: (() => {
        throw new Error("must not reach Meta");
      }) as unknown as typeof fetch,
    });

    expect(result).toMatchObject({ ok: false, code: "media_too_large" });
    if (!result.ok) expect(result.error).toContain("5 MB");
  });

  it("refuses an empty file", async () => {
    const result = await uploadWhatsAppMedia({
      bytes: new Uint8Array(0),
      mimeType: "application/pdf",
      filename: "nothing.pdf",
      config,
      fetchImpl: (() => {
        throw new Error("must not reach Meta");
      }) as unknown as typeof fetch,
    });
    expect(result).toMatchObject({ ok: false, code: "empty_file" });
  });

  it("refuses a type WhatsApp will not take, and says what to do instead", async () => {
    const result = await uploadWhatsAppMedia({
      bytes: new Uint8Array(10),
      mimeType: "image/heic",
      filename: "photo.heic",
      config,
      fetchImpl: (() => {
        throw new Error("must not reach Meta");
      }) as unknown as typeof fetch,
    });
    expect(result).toMatchObject({ ok: false, code: "unsupported_media_type" });
    if (!result.ok) expect(result.error).toContain("document");
  });
});

describe("the upload itself", () => {
  it("posts multipart to the phone number's media endpoint and returns the id", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return { ok: true, status: 200, json: async () => ({ id: "MEDIA-1" }) };
    });

    const result = await uploadWhatsAppMedia({
      bytes: new Uint8Array([1, 2, 3]),
      mimeType: "application/pdf",
      filename: "receipt.pdf",
      config,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toEqual({ ok: true, mediaId: "MEDIA-1", kind: "document" });
    expect(calls[0].url).toBe("https://graph.facebook.com/v23.0/PHONE/media");

    // No Content-Type by hand: fetch writes the multipart boundary, and
    // setting it produces a body Meta cannot parse.
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer TOKEN");
    expect(Object.keys(headers)).not.toContain("Content-Type");

    const form = calls[0].init.body as FormData;
    expect(form.get("messaging_product")).toBe("whatsapp");
    expect(form.get("type")).toBe("application/pdf");
  });

  it("passes Meta's own refusal through rather than inventing one", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: { message: "Media type not supported", code: 131053 } }),
    }));

    const result = await uploadWhatsAppMedia({
      bytes: new Uint8Array([1]),
      mimeType: "application/pdf",
      filename: "x.pdf",
      config,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toMatchObject({ ok: false, error: "Media type not supported", code: "131053" });
  });
});

describe("the message that refers to the upload", () => {
  it("captions an image", () => {
    expect(buildMetaMediaPayload({ to: "919000000000", kind: "image", mediaId: "M", caption: "ye dekhiye" })).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "919000000000",
      type: "image",
      image: { id: "M", caption: "ye dekhiye" },
    });
  });

  it("gives a document its filename, or the customer sees only 'document'", () => {
    const payload = buildMetaMediaPayload({
      to: "919000000000",
      kind: "document",
      mediaId: "M",
      filename: "GST-certificate.pdf",
    });
    expect(payload.document).toEqual({ id: "M", filename: "GST-certificate.pdf" });
  });

  it("leaves a caption off audio, which Meta does not allow one on", () => {
    const payload = buildMetaMediaPayload({ to: "919000000000", kind: "audio", mediaId: "M", caption: "hello" });
    expect(payload.audio).toEqual({ id: "M" });
  });
});
