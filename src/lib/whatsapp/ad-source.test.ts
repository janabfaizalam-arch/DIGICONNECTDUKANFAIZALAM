import { describe, expect, it } from "vitest";

import { KNOWN_META_ADS, readAdSource } from "./ad-source";

describe("readAdSource", () => {
  it("names a known ad from its ID (stored camelCase referral)", () => {
    const ad = readAdSource({
      sourceType: "ad",
      sourceId: "120253546545790116",
      sourceUrl: "https://fb.me/abc",
      headline: "DigiConnect Dukan",
      body: "35+ services",
      mediaType: "image",
      ctwaClid: "x",
    });
    expect(ad?.adName).toBe(KNOWN_META_ADS["120253546545790116"]);
    expect(ad?.adId).toBe("120253546545790116");
    expect(ad?.sourceUrl).toBe("https://fb.me/abc");
  });

  it("falls back to the headline, then the ID, for an unknown ad (raw snake_case)", () => {
    expect(readAdSource({ source_id: "999", headline: "New offer" })?.adName).toBe("New offer");
    expect(readAdSource({ source_id: "999" })?.adName).toBe("Ad 999");
  });

  it("ignores non-referrals and unsafe links", () => {
    expect(readAdSource(null)).toBeNull();
    expect(readAdSource("x")).toBeNull();
    expect(readAdSource({ ctwaClid: "only" })).toBeNull();
    expect(readAdSource({ sourceId: "1", sourceUrl: "javascript:alert(1)" })?.sourceUrl).toBeNull();
  });
});
