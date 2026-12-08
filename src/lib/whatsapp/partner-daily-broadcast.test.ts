/**
 * The parts of a daily send that are decided before anything is queued.
 *
 * A hand-driven broadcast has somebody looking at it. This one runs at 09:00
 * with nobody watching, every day, to the whole partner list — so the things
 * that would be noticed by eye there have to be decided in code here: who
 * counts as reachable, who asked not to be messaged, and what stops the same
 * morning's message going twice.
 */

import { describe, expect, it } from "vitest";

import { istDay, partnerDestination } from "@/lib/whatsapp/partner-daily-broadcast";

describe("the day the run belongs to", () => {
  it("is India's date, because the schedule is India's 9am", () => {
    // 03:30 UTC is 09:00 IST — the run's own moment.
    expect(istDay(new Date("2026-12-08T03:30:00Z"))).toBe("2026-12-08");
  });

  it("is still today's date late in the Indian evening", () => {
    // 18:30 UTC is already the 9th in UTC but midnight IST has not passed;
    // reading the UTC date here would file an evening re-run under tomorrow
    // and message everybody a second time.
    expect(istDay(new Date("2026-12-08T18:29:00Z"))).toBe("2026-12-08");
    expect(istDay(new Date("2026-12-08T18:31:00Z"))).toBe("2026-12-09");
  });

  it("changes at India's midnight, so each morning is its own send", () => {
    expect(istDay(new Date("2026-12-08T03:30:00Z"))).not.toBe(istDay(new Date("2026-12-09T03:30:00Z")));
  });
});

describe("where a partner is reached", () => {
  it("prefers the WhatsApp number over the mobile", () => {
    expect(partnerDestination({ whatsapp: "9876543210", mobile: "9123456789" })).toBe("9876543210");
  });

  it("falls back to the mobile when there is no WhatsApp number", () => {
    expect(partnerDestination({ whatsapp: "", mobile: "9123456789" })).toBe("9123456789");
    expect(partnerDestination({ whatsapp: null, mobile: "9123456789" })).toBe("9123456789");
  });

  it("falls back when the WhatsApp number is not a number at all", () => {
    // A junk value in the preferred column must not cost the partner the
    // message when a good mobile is sitting right next to it.
    expect(partnerDestination({ whatsapp: "n/a", mobile: "9123456789" })).toBe("9123456789");
  });

  it("normalises whatever the field happens to hold", () => {
    expect(partnerDestination({ whatsapp: "+91 98765 43210" })).toBe("9876543210");
    expect(partnerDestination({ mobile: "0 91234 56789" })).toBe("9123456789");
  });

  it("reports a partner with no usable number instead of guessing one", () => {
    expect(partnerDestination({ whatsapp: "", mobile: "" })).toBeNull();
    expect(partnerDestination({})).toBeNull();
    expect(partnerDestination({ mobile: "12345" })).toBeNull();
  });
});
