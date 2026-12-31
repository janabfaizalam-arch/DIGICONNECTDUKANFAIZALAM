import { describe, expect, it } from "vitest";

import {
  WHATSAPP_WORKSPACE_PATH,
  readChatParam,
  whatsappNotificationUrl,
} from "@/lib/whatsapp/notification-target";

describe("where a WhatsApp notification lands", () => {
  it("opens the workspace on the chats section, at that conversation", () => {
    expect(whatsappNotificationUrl("abc-123")).toBe(
      "/admin/whatsapp?section=chats&chat=abc-123",
    );
  });

  it("never points at the old inbox route, which is now only a redirect", () => {
    // The notification used to send the operator to /admin/whatsapp-inbox,
    // which redirected to the chat list and never to the chat itself.
    expect(whatsappNotificationUrl("abc-123")).not.toContain("whatsapp-inbox");
    expect(whatsappNotificationUrl("abc-123").startsWith(WHATSAPP_WORKSPACE_PATH)).toBe(true);
  });

  it("falls back to the chat list when there is no conversation", () => {
    expect(whatsappNotificationUrl(null)).toBe("/admin/whatsapp?section=chats");
    expect(whatsappNotificationUrl("   ")).toBe("/admin/whatsapp?section=chats");
  });

  it("escapes the id rather than letting it add query keys of its own", () => {
    expect(whatsappNotificationUrl("a&section=outbox")).toBe(
      "/admin/whatsapp?section=chats&chat=a%26section%3Doutbox",
    );
  });

  it("stays a path, so it cannot send anybody to another site", () => {
    expect(whatsappNotificationUrl("x").startsWith("/")).toBe(true);
  });

  it("reads the conversation back out of the query the page receives", () => {
    expect(readChatParam("abc-123")).toBe("abc-123");
    // Next hands a list when the key repeats.
    expect(readChatParam(["abc-123", "other"])).toBe("abc-123");
    expect(readChatParam(undefined)).toBeNull();
    expect(readChatParam("  ")).toBeNull();
  });

  it("round-trips: what the push writes is what the page reads", () => {
    const id = "9f4c-21";
    const url = new URL(whatsappNotificationUrl(id), "https://example.test");
    expect(readChatParam(url.searchParams.get("chat") ?? undefined)).toBe(id);
  });
});
