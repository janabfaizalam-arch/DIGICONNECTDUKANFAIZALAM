/**
 * Resolving the admin design tokens, and measuring them.
 *
 * Colour decisions in this codebase have been wrong before in ways nobody
 * could see by reading the CSS: a set of `border-ds-*` utilities computed to
 * the same grey in both themes because an unlayered `* { border-color }` reset
 * outranked them, and a hover state that deepened a fill dropped four status
 * labels below AA. Both were found by rendering, not by reasoning.
 *
 * So this module resolves tokens the way the cascade does — light declarations
 * from `:root`, dark ones from `:root[data-theme="dark"]` layered on top — and
 * its output has been checked against a real Chromium rendering of the same
 * two stylesheets. Every pair agrees to two decimal places. The browser is the
 * ground truth; this exists so the check can run anywhere, including where
 * Playwright is not installed.
 */

import { readFileSync } from "node:fs";

export type Theme = "light" | "dark";

/** The selector that opens the dark block. Dark mode here is opt-in, not a media query. */
const DARK_SELECTOR = ':root[data-theme="dark"]';

/**
 * Comments out. This file documents its own contrast ratios in prose —
 * "primary 14.8:1, secondary 8.1:1" — and a declaration regex reading that
 * picks up `--ds-text-primary:` from inside a comment and runs to the next
 * semicolon, overwriting the real value. A browser never sees comments; nor
 * should this.
 */
function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

/** Reads `--name: value;` pairs. Later wins, matching the cascade within one block. */
function declarations(css: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [, name, value] of stripComments(css).matchAll(/(--[a-z0-9-]+)\s*:\s*([^;{}]+);/g)) {
    out[name] = value.trim();
  }
  return out;
}

/** Everything from the dark block; `null` when a file has none. */
function darkBlock(css: string): string | null {
  const at = css.indexOf(DARK_SELECTOR);
  if (at === -1) return null;
  const open = css.indexOf("{", at);
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(open, i);
    }
  }
  return css.slice(open);
}

/** The same file with its dark block removed, so light declarations stand alone. */
function withoutDark(css: string): string {
  const at = css.indexOf(DARK_SELECTOR);
  if (at === -1) return css;
  const open = css.indexOf("{", at);
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(0, at) + css.slice(i + 1);
    }
  }
  return css.slice(0, at);
}

export function loadTokens(
  files = ["src/app/globals.css", "src/app/admin-design-tokens.css"],
): Record<Theme, Record<string, string>> {
  let light: Record<string, string> = {};
  let dark: Record<string, string> = {};
  for (const file of files) {
    const css = readFileSync(file, "utf8");
    light = { ...light, ...declarations(withoutDark(css)) };
    const block = darkBlock(css);
    if (block) dark = { ...dark, ...declarations(block) };
  }
  // Dark is an override of light, exactly as the cascade applies it.
  return { light, dark: { ...light, ...dark } };
}

/** Follows a `var(--x)` chain to the hex it ends at, or null. */
export function resolve(token: string, map: Record<string, string>, depth = 0): string | null {
  if (depth > 10) return null;
  const value = map[token];
  if (value === undefined) return null;
  const ref = value.match(/^var\((--[a-z0-9-]+)\)/);
  if (ref) return resolve(ref[1], map, depth + 1);
  const hex = value.match(/^#[0-9a-fA-F]{3,8}\b/);
  return hex ? hex[0] : null;
}

function channels(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  return [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

/** WCAG relative luminance. */
function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1:1 to 21:1. */
export function contrast(foreground: string, background: string): number {
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

/**
 * The pairs that actually appear on screen.
 *
 * Text on a surface, a status label on its own soft tint, and the label of a
 * filled button on its fill. A pair missing here is a pair nobody is checking.
 */
export const CONTRAST_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["--ds-text-primary", "--ds-surface"],
  ["--ds-text-secondary", "--ds-surface"],
  ["--ds-text-muted", "--ds-surface"],
  ["--ds-text-primary", "--ds-surface-sunken"],
  ["--ds-text-secondary", "--ds-surface-sunken"],
  ["--ds-text-muted", "--ds-surface-sunken"],
  ["--ds-primary", "--ds-surface"],
  ["--ds-primary", "--ds-primary-soft"],
  ["--ds-on-primary", "--ds-primary"],
  ["--ds-accent", "--ds-accent-soft"],
  ["--ds-success", "--ds-success-soft"],
  ["--ds-warning", "--ds-warning-soft"],
  ["--ds-danger", "--ds-danger-soft"],
  ["--ds-info", "--ds-info-soft"],
  ["--ds-success", "--ds-surface"],
  ["--ds-warning", "--ds-surface"],
  ["--ds-danger", "--ds-surface"],
];

/** WCAG AA for normal text. */
export const AA_NORMAL_TEXT = 4.5;

export function measurePairs(theme: Theme, tokens = loadTokens()) {
  const map = tokens[theme];
  return CONTRAST_PAIRS.map(([fg, bg]) => {
    const f = resolve(fg, map);
    const b = resolve(bg, map);
    return {
      foreground: fg,
      background: bg,
      resolved: [f, b] as const,
      ratio: f && b ? contrast(f, b) : null,
    };
  });
}
