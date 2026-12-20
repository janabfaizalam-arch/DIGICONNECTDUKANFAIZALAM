import { describe, expect, it } from "vitest";

import {
  CHAT_ACTION,
  accountStatusLabel,
  adRangeWindow,
  costPer,
  parseAdRange,
  parseInsights,
  parsePrepaidBalance,
  runwayDays,
  sumTotals,
} from "./ads-summary";

describe("parseAdRange", () => {
  it("keeps known ranges and defaults to 7 days", () => {
    expect(parseAdRange("today")).toBe("today");
    expect(parseAdRange("30d")).toBe("30d");
    expect(parseAdRange("90d")).toBe("7d");
    expect(parseAdRange(undefined)).toBe("7d");
  });
});

describe("adRangeWindow", () => {
  // 2026-12-20 01:00 IST is still 2026-12-19 in UTC.
  const now = new Date("2026-12-19T19:30:00Z");

  it("counts India-time days, today included", () => {
    expect(adRangeWindow("today", now)).toEqual({
      since: "2026-12-20",
      until: "2026-12-20",
      sinceIso: "2026-12-19T18:30:00.000Z",
      days: 1,
    });
    const week = adRangeWindow("7d", now);
    expect(week.since).toBe("2026-12-14");
    expect(week.until).toBe("2026-12-20");
    expect(week.sinceIso).toBe("2026-12-13T18:30:00.000Z");
  });
});

describe("parseInsights", () => {
  it("adds rows and reads WhatsApp chats from actions", () => {
    const totals = parseInsights([
      {
        spend: "273.26",
        impressions: "6567",
        reach: "5627",
        actions: [
          { action_type: "link_click", value: "90" },
          { action_type: CHAT_ACTION, value: "44" },
        ],
      },
      { spend: "251.44", impressions: "5159", reach: "4545", actions: [{ action_type: CHAT_ACTION, value: "35" }] },
    ]);
    expect(totals.spend).toBeCloseTo(524.7);
    expect(totals).toMatchObject({ impressions: 11726, reach: 10172, chats: 79 });
  });

  it("is zero for nothing or junk", () => {
    expect(parseInsights(undefined)).toEqual({ spend: 0, impressions: 0, reach: 0, chats: 0 });
    expect(parseInsights([{ spend: "abc" }]).spend).toBe(0);
  });
});

describe("money helpers", () => {
  it("cost per result is null with no results", () => {
    expect(costPer(100, 0)).toBeNull();
    expect(costPer(100, 4)).toBe(25);
  });

  it("reads the prepaid balance from Meta's text", () => {
    expect(parsePrepaidBalance("Available balance: ₹1,127.43 INR")).toBeCloseTo(1127.43);
    expect(parsePrepaidBalance("Visa *1234")).toBeNull();
    expect(parsePrepaidBalance("Available funds 49.50 INR")).toBeCloseTo(49.5);
    expect(parsePrepaidBalance("Prepaid")).toBeNull();
    expect(parsePrepaidBalance(null)).toBeNull();
  });

  it("runway is balance over daily budget", () => {
    expect(runwayDays(250, 100)).toBe(2.5);
    expect(runwayDays(null, 100)).toBeNull();
    expect(runwayDays(250, 0)).toBeNull();
  });

  it("sums account totals", () => {
    const one = { spend: 10, impressions: 1, reach: 1, chats: 2 };
    expect(sumTotals([one, one])).toEqual({ spend: 20, impressions: 2, reach: 2, chats: 4 });
  });
});

describe("accountStatusLabel", () => {
  it("names the codes", () => {
    expect(accountStatusLabel(1)).toEqual({ label: "Chalu", ok: true });
    expect(accountStatusLabel(2).ok).toBe(false);
    expect(accountStatusLabel(undefined).label).toBe("Pata nahi");
  });
});
