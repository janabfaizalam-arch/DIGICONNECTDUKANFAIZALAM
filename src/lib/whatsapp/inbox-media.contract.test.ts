/**
 * Sending a file to the customer.
 *
 * "Custmer ko na pdf bhej pa rahe, na image, na voice note." That was true
 * rather than broken: `sendInboxReply` took `"text" | "template"` and nothing
 * else, and there was no upload path at all. Inbound media had worked since
 * the inbox was built, which is what made the gap easy to miss.
 *
 * Meta wants two steps that cannot be collapsed: the bytes become a media id
 * at `/{phone_number_id}/media`, then a message refers to that id.
 */

import { describe, expect, it } from "vitest";

import { readCode } from "@/lib/testing/source";

const send = readCode("src/lib/whatsapp/inbox-send.ts");
const upload = readCode("src/lib/whatsapp/media-upload.ts");
const route = readCode("src/app/api/admin/whatsapp-inbox/conversations/[id]/media/route.ts");
const client = readCode("src/components/admin/whatsapp-inbox/admin-whatsapp-inbox-client.tsx");
const attach = readCode("src/components/admin/whatsapp-inbox/inbox-composer-attach.tsx");
const thread = readCode("src/components/admin/whatsapp-inbox/inbox-chat-thread.tsx");

describe("the send path carries media", () => {
  it("accepts a media reply alongside text and template", () => {
    expect(send).toContain('type: "text" | "template" | "media"');
    expect(send).toContain('if (input.type === "media")');
  });

  it("stores the specific kind on the row, not a generic 'media'", () => {
    // So the thread can draw it and the outbox can count it.
    expect(send).toContain('input.type === "media" ? (input.media?.kind ?? "document") : input.type');
    expect(send).toContain("media_id: input.media?.mediaId ?? null");
  });

  it("refuses a file outside the 24-hour window before anything is uploaded", () => {
    // Media is free-form, so Meta's window applies — and nobody should wait
    // for 10MB to travel before being told it could not be sent.
    const mediaBranch = send.slice(send.indexOf('if (input.type === "media")'), send.indexOf('} else if (input.type === "text")'));
    expect(mediaBranch).toContain("windowStatus.isOpen");
    expect(mediaBranch).toContain("outside_service_window");
  });
});

describe("the upload", () => {
  it("posts multipart to the phone number's media endpoint", () => {
    expect(upload).toContain("/media`");
    expect(upload).toContain('form.append("messaging_product", "whatsapp")');
  });

  it("does not set Content-Type by hand", () => {
    /*
      fetch writes the multipart boundary itself. Setting the header produces
      a body Meta cannot parse, and the error it returns says nothing useful.
    */
    const call = upload.slice(upload.indexOf("const response = await doFetch"), upload.indexOf("const body = (await response.json"));
    expect(call).not.toContain("Content-Type");
    expect(call).toContain("Authorization");
  });

  it("checks size and type here, where the message can be useful", () => {
    // Meta answers an oversized upload with a generic 400.
    expect(upload).toContain("media_too_large");
    expect(upload).toContain("unsupported_media_type");
    expect(upload).toContain("MEDIA_LIMITS");
  });

  it("passes Meta's own refusal through rather than inventing one", () => {
    expect(upload).toContain("String(metaError.message");
  });

  it("gives a document its filename and leaves a caption off audio", () => {
    // Without the filename the customer sees "document" and nothing else;
    // a caption on audio is rejected by Meta.
    expect(upload).toContain('if (input.kind === "document" && input.filename) media.filename = input.filename');
    expect(upload).toContain('input.kind !== "audio"');
  });
});

describe("the route uploads and sends as one request", () => {
  it("reads a multipart body rather than base64 JSON", () => {
    // A 10MB PDF is 13MB once base64'd, and held in memory as a string.
    expect(route).toContain("await request.formData()");
    expect(route).toContain("file instanceof File");
  });

  it("writes no message row when the upload fails", () => {
    const uploadBlock = route.slice(route.indexOf("const uploaded = await uploadWhatsAppMedia"), route.indexOf("const result = await sendInboxReply"));
    expect(uploadBlock).toContain("if (!uploaded.ok)");
    expect(uploadBlock).toContain("return NextResponse.json");
  });

  it("is admin-only and rate limited below the text send", () => {
    expect(route).toContain("isAdminRole");
    expect(route).toContain("admin-inbox-media-send");
  });

  it("allows longer than the default, so a big file is not cut off mid-way", () => {
    expect(route).toContain("export const maxDuration");
  });
});

describe("the composer", () => {
  it("offers a photo, a document and a voice note", () => {
    expect(attach).toContain("Photo or video");
    expect(attach).toContain("Document");
    expect(attach).toContain("Voice note");
  });

  it("records in a format WhatsApp accepts, or says it cannot", () => {
    /*
      Chrome's MediaRecorder defaults to webm, which WhatsApp will not take.
      Recording one anyway would produce a file that fails at the last step,
      after the operator has spoken into it.
    */
    expect(attach).toContain("const VOICE_TYPES");
    expect(attach).not.toContain('"audio/webm"');
    expect(attach).toContain("cannot record a voice note WhatsApp accepts");
  });

  it("releases the microphone when it stops", () => {
    // Otherwise the phone keeps its recording indicator lit.
    expect(attach).toContain("getTracks().forEach((track) => track.stop())");
    expect(attach).toContain("useEffect(() => releaseMic, [releaseMic])");
  });

  it("throws away a tap that recorded almost nothing", () => {
    expect(attach).toContain("blob.size < 1024");
  });

  it("sends as multipart from the browser too", () => {
    expect(client).toContain("const form = new FormData()");
    expect(client).toContain('form.append("file", file)');
  });
});

describe("the thread draws what was sent", () => {
  it("has a case for video, which had none", () => {
    // An inbound clip used to show as an empty bubble.
    expect(thread).toContain('msg.messageType === "video"');
    expect(thread).toContain('preload="metadata"');
  });

  it("shows the attach control only when the screen can send one", () => {
    expect(thread).toContain("{onSendFile && (");
    expect(thread).toContain("<InboxComposerAttach");
  });
});
