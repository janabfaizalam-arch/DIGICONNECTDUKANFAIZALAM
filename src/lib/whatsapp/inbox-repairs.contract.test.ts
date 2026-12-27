/**
 * The five things a real day of use found broken.
 *
 * Each of these was reported from the shop floor, traced to a cause in
 * production data or a measurement in a real browser, and fixed. These tests
 * hold the fixes in place — they are written against the shipped source so a
 * later edit to the same lines cannot quietly undo one.
 */

import { describe, expect, it } from "vitest";

import { readCode } from "@/lib/testing/source";

const tokens = readCode("src/app/admin-design-tokens.css");
const thread = readCode("src/components/admin/whatsapp-inbox/inbox-chat-thread.tsx");
const media = readCode("src/components/admin/whatsapp-inbox/inbox-media-bubble.tsx");
const avatar = readCode("src/components/admin/whatsapp-inbox/inbox-avatar.tsx");
const processor = readCode("src/lib/communications/processor.ts");

describe("the keyboard does not zoom the screen", () => {
  it("lifts every field to 16px on a touch device", () => {
    /*
      iOS Safari zooms into any field under 16px when it takes focus, and
      leaves the page zoomed when the keyboard closes. The composer was 12px.
      Measured in a real iPhone profile after the fix: all six fields 16px.
    */
    expect(tokens).toContain("@media (pointer: coarse)");
    expect(tokens).toMatch(/\.ds-app-surface input[\s\S]{0,160}font-size:\s*16px/);
  });

  it("does not lock the viewport, which would block pinch zoom", () => {
    /*
      `maximum-scale=1` would have been the one-line fix and also stops
      somebody with low vision enlarging the text — WCAG 2.2 SC 1.4.4. The
      font size is the fix; the viewport stays open.

      Asserted on the layout, where a viewport is actually declared, rather
      than on the stylesheet, where the only matches are the comments
      explaining this decision.
    */
    const layout = readCode("src/app/layout.tsx");
    const viewportBlock = layout.slice(layout.indexOf("export const viewport"));
    expect(viewportBlock).not.toContain("maximumScale");
    expect(viewportBlock).not.toContain("userScalable");
  });
});

describe("the call button dials", () => {
  it("builds the number through the helper, not off the stored digits", () => {
    expect(thread).toContain("toDialable(conversation.phoneNumber)");
    expect(thread).not.toContain('tel:+${conversation.phoneNumber');
  });
});

describe("a photo can be opened and saved", () => {
  it("opens full screen and offers a download", () => {
    expect(media).toContain("setOpen(true)");
    expect(media).toContain("download={`whatsapp-${mediaId}.jpg`}");
  });

  it("says so when the photo cannot be loaded, instead of an empty bubble", () => {
    // Meta stops serving media after 30 days, which is almost always the
    // cause — naming it lets the operator ask for the file again.
    expect(media).toContain("onError={() => setState(\"failed\")}");
    expect(media).toContain("30 days");
  });
});

describe("the customer has a face and a profile", () => {
  it("takes its colours from the token layer, never hand-picked", () => {
    expect(avatar).toContain("var(--ds-avatar-");
    expect(avatar).not.toMatch(/#[0-9a-fA-F]{6}/);
  });

  it("is keyed on the phone number, so one person is one colour everywhere", () => {
    expect(avatar).toContain("colourFor(phoneNumber");
  });

  it("builds initials from letters only", () => {
    // Customers do put emoji in their WhatsApp names, and slicing the first
    // two characters put half an emoji in the circle.
    expect(avatar).toContain("\\p{L}");
  });
});

describe("a status update reaches the chat it is about", () => {
  it("is filed against the conversation once the customer has it", () => {
    /*
      The outbox wrote these rows with no conversation_id and no body, so
      every payment and application update was invisible in the thread: 41 in
      one week. Measured in production before the fix.
    */
    expect(processor).toContain("linkOutboundToConversation");
  });

  it("files it only after the send succeeded", () => {
    const afterSend = processor.slice(processor.indexOf("if (send.ok)"));
    expect(afterSend.indexOf("linkOutboundToConversation")).toBeGreaterThan(-1);
  });
});
