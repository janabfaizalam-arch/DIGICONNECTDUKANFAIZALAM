/**
 * The WhatsApp screens on a phone.
 *
 * These were built and shipped three times without ever being rendered — the
 * panel needs a login this environment does not have, so the layout was
 * reasoned about rather than looked at. Putting them in front of a headless
 * browser found what reasoning had not: three-line rows that fit four chats
 * on a phone where the real app fits eight, and a conversation header in
 * which any name of normal length wrapped onto two lines and pushed the
 * number out of the bar.
 *
 * What is pinned here is what the screenshots showed was wrong, so it cannot
 * come back without the test going red.
 */

import { describe, expect, it } from "vitest";

import { readCode } from "@/lib/testing/source";

const workspace = readCode("src/components/admin/whatsapp/workspace/whatsapp-workspace.tsx");
const list = readCode("src/components/admin/whatsapp-inbox/inbox-conversation-list.tsx");
const thread = readCode("src/components/admin/whatsapp-inbox/inbox-chat-thread.tsx");
const inbox = readCode("src/components/admin/whatsapp-inbox/admin-whatsapp-inbox-client.tsx");

describe("the sections sit where a thumb reaches", () => {
  it("is a bottom bar on a phone and a rail on a desktop", () => {
    // A 72px rail pinned to the left edge of a phone spends a fifth of the
    // width on navigation and puts every target at the far side from the hand.
    expect(workspace).toContain("flex-col overflow-hidden bg-ds-surface-sunken lg:flex-row");
    expect(workspace).toContain("lg:order-1 lg:w-[72px] lg:flex-col");
  });

  it("leaves room under the bar for the phone's home indicator", () => {
    expect(workspace).toContain("pb-[env(safe-area-inset-bottom)]");
  });

  it("measures the viewport with dvh, not vh", () => {
    // `vh` counts the area behind a phone browser's own toolbars, so the last
    // row of the list and the message box sit underneath them.
    expect(workspace).toContain("h-dvh");
  });

  it("gets out of the way while a conversation is open on a phone", () => {
    // A conversation is the whole screen in the real app; a tab bar under the
    // message box is a row of targets beside the one the thumb is aiming for.
    expect(workspace).toContain('chatOpen && section === "chats" ? "hidden lg:flex" : ""');
    expect(inbox).toContain("onConversationOpenChange?.(Boolean(activeConversation))");
  });

  it("passes a stable callback, so the inbox effect does not loop", () => {
    expect(workspace).toContain("useCallback((open: boolean) => setChatOpen(open), [])");
  });
});

describe("a chat row is two lines, as it is in the app", () => {
  it("does not give the number a line of its own", () => {
    // It had one, between the name and the preview. Four chats filled a phone
    // screen.
    expect(list).not.toContain("+91 {conv.phoneNumber.slice(-10)}");
  });

  it("heads the row with the number when the name is one the system invented", () => {
    // "WhatsApp Customer" identifies nobody.
    expect(list).toContain("PLACEHOLDER_NAMES");
    expect(list).toContain("rowTitle(conv.customerName, conv.phoneNumber)");
  });

  it("turns the time green when there is something unread", () => {
    expect(list).toContain('hasUnread ? "font-bold text-ds-success" : "text-ds-text-muted"');
  });

  it("counts unread in green, the colour the app uses for it", () => {
    expect(list).toContain("bg-ds-success");
  });
});

describe("the conversation header fits a phone", () => {
  it("truncates the name rather than wrapping it", () => {
    expect(thread).toContain("truncate text-sm font-bold leading-tight text-ds-text-primary");
  });

  it("gives the name the room by letting the row shrink", () => {
    expect(thread).toContain("flex min-w-0 flex-1 items-center gap-2.5");
    expect(thread).toContain("flex flex-shrink-0 items-center gap-1.5");
  });

  it("holds the optional chips back until the screen is wide", () => {
    // The status is on the row in the list either way.
    expect(thread).toContain("hidden flex-shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wider sm:inline");
  });
});
