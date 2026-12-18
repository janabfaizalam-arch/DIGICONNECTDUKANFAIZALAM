/**
 * The WhatsApp workspace's finish.
 *
 * "premium proffeshnol minmal animated clear liquid glass like apple fast
 * smooth secure advance smart" — 17 December 2026. What that turned into is
 * four decisions, and each one is the sort that quietly comes undone the next
 * time somebody is in a hurry:
 *
 *   1. Glass belongs on chrome that content scrolls under, and nowhere else.
 *   2. The press curve, the focus ring and the tap delay live in one class
 *      each, not re-typed per control.
 *   3. Colour comes from the token layer; status colour comes from the tone
 *      map, which both the list and the header read.
 *   4. Only the tail of a thread animates.
 *
 * The browser checks are in the file's history rather than here: this
 * repository runs vitest in a node environment with no DOM, so what can be
 * pinned is the source. What was verified in Chromium, at 390px and 1440px,
 * in both themes: the glass bars resolve to a real `backdrop-filter`, the
 * bubbles animate, the dialog takes focus and closes on Escape.
 */

import { describe, expect, it } from "vitest";

import { readCode } from "@/lib/testing/source";

const tokens = readCode("src/app/admin-design-tokens.css");
const workspace = readCode("src/components/admin/whatsapp/workspace/whatsapp-workspace.tsx");
const list = readCode("src/components/admin/whatsapp-inbox/inbox-conversation-list.tsx");
const thread = readCode("src/components/admin/whatsapp-inbox/inbox-chat-thread.tsx");
const picker = readCode("src/components/admin/whatsapp-inbox/inbox-template-picker.tsx");
const drawer = readCode("src/components/admin/whatsapp-inbox/inbox-customer-drawer.tsx");
const shell = readCode("src/components/admin/whatsapp-inbox/admin-whatsapp-inbox-client.tsx");

const SCREENS = { list, thread, picker, drawer, shell, workspace };

/**
 * A raw Tailwind palette class — the same expression the design-token ratchet
 * in `scripts/check-admin-design-tokens.mjs` counts.
 */
const PALETTE_CLASS =
  /\b(?:bg|text|border|ring|from|via|to|divide|placeholder|decoration|outline|shadow|fill|stroke|accent|caret)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|100|200|300|400|500|600|700|800|900|950)\b/g;

describe("colour comes from the token layer", () => {
  it.each(Object.entries(SCREENS))("%s writes no raw palette class", (_name, source) => {
    // The ratchet lets a file hold whatever it already held. These six are at
    // zero, and this is what keeps them there — the ratchet alone would allow
    // one back as long as the file's own count did not rise above its old
    // baseline, which for a file recorded at zero is the same thing, but the
    // ratchet runs from `prebuild` and the suite runs on a laptop.
    expect(source.match(PALETTE_CLASS) ?? []).toEqual([]);
  });

  it.each(Object.entries(SCREENS))("%s writes no hex literal", (_name, source) => {
    expect(source.match(/#[0-9a-fA-F]{6}\b/g) ?? []).toEqual([]);
  });

  it("reads a conversation's status colour from one map, in both places", () => {
    // The list said resolved was `bg-emerald-100 text-emerald-800` and the
    // header said `bg-blue-100 text-blue-800` for open, each decided inline.
    for (const source of [list, thread]) {
      expect(source).toContain("CONVERSATION_STATUS_TONE");
      expect(source).toContain("STATUS_TONE_CLASS[toneFrom(CONVERSATION_STATUS_TONE");
    }
  });
});

describe("glass goes on chrome, not on content", () => {
  it("defines the glass with saturation and an opaque fallback", () => {
    // Blur alone greys whatever is behind it; saturate puts the colour back.
    expect(tokens).toContain("--ds-glass-blur: blur(20px) saturate(180%)");
    // Without backdrop-filter the bar is 72% white over live text.
    expect(tokens).toContain("@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))");
  });

  it("puts it on the bars a list or a thread passes beneath", () => {
    expect(list).toContain('className="ds-glass sticky top-0 z-20');
    expect(thread).toContain('className="ds-glass-strong z-20 flex h-14');
    expect(thread).toContain('className="ds-glass-strong flex-shrink-0 space-y-2 border-t');
    expect(workspace).toContain('"ds-glass-strong order-2 flex shrink-0 items-stretch');
  });

  it("keeps it off a chat row and off a message bubble", () => {
    // A frosted row over a static background is a repaint for no depth.
    const row = list.slice(list.indexOf("filteredConversations.map"));
    expect(row).not.toContain("ds-glass");
    const bubble = thread.slice(thread.indexOf("relative max-w-[85%]"), thread.indexOf("senderType === \"bot\""));
    expect(bubble).not.toContain("ds-glass");
  });
});

describe("the press, the ring and the tap delay are each in one place", () => {
  it("scales on press with the Apple curve, and not under reduced motion", () => {
    expect(tokens).toContain("transform var(--ds-motion-fast) var(--ds-ease-spring)");
    expect(tokens).toContain(".ds-pressable:active:not(:disabled)");
    expect(tokens).toContain("transform: scale(0.97)");
    // A row is wide, so the same 3% is a lot of travel.
    expect(tokens).toContain(".ds-pressable-row:active:not(:disabled)");
  });

  it("drops the 300ms double-tap wait, which is most of 'fast'", () => {
    expect(tokens).toContain("touch-action: manipulation");
  });

  it("shows the ring to a Tab key and not to a mouse click", () => {
    expect(tokens).toContain(".ds-focusable:focus-visible");
    expect(tokens).toContain("box-shadow: var(--ds-focus-ring)");
  });

  it.each(Object.entries(SCREENS))("%s reaches for the shared classes", (_name, source) => {
    expect(source).toContain("ds-pressable");
    expect(source).toContain("ds-focusable");
  });
});

describe("motion stays off the scrollback", () => {
  it("animates only the newest few bubbles", () => {
    // A thread of two hundred animating on mount is two hundred composited
    // layers, and the dropped frame shows on the phones this runs on.
    expect(thread).toContain("const ANIMATED_TAIL = 6");
    expect(thread).toContain("index >= messages.length - ANIMATED_TAIL");
    expect(thread).toContain('isTail && "ds-bubble-in"');
  });

  it("switches the rise off for anyone who asked for less motion", () => {
    const reduced = tokens.slice(tokens.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toContain(".ds-bubble-in");
    expect(reduced).toContain("animation: none");
  });
});

describe("the conversation is reachable with a keyboard and a thumb", () => {
  it("closes the template dialog on Escape", () => {
    // It had one way out: the × in the far top corner, over a composer the
    // dialog is covering.
    expect(picker).toContain('if (event.key === "Escape" && !sending)');
    expect(picker).toContain('document.addEventListener("keydown", onKeyDown)');
  });

  it("focuses the first field from an effect that only watches isOpen", () => {
    /*
      This is the bug the browser found. Sharing the Escape effect meant
      depending on `onClose`, which the thread passes as an inline arrow — a
      new function every render, so the effect re-ran and its cleanup
      cancelled the pending focus. `document.activeElement` stayed `body`.
    */
    expect(picker).toContain("requestAnimationFrame(() => firstFieldRef.current?.focus())");
    expect(picker).toContain("}, [isOpen]);");
  });

  it("names the dialog for a screen reader", () => {
    expect(picker).toContain('role="dialog"');
    expect(picker).toContain('aria-modal="true"');
    expect(picker).toContain('aria-labelledby="template-picker-title"');
  });

  it("keeps the send button clear of the home indicator", () => {
    // The workspace's tab bar carries the inset, but it hides while a
    // conversation is open — so the composer has to carry its own.
    expect(thread).toContain("pb-[max(0.75rem,env(safe-area-inset-bottom))]");
  });
});

describe("selecting a row does not move the row", () => {
  it("draws the marker inside the row instead of growing a border", () => {
    /*
      `border-l-4` took 4px out of the row and shifted every child sideways
      on tap. The selected branch now only tints; the marker is a positioned
      span, which takes no part in layout.

      Asserted on the ternary rather than on the whole file, because the file
      still says the words `border-l-4` in the comment that records why.
    */
    const selectedBranch = list.slice(
      list.indexOf("isSelected\n"),
      list.indexOf("hover:bg-ds-surface-sunken/70"),
    );
    expect(selectedBranch).toContain("bg-ds-primary-soft");
    expect(selectedBranch).not.toContain("border-l");
    expect(list).toContain("absolute inset-y-1 left-0 w-1 rounded-r-full bg-ds-primary");
  });
});
