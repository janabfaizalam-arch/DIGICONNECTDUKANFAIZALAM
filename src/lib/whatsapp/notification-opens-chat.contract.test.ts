import { describe, expect, it } from "vitest";

import { readCode } from "@/lib/testing/source";

/*
  The defect these pin.

  A new customer message sent a notification whose url was
  "/admin/whatsapp-inbox" — a route that is now only a redirect, and that even
  on arrival showed the chat list rather than the chat. Production logged a
  steady stream of those notifications, "/admin" opened over and over, and not
  a single request for the inbox or its messages in six hours. The operator was
  being delivered to the dashboard and reported, correctly, that the messages
  were not there.

  Each assertion below is one link in the chain from the push to the open chat.
  Break any one of them and the operator is back on the dashboard.
*/

const storage = readCode("src/lib/whatsapp/inbox-storage.ts");
const page = readCode("src/app/admin/whatsapp/page.tsx");
const workspace = readCode("src/components/admin/whatsapp/workspace/whatsapp-workspace.tsx");
const inbox = readCode("src/components/admin/whatsapp-inbox/admin-whatsapp-inbox-client.tsx");
const sw = readCode("public/sw.js");

describe("a WhatsApp notification opens the chat it is about", () => {
  it("builds the push url from the shared helper, not a path typed by hand", () => {
    expect(storage).toContain("whatsappNotificationUrl(conversationId)");
  });

  it("no longer sends the operator to the route that is only a redirect", () => {
    expect(storage).not.toContain('url: "/admin/whatsapp-inbox"');
  });

  it("the page reads the chat out of the query and hands it down", () => {
    expect(page).toContain("readChatParam(chat)");
    expect(page).toContain("initialConversationId=");
  });

  it("the workspace passes it to the inbox rather than dropping it", () => {
    expect(workspace).toContain("initialConversationId={initialConversationId}");
  });

  it("the inbox opens that conversation on arrival", () => {
    expect(inbox).toContain("initialConversationId");
    expect(inbox).toContain("openedFromUrlRef");
  });

  it("opens it once, so a later tap on another chat is not undone", () => {
    expect(inbox).toContain("if (openedFromUrlRef.current) return;");
  });
});

describe("the service worker actually arrives", () => {
  it("falls back to opening the target when navigate is missing or fails", () => {
    // iOS has no navigate() on a window client, and it rejects in a
    // standalone window: focusing alone left the panel where it was.
    expect(sw).toContain("openFresh");
    expect(sw).toContain(".catch(openFresh)");
    expect(sw).toContain('if (!("navigate" in open)) return openFresh();');
  });

  it("still just focuses when the window is already on the target", () => {
    expect(sw).toContain("if (new URL(open.url).href === target.href) return open.focus();");
  });
});
