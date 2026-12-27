/**
 * What you can do to one message, and to the person who sent it.
 *
 * "Na like, na forward, na copy, na star, na delete, na pin, na reply, na
 * call, na custmer ki profile dekh rahi." A bubble was a bubble: there was
 * no gesture that opened anything.
 *
 * The line this file is really pinning is which of these go to WhatsApp and
 * which are only ours, because an operator who assumes wrongly will tell a
 * customer something untrue:
 *
 *   Reply and React are real. Meta quotes by `context.message_id` and takes
 *   a reaction as its own message type, so the customer sees both exactly as
 *   they would from another person.
 *
 *   Copy and Forward never leave this panel's idea of the message. The Cloud
 *   API has no forward, so forwarding re-sends the words — the customer gets
 *   an ordinary message, not one marked "Forwarded", and the sheet says so.
 *
 *   Call is a `tel:` link. Meta's calling API is limited, needs its own
 *   permissions, and would place the call from the business number rather
 *   than the phone in the operator's hand.
 */

import { describe, expect, it } from "vitest";

import { readCode } from "@/lib/testing/source";

const meta = readCode("src/lib/whatsapp/meta-cloud.ts");
const client = readCode("src/lib/whatsapp/client.ts");
const send = readCode("src/lib/whatsapp/inbox-send.ts");
const reactions = readCode("src/app/api/admin/whatsapp-inbox/conversations/[id]/reactions/route.ts");
const sheet = readCode("src/components/admin/whatsapp-inbox/inbox-message-actions.tsx");
const thread = readCode("src/components/admin/whatsapp-inbox/inbox-chat-thread.tsx");
const inbox = readCode("src/components/admin/whatsapp-inbox/admin-whatsapp-inbox-client.tsx");

describe("reply is a real WhatsApp quote", () => {
  it("sends Meta's context, not a copy of the old text", () => {
    expect(meta).toContain("payload.context = { message_id: replyTo }");
    expect(client).toContain("replyToMetaId: options.replyToMetaId");
  });

  it("quotes by Meta's id, because ours means nothing to Meta", () => {
    expect(send).toContain("replyToMetaId?: string | null;");
    expect(thread).toContain("replyTo?.metaMessageId ?? null");
  });

  it("goes without the quote rather than failing when there is no Meta id", () => {
    // A message that never reached WhatsApp has none.
    const builder = meta.slice(meta.indexOf("export function buildMetaTextPayload"), meta.indexOf("A reaction — the emoji"));
    expect(builder).toContain("if (replyTo) payload.context");
  });

  it("shows what is being answered before it is sent", () => {
    expect(thread).toContain("Replying to");
    expect(thread).toContain("Cancel reply");
  });
});

describe("a reaction is a message of its own", () => {
  it("is sent as Meta's reaction type", () => {
    expect(meta).toContain('type: "reaction" as const');
    expect(meta).toContain("reaction: { message_id: input.metaMessageId");
  });

  it("clears with an empty emoji, as WhatsApp itself does", () => {
    // One call for both, so undoing needs no second endpoint.
    expect(reactions).toContain('emoji: z.string().max(16)');
    expect(sheet).toContain('emoji: ""');
  });

  it("is stored on the message it belongs to, not as a line in the thread", () => {
    // Otherwise a thread where somebody thumbs-ups every reply doubles in
    // length.
    expect(reactions).toContain("our_reaction");
    expect(reactions).toContain('.eq("meta_message_id", parsed.data.metaMessageId)');
  });

  it("merges metadata rather than replacing it", () => {
    // A reaction must not wipe the ad referral or the filename stored there.
    expect(reactions).toContain("...((target.raw_metadata ?? {}) as Record<string, unknown>)");
  });
});

describe("the sheet says which actions are real", () => {
  it("names forward for what it is", () => {
    expect(sheet).toContain("Sends the text to another chat as a new message");
  });

  it("copies the words the operator saw, without the markers", () => {
    // They see `*bold*` drawn as bold; pasting asterisks would paste
    // something they never saw.
    expect(sheet).toContain("plainWhatsAppText(message.messageBody");
  });

  it("says when a message cannot be replied to or reacted to", () => {
    expect(sheet).toContain("never reached WhatsApp");
    expect(sheet).toContain("const canReactOrReply = Boolean(message.metaMessageId)");
  });

  it("offers the six reactions WhatsApp offers", () => {
    expect(sheet).toContain("const QUICK_REACTIONS");
    expect(sheet).toContain('"👍"');
  });
});

describe("the gesture that opens it", () => {
  it("is a long press, or a right-click on a desktop", () => {
    expect(thread).toContain("onContextMenu");
    expect(thread).toContain("longPressRef.current = window.setTimeout");
  });

  it("is cancelled by a scroll, or the sheet opens while reading", () => {
    expect(thread).toContain("onTouchMove={cancelLongPress}");
    expect(thread).toContain("onTouchEnd={cancelLongPress}");
  });

  it("leaves a plain tap alone, which is how a link is followed", () => {
    const bubble = thread.slice(thread.indexOf("onContextMenu"), thread.indexOf('className={cn(\n                      "relative max-w-[85%]'));
    expect(bubble).not.toContain("onClick=");
  });

  it("can also be opened from a keyboard", () => {
    expect(thread).toContain('event.key === "Enter" || event.key === " "');
  });
});

describe("forwarding waits for the operator to look", () => {
  it("fills the next chat's composer instead of sending", () => {
    // Picking the wrong chat should be visible before the customer sees it.
    expect(inbox).toContain("setForwardDraft(plainWhatsAppText");
    expect(thread).toContain("setTextBody(initialText)");
  });
});

describe("calling the customer", () => {
  it("dials from the operator's own phone", () => {
    expect(thread).toContain("href={`tel:${dialable}`}");
  });

  it("dials a number the network can route, not a bare ten digits", () => {
    /*
      This test used to assert the bug. The button was built straight off the
      stored number — `tel:+${phoneNumber.replace(/\D/g, "")}` — and
      `phone_number` holds ten digits on most rows, so the dialer opened on
      "+9000000042": a plus, then a number with no country code, which never
      connected. Checked against production data, not guessed.

      The country code now comes from `toDialable`, which is unit-tested in
      `dialable.test.ts`. Asserting the raw expression is gone keeps the
      shortcut from creeping back the next time this header is touched.
    */
    expect(thread).not.toContain('tel:+${conversation.phoneNumber');
    expect(thread).toContain("const dialable = toDialable(conversation.phoneNumber)");
  });

  it("hides the button when there is nothing to ring", () => {
    // Rather than opening the dialer on rubbish.
    expect(thread).toContain("{dialable && (");
  });
});
