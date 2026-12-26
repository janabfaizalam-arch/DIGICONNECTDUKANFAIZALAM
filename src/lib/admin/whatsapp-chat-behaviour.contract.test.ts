/**
 * How the chat behaves on a phone.
 *
 * Three complaints from a day of real use, 26 December 2026:
 *
 *   "uiux zoom in zoom out hora"
 *   "jaise ham uper kuchh padh rahe … apne aap baar baar neeche aa jata hai"
 *   "ek time ke baad na mera messge jara na uska aar tha"
 *
 * The first was not a layout fault. Measured in Chromium at 390px before
 * changing anything: `scrollWidth` 390, `innerWidth` 390, and not one element
 * reaching past the viewport. Nothing overflowed — the page was being zoomed
 * by the taps themselves, because a chat is a screen you tap constantly and
 * every tap is a candidate double-tap.
 *
 * The second had an exact cause: the thread followed the bottom on every
 * change to `messages`, and the screen re-reads every ten seconds.
 *
 * The third is what a suspended tab looks like. A phone that locks drops the
 * realtime socket and freezes the timer, and nothing here noticed, because
 * the effect's dependencies had not changed.
 *
 * Verified in a production build, not in dev: scrolled to the top, three
 * messages pushed in, `scrollTop` stayed at 0 and the pill read "3 new
 * messages"; tapping it landed at the bottom and cleared it.
 */

import { describe, expect, it } from "vitest";

import { readCode } from "@/lib/testing/source";

const thread = readCode("src/components/admin/whatsapp-inbox/inbox-chat-thread.tsx");
const client = readCode("src/components/admin/whatsapp-inbox/admin-whatsapp-inbox-client.tsx");
const workspace = readCode("src/components/admin/whatsapp/workspace/whatsapp-workspace.tsx");
const tokens = readCode("src/app/admin-design-tokens.css");
const layout = readCode("src/app/layout.tsx");

describe("the chat is an app, not a page you can zoom by accident", () => {
  it("turns off double-tap zoom on the workspace", () => {
    expect(tokens).toContain(".ds-app-surface");
    expect(tokens).toContain("touch-action: manipulation");
    expect(workspace).toContain('"ds-app-surface flex h-dvh w-full flex-col overflow-hidden');
  });

  it("leaves pinch zoom alone, so text can still be enlarged", () => {
    /*
      `maximum-scale=1` would have been one line and would also stop somebody
      with low vision enlarging the text — WCAG 2.2 SC 1.4.4. The root
      layout's own comment says the viewport is not locked for that reason,
      and this keeps that promise.
    */
    expect(layout).not.toContain("maximumScale");
    expect(layout).not.toContain("userScalable");
  });

  it("keeps a scroll at the end of the thread from moving the page behind it", () => {
    expect(tokens).toContain("overscroll-behavior: contain");
    expect(thread).toContain("data-app-scroll");
  });
});

describe("the thread stays where it was put", () => {
  it("follows the bottom only when already at the bottom", () => {
    // It used to set scrollTop = scrollHeight on every `messages` change,
    // and the screen polls every ten seconds.
    expect(thread).not.toContain("scrollRef.current.scrollTop = scrollRef.current.scrollHeight");
    expect(thread).toContain("if (atBottomRef.current)");
    expect(thread).toContain("el.scrollHeight - el.scrollTop - el.clientHeight <= AT_BOTTOM_SLACK");
  });

  it("counts what arrived underneath instead of jumping to it", () => {
    expect(thread).toContain("setPendingBelow((count) => count + added)");
    expect(thread).toContain("new message");
  });

  it("still lands at the newest message when a conversation is opened", () => {
    expect(thread).toContain("}, [conversation.id, scrollToBottom]);");
  });

  it("goes back down after the operator sends something", () => {
    // You always want to see your own message leave.
    expect(thread).toContain('scrollToBottom("smooth")');
  });
});

describe("the screen comes back alive after the phone does", () => {
  it("re-reads and re-subscribes when it becomes visible again", () => {
    expect(client).toContain('document.addEventListener("visibilitychange", onVisibility)');
    expect(client).toContain("channel?.subscribe()");
  });

  it("also re-reads on focus and on coming back online", () => {
    expect(client).toContain('window.addEventListener("online", resync)');
    expect(client).toContain('window.addEventListener("focus", resync)');
  });

  it("removes every listener it added", () => {
    // A listener left behind on a screen that remounts is a second poll.
    expect(client).toContain('document.removeEventListener("visibilitychange", onVisibility)');
    expect(client).toContain('window.removeEventListener("online", resync)');
    expect(client).toContain('window.removeEventListener("focus", resync)');
  });

  it("says plainly when the browser is offline", () => {
    // Otherwise a failed send reads as a server fault.
    expect(client).toContain('"Offline — reconnecting"');
  });
});

describe("a message reads the way the customer reads it", () => {
  it("draws WhatsApp's markers instead of printing them", () => {
    // The bot sends `*CM KAMAL योजना*`; the panel was showing the asterisks,
    // so the operator and the customer saw two different messages.
    expect(thread).toContain("parseWhatsAppText(msg.messageBody)");
    expect(thread).toContain("<RichText tokens=");
  });

  it("makes a link tappable and keeps it from widening the bubble", () => {
    expect(thread).toContain('case "link"');
    expect(thread).toContain("break-all");
    expect(thread).toContain('rel="noreferrer noopener"');
  });
});
