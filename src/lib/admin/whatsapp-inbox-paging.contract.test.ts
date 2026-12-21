/**
 * Every chat stays reachable.
 *
 * "purani whatsapp chats auto delete ho rahin" — 20 December 2026.
 *
 * Nothing was deleting them. `whatsapp_messages` was checked against
 * production and holds an unbroken run of days from 1 October onward, and no
 * cron in `vercel.json` touches either WhatsApp table. What happened is that
 * the inbox asked the API for 50 conversations, never sent a `page`, and so
 * never asked again — while the database held 189. The oldest 139 could not be
 * reached by any means except search, and every new chat pushed one more out
 * of sight.
 *
 * From the outside that is indistinguishable from a chat being deleted, which
 * is why it was reported as one. The list pages now, and these are the pieces
 * that make it page.
 */

import { describe, expect, it } from "vitest";

import { readCode } from "@/lib/testing/source";

const client = readCode("src/components/admin/whatsapp-inbox/admin-whatsapp-inbox-client.tsx");
const list = readCode("src/components/admin/whatsapp-inbox/inbox-conversation-list.tsx");
const route = readCode("src/app/api/admin/whatsapp-inbox/conversations/route.ts");
const ops = readCode("src/lib/whatsapp/inbox-ops.ts");

describe("the inbox can reach past the first page", () => {
  it("asks the API for a page, not just a page size", () => {
    // This is the whole bug: `pageSize: "50"` with no `page` key.
    expect(client).toContain("page: String(page)");
    expect(client).toContain("pageSize: String(PAGE_SIZE)");
  });

  it("keeps a page counter and asks for the next one", () => {
    expect(client).toContain("const next = loadedPagesRef.current + 1;");
    expect(client).toContain("setLoadedPages(next)");
  });

  it("reads the server's total, so the screen knows what it has not loaded", () => {
    expect(client).toContain("setTotalConversations(");
    expect(client).toContain("hasMore={conversations.length < totalConversations}");
  });

  it("stops asking when a page comes back empty", () => {
    // Otherwise a short final page turns into an endless request loop at the
    // bottom of the list.
    expect(client).toContain("if (!data?.conversations?.length)");
  });

  it("still has a server that honours both parameters", () => {
    expect(route).toContain('url.searchParams.get("page")');
    expect(route).toContain('url.searchParams.get("pageSize")');
    expect(ops).toContain("const from = (page - 1) * pageSize;");
    expect(ops).toContain('.select("*", { count: "exact" })');
  });
});

describe("a refresh does not throw away what was loaded", () => {
  it("merges page 1 into a longer list instead of replacing it", () => {
    /*
      A silent refresh runs on every realtime event. Replacing the list with
      page 1 would snap a 150-row list back to 50 each time a message arrived
      — the same disappearing act, just faster.
    */
    expect(client).toContain("silent && prev.length > PAGE_SIZE");
    expect(client).toContain("mergeConversations(prev, data.conversations ?? [])");
  });

  it("keys the merge by id and re-sorts, so a bumped chat does not appear twice", () => {
    expect(client).toContain("const byId = new Map(existing.map((c) => [c.id, c]));");
    expect(client).toContain("for (const conv of incoming) byId.set(conv.id, conv);");
    expect(client).toContain("localeCompare");
  });

  it("resets to page 1 only when the operator asked for a reload", () => {
    expect(client).toContain("if (!silent) setLoadedPages(1);");
  });
});

describe("the list loads older chats as it is scrolled", () => {
  it("listens for scroll on the element rather than through React", () => {
    /*
      The JSX `onScroll` prop is the obvious way to write this and it did not
      fire — measured in Chromium against a 189-row list, which stayed at 50
      rows through forty wheel events. `scroll` does not bubble, so it is the
      one event worth stepping around the synthetic system for. With the
      native listener the same test reaches all 189 and the footer reads
      "All 189 chats".
    */
    expect(list).toContain('el.addEventListener("scroll", onScroll, { passive: true })');
    expect(list).toContain('el.removeEventListener("scroll", onScroll)');
    expect(list).not.toContain("onScroll={handleScroll}");
  });

  it("loads before the scrollbar hits the very bottom", () => {
    // A list that only loads once pinned to the bottom always shows a gap.
    expect(list).toContain("el.scrollHeight - el.scrollTop - el.clientHeight < 200");
  });

  it("reads hasMore and loadingMore through a ref, so the listener binds once", () => {
    // Re-binding on every state change is how a scroll listener ends up
    // attached twice and paging two at a time.
    expect(list).toContain("canLoadRef.current = hasMore && !loadingMore && !loading");
    expect(list).toContain("if (!canLoadRef.current) return;");
  });

  it("offers a button too, for a short list and for a keyboard", () => {
    expect(list).toContain("Load older chats");
    expect(list).toContain("onClick={onLoadMore}");
  });

  it("says how many of how many are on screen", () => {
    // So "where did my old chats go" has an answer visible on the screen
    // rather than one that has to be inferred.
    expect(list).toContain("`Showing ${filteredConversations.length} of ${total}`");
    expect(list).toContain("All ${filteredConversations.length} chat");
  });
});
