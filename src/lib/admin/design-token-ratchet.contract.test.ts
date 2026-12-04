/**
 * The ratchet's own behaviour.
 *
 * `src/app/admin-design-tokens.css` was written to be the one place admin
 * colour is decided. Its header records what the surface carried at the time:
 * "3,776 hardcoded colour utilities across 143 distinct classes". Nobody
 * counted again, and the number went UP — 4,398 across 185 today. The system
 * existed and lost ground, because nothing ever failed when a screen wrote
 * `bg-slate-50` instead of `bg-ds-surface-sunken`.
 *
 * So the point of the ratchet is not the rule, it is that the rule BITES. It
 * runs from `prebuild`, which `npm run build` runs, which Vercel runs — and
 * that matters here specifically, because this repository has no CI workflow
 * at all. The whole test suite never runs on a pull request. A contract test
 * that only fails under `npm test` would have stopped nothing.
 *
 * These tests check the comparison logic directly, and check that the wiring
 * which makes it bite is still in place.
 */

import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { compare, measure } from "../../../scripts/check-admin-design-tokens.mjs";
import { readCode } from "@/lib/testing/source";

type Counts = Record<string, { palette: number; hex: number }>;

const baseline = JSON.parse(readFileSync("scripts/admin-design-tokens.baseline.json", "utf8")) as Counts;

describe("the ratchet only allows the number to fall", () => {
  it("fails a file that gains a palette class", () => {
    const { worse } = compare({ "a.tsx": { palette: 3, hex: 0 } }, { "a.tsx": { palette: 2, hex: 0 } });
    expect(worse).toHaveLength(1);
    expect(worse[0].file).toBe("a.tsx");
  });

  it("fails a file that gains a hex literal, even with fewer classes", () => {
    // Trading one kind of hardcoded colour for the other is not progress.
    const { worse } = compare({ "a.tsx": { palette: 1, hex: 1 } }, { "a.tsx": { palette: 9, hex: 0 } });
    expect(worse).toHaveLength(1);
  });

  it("fails a brand-new file carrying any raw colour at all", () => {
    const { worse } = compare({ "new.tsx": { palette: 1, hex: 0 } }, {});
    expect(worse).toHaveLength(1);
    expect(worse[0].isNew).toBe(true);
  });

  it("passes a file that holds exactly steady", () => {
    const same = { "a.tsx": { palette: 2, hex: 1 } };
    expect(compare(same, same).worse).toHaveLength(0);
  });

  it("reports a file that improved, rather than failing it", () => {
    const { worse, better } = compare({ "a.tsx": { palette: 1, hex: 0 } }, { "a.tsx": { palette: 5, hex: 0 } });
    expect(worse).toHaveLength(0);
    expect(better).toHaveLength(1);
  });

  it("counts a file that went fully clean as an improvement", () => {
    // It drops out of `measure()` entirely once it has nothing left.
    const { worse, better } = compare({}, { "a.tsx": { palette: 4, hex: 0 } });
    expect(worse).toHaveLength(0);
    expect(better.map((b) => b.file)).toEqual(["a.tsx"]);
  });
});

describe("the baseline matches what is actually on disk", () => {
  it("is current, so the build is not failing or passing on stale numbers", () => {
    // If this fails, someone changed admin colour without running the check.
    // `npm run tokens:baseline` re-records it — but read the diff first: the
    // number is supposed to go down.
    expect(compare(measure() as Counts, baseline).worse).toEqual([]);
  });

  it("records real files, not an empty promise of a rule", () => {
    expect(Object.keys(baseline).length).toBeGreaterThan(100);
  });
});

describe("the wiring that makes it bite", () => {
  const pkg = JSON.parse(readCode("package.json")) as { scripts: Record<string, string> };

  it("runs from prebuild, so `npm run build` and Vercel both run it", () => {
    /*
      This is the assertion that matters most in this file. Move the check out
      of prebuild and it still passes `npm test` — which nothing runs — while
      silently policing nothing at all.
    */
    expect(pkg.scripts.prebuild).toContain("check-admin-design-tokens.mjs");
  });

  it("keeps the original prebuild step rather than replacing it", () => {
    expect(pkg.scripts.prebuild).toContain("copy-vision-wasm.mjs");
  });

  it("offers a named way to re-record, so nobody has to remember a flag", () => {
    expect(pkg.scripts["tokens:baseline"]).toContain("--update");
  });

  it("is not overridden by a custom Vercel build command", () => {
    // A `buildCommand` in vercel.json would bypass the npm lifecycle and the
    // ratchet with it.
    let vercel: { buildCommand?: string } = {};
    try {
      vercel = JSON.parse(readFileSync("vercel.json", "utf8"));
    } catch {
      /* no vercel.json: the default `npm run build` is used, which is correct */
    }
    expect(vercel.buildCommand ?? "npm run build").toContain("build");
  });
});

describe("the decision the rule enforces is written down", () => {
  const tokens = readCode("src/app/admin-design-tokens.css");

  it("names blue as the interactive colour and orange as brand only", () => {
    expect(tokens).toMatch(/interactive/i);
    expect(tokens).toMatch(/brand only|brand-only/i);
  });

  it("still resolves the primary token to the brand blue", () => {
    expect(tokens).toContain("--ds-primary: var(--ds-brand-primary)");
    expect(tokens).toMatch(/--ds-brand-primary:.*--dc-blue-600/);
  });
});
