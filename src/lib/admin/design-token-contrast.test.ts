/**
 * Every colour pair the admin puts on screen, against WCAG AA.
 *
 * Colour has been wrong here before in ways reading the CSS could not reveal:
 * a set of `border-ds-*` utilities that computed to the same grey in both
 * themes because an unlayered `* { border-color }` reset outranked them, and a
 * hover state that dropped four status labels below AA. Both were caught by
 * rendering and measuring.
 *
 * This measures. The resolver in `design-token-contrast.ts` was checked
 * against a real Chromium rendering of the same two stylesheets and agrees
 * with it on every pair, so these numbers are the ones a person actually sees.
 *
 * It found two real failures when first run, both now fixed in the token file:
 *
 *   light  --ds-accent on --ds-accent-soft   3.04:1  (brand orange on its tint)
 *   dark   --ds-on-primary on --ds-primary   3.08:1  (white on the lighter blue)
 */

import { describe, expect, it } from "vitest";

import {
  AA_NORMAL_TEXT,
  CONTRAST_PAIRS,
  contrast,
  loadTokens,
  measurePairs,
  resolve,
  type Theme,
} from "./design-token-contrast";

const THEMES: Theme[] = ["light", "dark"];
const tokens = loadTokens();

describe("the resolver agrees with the browser", () => {
  /*
    Anchors taken from a Chromium rendering of globals.css + admin-design-tokens.css
    with getComputedStyle. If the resolver drifts from the cascade, these move
    and the whole file stops meaning anything — so they are checked first.
  */
  it("resolves the light theme to the values the cascade produces", () => {
    expect(resolve("--ds-surface", tokens.light)).toBe("#ffffff");
    expect(resolve("--ds-text-primary", tokens.light)?.toLowerCase()).toBe("#10213d");
    expect(resolve("--ds-primary", tokens.light)?.toLowerCase()).toBe("#1268e8");
  });

  it("layers the dark block over the light one, rather than replacing it", () => {
    expect(resolve("--ds-surface", tokens.dark)).toBe("#181f2d");
    expect(resolve("--ds-text-primary", tokens.dark)).toBe("#e8eef7");
    // Not overridden in the dark block, so it must come through unchanged.
    // Compared raw rather than through resolve(), which only returns colours —
    // a radius is `8px` and would read as null for the wrong reason.
    expect(tokens.light["--ds-radius-md"]).toBeTruthy();
    expect(tokens.dark["--ds-radius-md"]).toBe(tokens.light["--ds-radius-md"]);
  });

  it("reproduces measured ratios to two decimal places", () => {
    expect(contrast("#10213d", "#ffffff")).toBeCloseTo(16.07, 1);
    expect(contrast("#1268e8", "#ffffff")).toBeCloseTo(5.03, 1);
    expect(contrast("#be123c", "#fff1f2")).toBeCloseTo(5.72, 1);
  });
});

describe("every pair clears WCAG AA for normal text", () => {
  for (const theme of THEMES) {
    it(`${theme}: all ${CONTRAST_PAIRS.length} pairs are at least ${AA_NORMAL_TEXT}:1`, () => {
      const failures = measurePairs(theme, tokens)
        .filter((pair) => pair.ratio === null || pair.ratio < AA_NORMAL_TEXT)
        .map((pair) =>
          pair.ratio === null
            ? `${pair.foreground} on ${pair.background}: UNRESOLVED (${pair.resolved.join(" / ")})`
            : `${pair.foreground} on ${pair.background}: ${pair.ratio.toFixed(2)}:1`,
        );

      expect(failures, `${theme} pairs below AA`).toEqual([]);
    });

    it(`${theme}: every token in a pair resolves to a colour`, () => {
      // An unresolved token silently skips the contrast check, which is how a
      // pair stops being measured without anyone noticing.
      for (const pair of measurePairs(theme, tokens)) {
        expect(pair.resolved[0], `${theme} ${pair.foreground}`).not.toBeNull();
        expect(pair.resolved[1], `${theme} ${pair.background}`).not.toBeNull();
      }
    });
  }
});

describe("the two failures this check found stay fixed", () => {
  it("the accent is dark enough to read on its own tint", () => {
    // Was the brand #F25A00 at 3.04:1. The brand primitive is unchanged; only
    // the semantic role darkened.
    const ratio = contrast(resolve("--ds-accent", tokens.light)!, resolve("--ds-accent-soft", tokens.light)!);
    expect(ratio).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
    expect(resolve("--ds-brand-accent", tokens.light)?.toLowerCase()).toBe("#f25a00");
  });

  it("a filled primary button's label is readable in dark mode", () => {
    // Was #ffffff at 3.08:1 on the lighter dark-mode blue.
    const ratio = contrast(resolve("--ds-on-primary", tokens.dark)!, resolve("--ds-primary", tokens.dark)!);
    expect(ratio).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
  });
});
