/**
 * Why the sidebar would not stay put.
 *
 * The sidebar was already `sticky top-0 h-screen`, which should have been
 * enough, and it scrolled away with the page anyway — leaving its footer
 * floating mid-air over the content.
 *
 * The cause is not in the sidebar. `overflow-x: hidden` on an ancestor makes
 * that ancestor a scroll container, and a scroll container is what
 * `position: sticky` sticks TO. The sidebar was dutifully sticking to a box
 * that scrolls with the document.
 *
 * Measured in Chromium rather than reasoned about, on a page reproducing the
 * shell's exact nesting:
 *
 *   overflow-x: visible   sticky HOLDS   clips overflow: no
 *   overflow-x: hidden    sticky breaks  clips overflow: yes
 *   overflow-x: clip      sticky HOLDS   clips overflow: yes
 *
 * `clip` is the whole fix: it clips identically and creates no scroll
 * container. The decorative orbs never depended on the ancestor anyway —
 * `.dc-ambient-layer` has its own `overflow: hidden`.
 *
 * Three ancestors had it, and the third is the one worth remembering: `<main>`
 * wraps every admin page, so it decided whether ANY page's sticky element
 * could stick. The dashboard header added one commit earlier could not, and
 * nothing would have reported that.
 */

import { describe, expect, it } from "vitest";

import { readCode } from "@/lib/testing/source";

const shell = readCode("src/components/admin/admin-shell.tsx");

/** Only real class usage; the explanatory comments mention the word. */
function hiddenOverflowClasses(source: string): string[] {
  return (source.match(/className=\{?["'`][^"'`]*\boverflow-x-hidden\b[^"'`]*["'`]/g) ?? []);
}

describe("nothing in the admin chrome breaks position: sticky", () => {
  it("uses overflow-x-clip, never overflow-x-hidden", () => {
    expect(hiddenOverflowClasses(shell)).toEqual([]);
    expect(shell).toContain("overflow-x-clip");
  });

  it("clips on all three ancestors that wrap something sticky", () => {
    // The page shell, the content column (the admin header is sticky), and
    // <main> (every page's own sticky elements, the dashboard's included).
    expect((shell.match(/overflow-x-clip/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });

  it("keeps the sidebar sticky and full height", () => {
    const aside = shell.slice(shell.indexOf("<aside"), shell.indexOf("</aside>"));
    expect(aside).toContain("sticky top-0");
    expect(aside).toContain("h-screen");
  });

  it("gives the nav its own scroll, so a long list never pushes the footer away", () => {
    const aside = shell.slice(shell.indexOf("<aside"), shell.indexOf("</aside>"));
    expect(aside).toContain("overflow-y-auto");
  });
});

describe("the sidebar stops shouting", () => {
  it("does not paint logout as the loudest element on the panel", () => {
    /*
      It was a full-width navy slab with a drop shadow — the largest, darkest,
      highest-contrast thing in the product, for its least-used action, and on
      a scrolled sidebar the only thing still on screen.
    */
    const footer = shell.slice(shell.indexOf("<LogoutButton") - 900, shell.indexOf("<LogoutButton") + 700);
    expect(footer).not.toMatch(/bg-\[var\(--dc-blue-deep\)\]/);
    expect(footer).not.toMatch(/shadow-\[0_10px_22px/);
    expect(footer).toContain("bg-transparent");
  });

  it("still makes it obvious on hover, because signing out should not be a guess", () => {
    const footer = shell.slice(shell.indexOf("<LogoutButton"), shell.indexOf("<LogoutButton") + 700);
    expect(footer).toContain("hover:text-ds-danger");
  });
});

describe("the texture sits behind the panel, not over it", () => {
  /*
    "kuchh texture deo". The grain is one `::before` of fractal noise at 2.5%
    opacity, and WHERE it is attached is the whole of whether it works.

    `.dc-ambient-layer` is already `position: absolute; z-index: -1` with its
    own `overflow: hidden` — a layer behind the entire shell. Attached there,
    the noise paints under everything. Attached to the shell root or the
    sidebar instead, the same pseudo-element lands in the same stacking
    context as the content, where an absolutely-positioned box paints ABOVE
    every sibling that is not itself positioned: a grey film over half the
    panel that is too faint to notice and impossible to explain later.

    Measured in Chromium against the compiled stylesheet: with the grain on
    the ambient layer, an empty background goes from 1 flat colour to 35 and
    the darkest pixel of a paragraph stays at exactly 31 — the texture is
    visible and the ink is untouched. Moved to the root, the ink changes.
  */
  it("attaches the grain to the ambient layer and nowhere else", () => {
    expect(shell).toContain('className="dc-ambient-layer ds-grain"');
    expect(shell.match(/ds-grain/g) ?? [], "the grain is attached in more than one place").toHaveLength(1);
  });

  it("keeps it off the shell root, where it would paint over the page", () => {
    const root = shell.slice(shell.indexOf("data-admin-chrome"), shell.indexOf("dc-ambient-layer"));
    expect(root).not.toContain("ds-grain");
  });
});
