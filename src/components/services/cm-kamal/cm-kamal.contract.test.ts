import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  CM_KAMAL_OFFICIAL_PORTAL,
  KAMAL_FAQS,
  KAMAL_SOURCES,
} from "@/lib/cm-kamal/content";

/**
 * Guards for the CM KAMAL page.
 *
 * The page renders inside LazyMotion `strict`, where `motion.div` throws and
 * takes the whole page white — so every file here must use `m`. And it is a
 * private assistance page about a government scheme, so it must never claim a
 * rating it has no evidence for, never drop the "not a government site" line,
 * and never stop pointing readers at the official portal.
 */
const DIRECTORY = "src/components/services/cm-kamal";
const PAGE = readFileSync(path.join(DIRECTORY, "cm-kamal-page.tsx"), "utf8");

describe("cm kamal motion imports", () => {
  const files = readdirSync(DIRECTORY).filter((file) => file.endsWith(".tsx"));

  it("finds the components it checks", () => {
    expect(files.length).toBeGreaterThanOrEqual(2);
  });

  for (const file of files) {
    it(`${file} uses m, not motion, from framer-motion`, () => {
      const source = readFileSync(path.join(DIRECTORY, file), "utf8");
      if (!source.includes("framer-motion")) return;
      expect(source).not.toMatch(/import\s*\{[^}]*\bmotion\b[^}]*\}\s*from\s*"framer-motion"/);
      expect(source).not.toMatch(/<motion\.\w/);
    });
  }
});

describe("cm kamal page honesty", () => {
  it("publishes no rating", () => {
    expect(PAGE).not.toMatch(/aggregateRating|ratingValue/);
  });

  it("says it is not a government website and the government form is free", () => {
    expect(PAGE).toContain("सरकारी वेबसाइट नहीं है");
    expect(PAGE).toContain("सरकारी आवेदन मुफ़्त है");
  });

  it("links the official portal", () => {
    expect(CM_KAMAL_OFFICIAL_PORTAL).toBe("https://cmkamal.up.gov.in/");
    expect(PAGE).toContain("CM_KAMAL_OFFICIAL_PORTAL");
  });

  it("names a source for its facts, every one over https", () => {
    expect(KAMAL_SOURCES.length).toBeGreaterThanOrEqual(3);
    for (const source of KAMAL_SOURCES) expect(source.url.startsWith("https://")).toBe(true);
  });

  it("never promises approval", () => {
    // CSS gradients use "100%", so only a percentage next to a promise counts.
    const text = JSON.stringify(KAMAL_FAQS) + PAGE;
    expect(text).not.toMatch(/100%\s*(?:मंज़ूरी|पक्का|approval|guarantee)|गारंटीड|पक्का मिलेगा|guaranteed/i);
  });

  it("charges what the service row says, not a typed price", () => {
    expect(PAGE).toContain("getPublicServiceRowBySlug(CM_KAMAL_SLUG)");
  });
});
