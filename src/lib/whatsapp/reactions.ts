/**
 * Reactions belong on a message, not beside it.
 *
 * WhatsApp sends a reaction as its own message, carrying the id of the one it
 * is attached to. Left alone that produced a stray "[Reaction: 👍]" bubble at
 * the bottom of the thread, and our own reactions were written onto the target
 * message and never drawn — so the panel showed no likes at all. "Messges like
 * emoji bhi nahin hai."
 *
 * Lives outside `inbox-ops`, which is server-only, because the realtime path in
 * the browser has to fold a reaction the moment it arrives too.
 */

/** Only what folding needs, so this module stays usable on both sides. */
type Reactable = {
  metaMessageId: string | null;
  messageType: string;
  rawMetadata: Record<string, unknown> | null;
  reactions: { emoji: string; mine: boolean }[];
};

/**
 * Fold reaction rows onto their targets and drop them from the list.
 *
 * A reaction whose target is not in this page is dropped rather than shown
 * loose: the message it belongs to is older than the window, and an emoji with
 * nothing to attach to is the bug this replaces.
 *
 * An empty emoji is a removal — WhatsApp undoes a reaction by sending one with
 * no emoji rather than a delete — so it clears instead of adding.
 *
 * One reaction per side per message, as WhatsApp itself allows: a new emoji
 * replaces the previous one.
 */
export function foldReactions<T extends Reactable>(messages: T[]): T[] {
  const byMetaId = new Map<string, T>();
  for (const m of messages) {
    if (m.metaMessageId) byMetaId.set(m.metaMessageId, m);
  }

  const kept: T[] = [];

  for (const m of messages) {
    const meta = m.rawMetadata ?? {};

    if (m.messageType === "reaction") {
      const target = byMetaId.get(String(meta.reaction_to ?? ""));
      const emoji = String(meta.reaction_emoji ?? "").trim();
      if (target) {
        target.reactions = target.reactions.filter((r) => r.mine);
        if (emoji) target.reactions.push({ emoji, mine: false });
      }
      continue; // never a bubble of its own
    }

    const ours = String(meta.our_reaction ?? "").trim();
    if (ours) m.reactions = [...m.reactions.filter((r) => !r.mine), { emoji: ours, mine: true }];

    kept.push(m);
  }

  return kept;
}
