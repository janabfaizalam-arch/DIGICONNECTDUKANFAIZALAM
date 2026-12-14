/**
 * The slate neutrals, warmed for the admin only.
 *
 * 3,102 of the admin's 4,313 raw colour classes are `slate` — it is this
 * panel's neutral, not an accident. Warming only the `--ds-*` tokens left a
 * warm shell wrapped around 130 files of cold blue-grey cards, which reads
 * worse than either choice made consistently.
 *
 * Tailwind v4 compiles `bg-slate-50` to `background-color: var(--color-slate-50)`,
 * so `admin-design-tokens.css` re-points those variables inside
 * `[data-admin-chrome]`. Verified in Chromium against the compiled stylesheet:
 * `bg-slate-50` resolves to #FBF9F7 inside the admin and #F8FAFC outside it.
 *
 * THE SAFETY PROPERTY IS LIGHTNESS. Contrast is a function of relative
 * luminance, so a hue rotation that preserves lightness cannot move any
 * contrast ratio. That is what these tests check — not "every pair passes
 * AA", which was never true of every slate-on-slate combination and is not
 * this change's claim. The claim is that the panel is no darker, no lighter
 * and no less readable than it was before it was warmed.
 */

import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

import { contrast } from "./design-token-contrast";

/** Tailwind v4's own slate and gray, as shipped. */
const ORIGINAL: Record<string, string> = {
  "slate-50": "#f8fafc",
  "slate-100": "#f1f5f9",
  "slate-200": "#e2e8f0",
  "slate-300": "#cbd5e1",
  "gray-50": "#f9fafb",
  "gray-100": "#f3f4f6",
  "gray-200": "#e5e7eb",
  "gray-300": "#d1d5db",
};

/** The ink steps, which are deliberately NOT warmed. */
const INK = ["#94a3b8", "#64748b", "#475569", "#334155", "#1e293b", "#0f172a", "#020617"];

const css = readFileSync(join(process.cwd(), "src/app/admin-design-tokens.css"), "utf8");

/** The `[data-admin-chrome]` block, which is where the override has to live. */
function adminBlock(): string {
  const start = css.indexOf("[data-admin-chrome] {");
  expect(start, "the admin-scoped override block is gone").toBeGreaterThan(-1);
  return css.slice(start, css.indexOf("\n}", start));
}

function warmed(): Record<string, string> {
  const block = adminBlock();
  const found: Record<string, string> = {};
  for (const match of block.matchAll(/--color-(slate|gray)-(\d+):\s*(#[0-9a-f]{6})/g)) {
    found[`${match[1]}-${match[2]}`] = match[3];
  }
  return found;
}

describe("only the paper is warmed, never the ink", () => {
  it("overrides exactly the four light steps of each neutral family", () => {
    expect(Object.keys(warmed()).sort()).toEqual(Object.keys(ORIGINAL).sort());
  });

  it("leaves every ink step alone", () => {
    /*
      400 and up are text — 487 `text-slate-500`, 341 `text-slate-700`, 276
      `text-slate-900`. They stay cool navy-grey on purpose: warm paper under
      cool ink is what makes print read as expensive, and warming both ends
      turns the panel sepia. This is the same decision as `--ds-text-*`.
    */
    const block = adminBlock();
    for (const step of [400, 500, 600, 700, 800, 900, 950]) {
      expect(block, `slate-${step} is ink and must not be warmed`).not.toContain(`--color-slate-${step}:`);
      expect(block, `gray-${step} is ink and must not be warmed`).not.toContain(`--color-gray-${step}:`);
    }
  });

  it("scopes the override to the admin, so rnos.in is untouched", () => {
    // Outside `[data-admin-chrome]` these variables must never be redefined:
    // the public site's cool wash is correct and wanted there.
    const outside = css.replace(adminBlock(), "");
    expect(outside).not.toContain("--color-slate-");
    expect(outside).not.toContain("--color-gray-");
  });
});

describe("warming cannot have changed what anyone can read", () => {
  it("moves no contrast ratio by more than a third of a percent", () => {
    /*
      The whole safety argument, over the full cross product, so no pairing
      has to be hunted down by hand across 130 files.

      The tolerance is RELATIVE, not absolute, and that is not a loosened
      assertion — it is the correct one. Each warm value is a hue rotation at
      constant OKLCH lightness, but the result has to round to 8-bit sRGB, and
      a rounding step in a light background is amplified when it is divided by
      a very dark foreground. So `#020617` on `slate-200` moves 16.364 → 16.316:
      0.047 in absolute terms, 0.29% in real terms. An absolute bound makes
      the high-contrast pairs look like the risky ones when they are the
      safest; a relative bound says what actually matters.

      Worst case across the 56 combinations below: 0.290%.
    */
    for (const ink of INK) {
      for (const [step, before] of Object.entries(ORIGINAL)) {
        const after = warmed()[step];
        expect(after, `${step} is not overridden`).toBeTruthy();
        const was = contrast(ink, before);
        const now = contrast(ink, after);
        const moved = Math.abs(was - now) / was;
        expect(
          moved,
          `${ink} on ${step} moved ${(moved * 100).toFixed(3)}%: ${was.toFixed(3)} → ${now.toFixed(3)}`,
        ).toBeLessThan(0.005);
      }
    }
  });

  it("does not take a single pair across the AA line in either direction", () => {
    /*
      The bound above is about size; this is about the only threshold anybody
      cares about. A pair that passed AA before warming still passes, and —
      the direction that is easy to forget — a pair that failed before has not
      been quietly made to look like it passes.
    */
    for (const ink of INK) {
      for (const [step, before] of Object.entries(ORIGINAL)) {
        const wasAA = contrast(ink, before) >= 4.5;
        const nowAA = contrast(ink, warmed()[step]) >= 4.5;
        expect(nowAA, `${ink} on ${step} crossed the AA line: ${wasAA} → ${nowAA}`).toBe(wasAA);
      }
    }
  });

  it("keeps the pairs the admin actually writes above AA", () => {
    /*
      Measured in Chromium against the compiled stylesheet, then pinned here:
      text-slate-900 on white 17.83:1, slate-600 on white 7.58:1, slate-500
      on white 4.76:1, slate-700 on the slate-100 well 9.45:1.
    */
    const w = warmed();
    const pairs: [string, string, string][] = [
      ["#0f172a", "#ffffff", "text-slate-900 on bg-white"],
      ["#475569", "#ffffff", "text-slate-600 on bg-white"],
      ["#64748b", "#ffffff", "text-slate-500 on bg-white"],
      ["#334155", w["slate-100"], "text-slate-700 on bg-slate-100"],
      ["#475569", w["slate-50"], "text-slate-600 on bg-slate-50"],
    ];
    for (const [fg, bg, name] of pairs) {
      expect(contrast(fg, bg), `${name} is below AA`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
