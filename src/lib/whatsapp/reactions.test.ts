import { describe, expect, it } from "vitest";

import { foldReactions } from "@/lib/whatsapp/reactions";

type Msg = {
  id: string;
  metaMessageId: string | null;
  messageType: string;
  rawMetadata: Record<string, unknown> | null;
  reactions: { emoji: string; mine: boolean }[];
};

const msg = (over: Partial<Msg> & { id: string }): Msg => ({
  metaMessageId: `wamid.${over.id}`,
  messageType: "text",
  rawMetadata: null,
  reactions: [],
  ...over,
});

describe("reactions land on the message they belong to", () => {
  it("puts the customer's emoji on the message, not in the thread", () => {
    // The bug: this arrived as a loose "[Reaction: 👍]" bubble.
    const out = foldReactions([
      msg({ id: "a" }),
      msg({
        id: "r1",
        messageType: "reaction",
        rawMetadata: { reaction_to: "wamid.a", reaction_emoji: "👍" },
      }),
    ]);

    expect(out).toHaveLength(1);
    expect(out[0].id).toBe("a");
    expect(out[0].reactions).toEqual([{ emoji: "👍", mine: false }]);
  });

  it("shows the reaction we sent", () => {
    const out = foldReactions([msg({ id: "a", rawMetadata: { our_reaction: "❤️" } })]);
    expect(out[0].reactions).toEqual([{ emoji: "❤️", mine: true }]);
  });

  it("keeps both sides on the same message", () => {
    const out = foldReactions([
      msg({ id: "a", rawMetadata: { our_reaction: "🙏" } }),
      msg({
        id: "r1",
        messageType: "reaction",
        rawMetadata: { reaction_to: "wamid.a", reaction_emoji: "😂" },
      }),
    ]);

    expect(out[0].reactions).toHaveLength(2);
    expect(out[0].reactions).toContainEqual({ emoji: "🙏", mine: true });
    expect(out[0].reactions).toContainEqual({ emoji: "😂", mine: false });
  });

  it("an empty emoji removes the customer's reaction", () => {
    // WhatsApp undoes a reaction by sending one with no emoji.
    const out = foldReactions([
      msg({ id: "a" }),
      msg({
        id: "r1",
        messageType: "reaction",
        rawMetadata: { reaction_to: "wamid.a", reaction_emoji: "👍" },
      }),
      msg({
        id: "r2",
        messageType: "reaction",
        rawMetadata: { reaction_to: "wamid.a", reaction_emoji: "" },
      }),
    ]);

    expect(out[0].reactions).toEqual([]);
  });

  it("a newer emoji replaces the older one", () => {
    const out = foldReactions([
      msg({ id: "a" }),
      msg({ id: "r1", messageType: "reaction", rawMetadata: { reaction_to: "wamid.a", reaction_emoji: "👍" } }),
      msg({ id: "r2", messageType: "reaction", rawMetadata: { reaction_to: "wamid.a", reaction_emoji: "😮" } }),
    ]);

    expect(out[0].reactions).toEqual([{ emoji: "😮", mine: false }]);
  });

  it("drops a reaction whose message is older than this page", () => {
    // Better than drawing an emoji with nothing to attach it to — which is
    // exactly the bubble this replaces.
    const out = foldReactions([
      msg({ id: "a" }),
      msg({ id: "r1", messageType: "reaction", rawMetadata: { reaction_to: "wamid.gone", reaction_emoji: "👍" } }),
    ]);

    expect(out).toHaveLength(1);
    expect(out[0].reactions).toEqual([]);
  });

  it("leaves ordinary messages untouched", () => {
    const out = foldReactions([msg({ id: "a" }), msg({ id: "b" }), msg({ id: "c" })]);
    expect(out.map((m) => m.id)).toEqual(["a", "b", "c"]);
  });
});
