import { describe, expect, it } from "vitest";

import { readCode } from "@/lib/testing/source";
import {
  classifySource,
  dailyVisitorHash,
  deviceFromUserAgent,
  isBotUserAgent,
  isSelfReferral,
  cleanVisitorId,
  deviceVisitorHash,
  isPrivatePath,
  isStaffPath,
  isTrackablePath,
  istDay,
  normalisePath,
  referrerHost,
  sourceFromClickId,
  sourceFromUserAgent,
} from "@/lib/analytics/visit";
import { pageLabel, summariseVisits, type VisitRow } from "@/lib/analytics/summarise";

/* ─────────────────────────────────────────────────────────────────────────
   Nothing personal is kept
   ───────────────────────────────────────────────────────────────────────── */

/**
 * The whole reason this can live in our own database rather than Google's is
 * that it holds nothing about the person. Every rule below is load-bearing:
 * lose one and this becomes a table of who-read-what, attached to a name.
 */
describe("a visit says what, never who", () => {
  const route = readCode("src/app/api/track/route.ts");
  const tracker = readCode("src/components/analytics/visit-tracker.tsx");
  const migration = readCode("supabase/migrations/20260903140000_site_visits.sql");

  it("never stores the IP it was given", () => {
    expect(route).not.toMatch(/ip:\s*ip/);
    expect(migration).not.toMatch(/\bip\b\s+(text|inet)/i);
  });

  it("turns the IP into a hash that changes every day", () => {
    const monday = dailyVisitorHash({ ip: "1.2.3.4", userAgent: "ua", day: "2026-09-01", salt: "s" });
    const tuesday = dailyVisitorHash({ ip: "1.2.3.4", userAgent: "ua", day: "2026-09-02", salt: "s" });
    const other = dailyVisitorHash({ ip: "9.9.9.9", userAgent: "ua", day: "2026-09-01", salt: "s" });

    expect(monday).toBe(dailyVisitorHash({ ip: "1.2.3.4", userAgent: "ua", day: "2026-09-01", salt: "s" }));
    expect(monday).not.toBe(tuesday);
    expect(monday).not.toBe(other);
    expect(monday).toHaveLength(32);
    expect(monday).not.toContain("1.2.3.4");
  });

  it("sets no cookie, and the device id it keeps is random and hashed before storage", () => {
    expect(tracker).not.toContain("document.cookie");
    expect(tracker).toContain("sessionStorage");
    expect(route).toContain("deviceVisitorHash");
    const a = deviceVisitorHash({ visitorId: "v-1234567890", salt: "s" });
    expect(a).toHaveLength(32);
    expect(a).not.toContain("1234567890");
    expect(a).toBe(deviceVisitorHash({ visitorId: "v-1234567890", salt: "s" }));
    expect(cleanVisitorId("<script>")).toBeNull();
    expect(cleanVisitorId("2f1c9a8e-1111-4b2c-9d3e-abcdefabcdef")).toBe("2f1c9a8e-1111-4b2c-9d3e-abcdefabcdef");
  });

  it("never records the staff or partner panels", () => {
    expect(isStaffPath("/admin/analytics")).toBe(true);
    expect(isStaffPath("/dc-partner")).toBe(true);
    expect(isStaffPath("/admin-login")).toBe(true);
    expect(isStaffPath("/become-dc-partner")).toBe(false);
    expect(isPrivatePath("/customer/orders")).toBe(true);
    expect(isPrivatePath("/customer")).toBe(true);
    expect(isPrivatePath("/customer/login")).toBe(false);
    expect(isPrivatePath("/customer/signup")).toBe(false);
    expect(isPrivatePath("/services/pan-card")).toBe(false);
    expect(route).toContain("isPrivatePath(path)");
    expect(tracker).toContain("isStaffPath(pathname)");
  });

  it("drops the query string, which is where the tokens are", () => {
    expect(normalisePath("/apply?token=abc123&mobile=9876543210")).toBe("/apply");
    expect(normalisePath("https://rnos.in/p/K24Y5F?x=1#top")).toBe("/p/K24Y5F");
    expect(normalisePath("/services/")).toBe("/services");
    expect(normalisePath("")).toBeNull();
  });

  it("takes the town from the CDN rather than from the page", () => {
    // A browser can claim anything; the edge header it cannot forge.
    expect(route).toContain("x-vercel-ip-city");
    expect(route).toContain("x-vercel-ip-country-region");
  });
});

/* ─────────────────────────────────────────────────────────────────────────
   The numbers have to be worth trusting
   ───────────────────────────────────────────────────────────────────────── */

describe("what counts as a visit", () => {
  it("does not count crawlers, previews or uptime checks", () => {
    for (const ua of [
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "facebookexternalhit/1.1",
      "curl/8.4.0",
      "Vercel-Screenshot/1.0",
      "",
    ]) {
      expect(isBotUserAgent(ua), `${ua || "(empty)"} was counted as a person`).toBe(true);
    }

    expect(
      isBotUserAgent("Mozilla/5.0 (Linux; Android 13; SM-A536E) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36"),
    ).toBe(false);
  });

  it("does not count the machinery", () => {
    expect(isTrackablePath("/api/track")).toBe(false);
    expect(isTrackablePath("/_next/static/chunk.js")).toBe(false);
    expect(isTrackablePath("/favicon.ico")).toBe(false);
    expect(isTrackablePath("/services/pan-card")).toBe(true);
  });

  it("knows a phone from a computer", () => {
    expect(deviceFromUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile/15E148")).toBe("phone");
    expect(deviceFromUserAgent("Mozilla/5.0 (Linux; Android 13; SM-A536E) Mobile Safari")).toBe("phone");
    expect(deviceFromUserAgent("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)")).toBe("tablet");
    expect(deviceFromUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("desktop");
  });

  it("names the sources this shop actually gets", () => {
    expect(classifySource("https://www.google.com/search?q=pan+card")).toBe("google");
    expect(classifySource("https://l.facebook.com/l.php")).toBe("facebook");
    expect(classifySource("https://www.instagram.com/")).toBe("instagram");
    expect(classifySource(null)).toBe("direct");
    expect(classifySource("https://some-blog.in/post")).toBe("other");
    // A WhatsApp forward is most of this shop's traffic, and it arrives with
    // its own referrer or a utm tag depending on the phone.
    expect(classifySource("https://api.whatsapp.com/")).toBe("whatsapp");
    expect(classifySource(null, "whatsapp")).toBe("whatsapp");
  });

  it("names Facebook and Instagram clicks, which send no referrer", () => {
    expect(sourceFromUserAgent("Mozilla/5.0 (iPhone) [FBAN/FBIOS;FBAV/450.0]")).toBe("facebook");
    expect(sourceFromUserAgent("Mozilla/5.0 (Linux; Android 14) Instagram 320.0.0")).toBe("instagram");
    expect(sourceFromUserAgent("Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile")).toBeNull();
    expect(sourceFromClickId("fbclid")).toBe("facebook");
    expect(sourceFromClickId("gclid")).toBe("google");
  });

  it("closes the day at India midnight, not UTC", () => {
    expect(istDay(new Date("2026-12-02T19:00:00Z"))).toBe("2026-12-03");
    expect(istDay(new Date("2026-12-02T18:00:00Z"))).toBe("2026-12-02");
  });

  it("does not call a second page a new arrival", () => {
    expect(isSelfReferral("https://www.rnos.in/services", "rnos.in")).toBe(true);
    expect(isSelfReferral("https://rnos.in/", "www.rnos.in")).toBe(true);
    expect(isSelfReferral("https://google.com/", "rnos.in")).toBe(false);
    expect(referrerHost("not a url")).toBeNull();
  });
});

/* ─────────────────────────────────────────────────────────────────────────
   Counting
   ───────────────────────────────────────────────────────────────────────── */

// 12:00 IST on 3 Sep 2026.
const NOW = new Date("2026-09-03T06:30:00Z");

let seq = 0;
function row(overrides: Partial<VisitRow> = {}): VisitRow {
  seq += 1;
  return {
    occurred_at: new Date(NOW.getTime() - 60 * 60 * 1000 + seq * 10_000).toISOString(),
    visit_day: "2026-09-03",
    visitor_hash: "v1",
    session_id: "s1",
    path: "/",
    page_title: "Home",
    source: "direct",
    city: "Orai",
    region: "UP",
    country: "IN",
    device: "phone",
    is_entry: true,
    ...overrides,
  };
}

describe("summarising traffic", () => {
  it("counts a person once however many pages they open", () => {
    const summary = summariseVisits(
      [row({ path: "/" }), row({ path: "/services" }), row({ path: "/services/pan-card" })],
      NOW,
    );
    expect(summary.current.views).toBe(3);
    expect(summary.current.visitors).toBe(1);
    expect(summary.current.visits).toBe(1);
    expect(summary.current.pagesPerVisit).toBe(3);
    expect(summary.current.bounceRate).toBe(0);
  });

  it("drops a whole tab that opened the admin panel", () => {
    const summary = summariseVisits(
      [
        row({ session_id: "staff", visitor_hash: "owner", path: "/admin" }),
        row({ session_id: "staff", visitor_hash: "owner", path: "/" }),
        row({ session_id: "cust", visitor_hash: "c", path: "/" }),
      ],
      NOW,
    );
    expect(summary.current.visitors).toBe(1);
    expect(summary.current.views).toBe(1);
  });

  it("treats a double-fire and a reload as one visit", () => {
    const at = NOW.getTime() - 10 * 60 * 1000;
    const summary = summariseVisits(
      [
        row({ occurred_at: new Date(at).toISOString(), path: "/", is_entry: true }),
        row({ occurred_at: new Date(at + 6000).toISOString(), path: "/", is_entry: true }),
        row({ occurred_at: new Date(at + 60_000).toISOString(), path: "/", is_entry: true }),
      ],
      NOW,
    );
    expect(summary.current.views).toBe(2);
    expect(summary.current.visits).toBe(1);
  });

  it("starts a new visit after half an hour of nothing", () => {
    const summary = summariseVisits(
      [
        row({ occurred_at: "2026-09-03T03:00:00Z" }),
        row({ occurred_at: "2026-09-03T05:00:00Z", path: "/services" }),
      ],
      NOW,
    );
    expect(summary.current.visits).toBe(2);
    expect(summary.audience).toEqual({ newVisitors: 0, returning: 1 });
  });

  it("takes the source from the first page of the visit", () => {
    const summary = summariseVisits(
      [
        row({ source: "whatsapp" }),
        row({ source: "direct", path: "/a" }),
        row({ visitor_hash: "b", session_id: "sb", source: "google" }),
      ],
      NOW,
    );
    expect(summary.sources.map((s) => [s.key, s.count])).toEqual([
      ["google", 1],
      ["whatsapp", 1],
    ]);
  });

  it("puts a visit at 1am IST into today, not yesterday", () => {
    // 19:40 UTC on 2 Sep is 01:10 IST on 3 Sep.
    const summary = summariseVisits([row({ occurred_at: "2026-09-02T19:40:00Z", visit_day: "2026-09-02" })], NOW);
    expect(summary.current.visitors).toBe(1);
    expect(summary.trend.unit).toBe("hour");
    expect(summary.trend.points[1].visitors).toBe(1);
    expect(summary.hours[1]).toBe(1);
  });

  it("compares today with yesterday up to the same time", () => {
    const summary = summariseVisits(
      [
        row({ occurred_at: "2026-09-02T04:00:00Z", visitor_hash: "y1", session_id: "y1" }),
        row({ occurred_at: "2026-09-02T10:00:00Z", visitor_hash: "y2", session_id: "y2" }),
      ],
      NOW,
    );
    expect(summary.previous.visitors).toBe(1);
  });

  it("keeps every day of a range, including the empty ones", () => {
    const summary = summariseVisits([row()], NOW, "7d");
    expect(summary.trend.points).toHaveLength(7);
    expect(summary.trend.points[6]).toMatchObject({ key: "2026-09-03", visitors: 1 });
    expect(summary.trend.points[0]).toMatchObject({ key: "2026-08-28", visitors: 0 });
  });

  it("counts only the last five minutes as live", () => {
    const summary = summariseVisits(
      [
        row({ occurred_at: new Date(NOW.getTime() - 2 * 60_000).toISOString(), visitor_hash: "recent", session_id: "r" }),
        row({ occurred_at: new Date(NOW.getTime() - 20 * 60_000).toISOString(), visitor_hash: "earlier", session_id: "e" }),
      ],
      NOW,
    );
    expect(summary.live.now).toBe(1);
    expect(summary.live.lastHalfHour).toBe(2);
  });

  it("names pages in words", () => {
    expect(pageLabel("/")).toBe("Home");
    expect(pageLabel("/services/gst-registration")).toBe("GST Registration");
  });

  it("says nothing rather than something wrong when there is no data", () => {
    const summary = summariseVisits([], NOW);
    expect(summary.current.views).toBe(0);
    expect(summary.current.bounceRate).toBeNull();
    expect(summary.sources).toEqual([]);
    expect(summary.recent).toEqual([]);
  });
});
