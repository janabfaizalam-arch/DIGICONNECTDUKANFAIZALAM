import { describe, expect, it } from "vitest";

import {
  describeAttribution,
  fbcFromAttribution,
  parseAttribution,
  parseStoredAttribution,
} from "./attribution";

describe("parseAttribution", () => {
  it("reads utm tags and the Meta click id", () => {
    const found = parseAttribution(
      "?utm_source=facebook&utm_medium=paid&utm_campaign=dc_partner_signup&fbclid=IwAR0abcDEF123_xyz",
      1_700_000_000_000,
    );
    expect(found).toEqual({
      source: "facebook",
      medium: "paid",
      campaign: "dc_partner_signup",
      content: null,
      fbclid: "IwAR0abcDEF123_xyz",
      ts: 1_700_000_000_000,
    });
  });

  it("is null for an untagged visit", () => {
    expect(parseAttribution("")).toBeNull();
    expect(parseAttribution("?page=2")).toBeNull();
  });

  it("labels a bare Meta click as facebook / paid", () => {
    expect(describeAttribution(parseAttribution("fbclid=IwAR0abcDEF123"))).toBe("facebook / paid");
  });

  it("drops markup and a malformed click id", () => {
    const found = parseAttribution("?utm_source=<script>x</script>&fbclid=bad id!");
    expect(found?.source).toBe("scriptx/script");
    expect(found?.fbclid).toBeNull();
  });
});

describe("describeAttribution", () => {
  it("joins source, medium and campaign", () => {
    expect(
      describeAttribution(parseAttribution("?utm_source=whatsapp&utm_medium=bot&utm_campaign=vle_bot")),
    ).toBe("whatsapp / bot / vle_bot");
  });

  it("stays within the column's 120 characters", () => {
    const long = "x".repeat(200);
    const label = describeAttribution(
      parseAttribution(`?utm_source=${long}&utm_medium=${long}&utm_campaign=${long}`),
    );
    expect(label!.length).toBeLessThanOrEqual(120);
  });

  it("is null with nothing to say", () => {
    expect(describeAttribution(null)).toBeNull();
  });
});

describe("fbcFromAttribution", () => {
  it("builds Meta's fbc format from the click id and landing time", () => {
    expect(fbcFromAttribution(parseAttribution("?fbclid=IwAR0abcDEF123", 1_700_000_000_123))).toBe(
      "fb.1.1700000000123.IwAR0abcDEF123",
    );
  });

  it("is null without a click id", () => {
    expect(fbcFromAttribution(parseAttribution("?utm_source=google"))).toBeNull();
  });
});

describe("parseStoredAttribution", () => {
  it("round-trips what was stored", () => {
    const found = parseAttribution("?utm_source=facebook&fbclid=IwAR0abcDEF123", 5);
    expect(parseStoredAttribution(JSON.stringify(found))).toEqual(found);
  });

  it("ignores junk", () => {
    expect(parseStoredAttribution("not json")).toBeNull();
    expect(parseStoredAttribution(JSON.stringify({ source: "x" }))).toBeNull();
    expect(parseStoredAttribution(null)).toBeNull();
  });
});
