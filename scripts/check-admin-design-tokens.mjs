#!/usr/bin/env node
/**
 * The ratchet that stops the admin panel's colour drifting back.
 *
 * `src/app/admin-design-tokens.css` defines the semantic layer and says, in
 * its own header, that when it was written the admin surface carried "3,776
 * hardcoded colour utilities across 143 distinct classes". Nobody counted
 * again. Today it is 4,398 across 185 — the system was built and then lost
 * 622 occurrences of ground, because nothing ever failed when a screen wrote
 * `bg-slate-50` instead of `bg-ds-surface-sunken`.
 *
 * Migrating 4,398 call sites in one change is not realistic and not the point.
 * What matters is that the number only goes DOWN. So this records a per-file
 * baseline and fails when a file goes above it, or when a NEW file carries any
 * raw colour at all.
 *
 * It runs from `prebuild`, which means `next build` runs it, which means
 * Vercel runs it. That matters here: this repository has no CI workflow, so
 * the test suite never runs on a pull request. A contract test alone would not
 * have stopped anything.
 *
 *   node scripts/check-admin-design-tokens.mjs            # check (build does this)
 *   node scripts/check-admin-design-tokens.mjs --update   # re-record the baseline
 *
 * The baseline may only be re-recorded downward by the check itself. Running
 * `--update` after adding violations is possible, and is exactly the sort of
 * thing a reviewer should catch: the diff shows the number going up.
 */

import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ROOT = process.cwd();
const BASELINE = join(ROOT, "scripts", "admin-design-tokens.baseline.json");

/**
 * The surfaces this rule governs. A directory or a single file; everything
 * else is out of scope for now.
 *
 * The applications queue is listed by name because it lives in
 * `src/components/portal/`, outside both admin directories, and so was never
 * watched — one of the six screens this shop opens every day, with no guard
 * on it at all. It is at zero raw colour as of this entry, so naming it here
 * costs nothing and keeps it there.
 *
 * The rest of `src/components/portal/` is NOT pulled in with it. Doing that
 * would add a few hundred raw classes to the baseline in one go, most of them
 * on `csc-olympiad-interactive.tsx`, which is a public page rather than an
 * admin one. Widening the scope is its own decision, not a side effect of
 * fixing a screen.
 */
const SCOPES = [
  "src/app/admin",
  "src/components/admin",
  "src/components/portal/admin-applications.tsx",
];

const EXTENSIONS = [".tsx", ".ts", ".css"];

/**
 * A raw Tailwind palette class: `bg-slate-50`, `text-emerald-700`,
 * `ring-blue-500`. These are what the semantic layer exists to replace.
 */
const PALETTE_CLASS =
  /\b(?:bg|text|border|ring|from|to|via|fill|stroke|decoration|outline|shadow|divide|placeholder|accent|caret)-(?:slate|gray|zinc|red|orange|amber|yellow|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|pink|rose|neutral|stone)-\d{2,3}\b/g;

/**
 * A six-digit hex literal. `#1268e8` and `#1268E8` both appear in this
 * codebase — one colour, two spellings, which is what having no single source
 * looks like.
 */
const HEX_LITERAL = /#[0-9A-Fa-f]{6}\b/g;

/** The token file is where colour is allowed to be spelled out. */
const EXEMPT = new Set(["src/app/admin-design-tokens.css"]);

function walk(dir, out = []) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return out; // A scope that does not exist yet is not an error.
  }
  for (const entry of entries) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) walk(full, out);
    else if (EXTENSIONS.some((ext) => entry.endsWith(ext))) out.push(full);
  }
  return out;
}

/** Repo-relative, forward slashes, so the baseline is the same on every OS. */
function key(file) {
  return relative(ROOT, file).split(sep).join("/");
}

function countsFor(source) {
  return {
    palette: (source.match(PALETTE_CLASS) ?? []).length,
    hex: (source.match(HEX_LITERAL) ?? []).length,
  };
}

export function measure() {
  const result = {};
  for (const scope of SCOPES) {
    const target = join(ROOT, scope);
    const files = statSync(target).isDirectory() ? walk(target) : [target];
    for (const file of files) {
      const name = key(file);
      if (EXEMPT.has(name)) continue;
      const { palette, hex } = countsFor(readFileSync(file, "utf8"));
      if (palette || hex) result[name] = { palette, hex };
    }
  }
  return Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b)));
}

function totals(counts) {
  return Object.values(counts).reduce(
    (sum, c) => ({ palette: sum.palette + c.palette, hex: sum.hex + c.hex }),
    { palette: 0, hex: 0 },
  );
}

/**
 * Compare against the baseline.
 *
 * Returns the files that got worse and the files that got better; the second
 * list is not a failure, it is the ratchet being ready to tighten.
 */
export function compare(current, baseline) {
  const worse = [];
  const better = [];

  for (const [file, now] of Object.entries(current)) {
    const was = baseline[file] ?? { palette: 0, hex: 0 };
    const isNew = !(file in baseline);
    if (now.palette > was.palette || now.hex > was.hex) {
      worse.push({ file, was, now, isNew });
    } else if (now.palette < was.palette || now.hex < was.hex) {
      better.push({ file, was, now });
    }
  }
  // A file that was in the baseline and is now clean (or gone) is an improvement.
  for (const [file, was] of Object.entries(baseline)) {
    if (!(file in current)) better.push({ file, was, now: { palette: 0, hex: 0 } });
  }

  return { worse, better };
}

function main() {
  const update = process.argv.includes("--update");
  const current = measure();

  if (update) {
    writeFileSync(BASELINE, `${JSON.stringify(current, null, 2)}\n`);
    const t = totals(current);
    console.log(`[admin-design-tokens] baseline written: ${t.palette} palette classes, ${t.hex} hex literals across ${Object.keys(current).length} files.`);
    return;
  }

  let baseline;
  try {
    baseline = JSON.parse(readFileSync(BASELINE, "utf8"));
  } catch {
    console.error(`[admin-design-tokens] No baseline at ${key(BASELINE)}. Run: node scripts/check-admin-design-tokens.mjs --update`);
    process.exit(1);
  }

  const { worse, better } = compare(current, baseline);

  if (worse.length) {
    console.error("\n[admin-design-tokens] Raw colour was added to the admin surface.\n");
    for (const { file, was, now, isNew } of worse) {
      const bits = [];
      if (now.palette > was.palette) bits.push(`${was.palette} → ${now.palette} palette classes`);
      if (now.hex > was.hex) bits.push(`${was.hex} → ${now.hex} hex literals`);
      console.error(`  ${file}${isNew ? "  (new file)" : ""}\n      ${bits.join(", ")}`);
    }
    console.error(`
  Use the semantic layer in src/app/admin-design-tokens.css instead:

      bg-slate-50     → bg-ds-surface-sunken      text-slate-900 → text-ds-text-primary
      bg-white        → bg-ds-surface             text-slate-500 → text-ds-text-muted
      border-slate-200→ border-ds-border          text-blue-600  → text-ds-primary
      bg-emerald-50   → bg-ds-success-soft        text-red-600   → text-ds-danger

  Blue is the interactive colour. Orange is brand only — a logo, not a button.
  Status colour comes from src/lib/admin/status-tone.ts, never hand-picked.

  If you are deliberately removing more than you added, re-record with:
      node scripts/check-admin-design-tokens.mjs --update
`);
    process.exit(1);
  }

  const t = totals(current);
  const base = totals(baseline);
  if (better.length) {
    console.log(
      `[admin-design-tokens] ${base.palette - t.palette} palette classes and ${base.hex - t.hex} hex literals removed. ` +
        `Tighten the ratchet: node scripts/check-admin-design-tokens.mjs --update`,
    );
  } else {
    console.log(`[admin-design-tokens] holding at ${t.palette} palette classes, ${t.hex} hex literals.`);
  }
}

// Only run when invoked directly, so the test can import `measure`/`compare`.
if (import.meta.url === `file://${process.argv[1]}`) main();
