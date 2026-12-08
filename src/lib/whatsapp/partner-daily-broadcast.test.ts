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

import {
  istDay,
  partnerDestination,
  selectPartnerAudience,
} from "@/lib/whatsapp/partner-daily-broadcast";
import {
  PARTNER_GREETING_TEMPLATE_BODY,
  partnerGreetingName,
} from "@/lib/whatsapp/partner-greeting-template";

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

describe("how the greeting addresses a partner", () => {
  it("uses the first name, so it reads like a person wrote it", () => {
    expect(partnerGreetingName("Ramesh Kumar Yadav")).toBe("Ramesh");
  });

  it("keeps the whole name when the first word is an initial", () => {
    // "Hello K" is worse than the full name as recorded.
    expect(partnerGreetingName("K Sundaram")).toBe("K Sundaram");
    expect(partnerGreetingName("M. Ravi")).toBe("M. Ravi");
  });

  it("tidies the spacing a hand-typed name arrives with", () => {
    expect(partnerGreetingName("  Suresh   Singh ")).toBe("Suresh");
  });

  it("returns nothing for a partner with no name, rather than a blank greeting", () => {
    // The run skips these: "Hello" followed by a gap, every morning, is worse
    // than not writing to them.
    expect(partnerGreetingName("")).toBe("");
    expect(partnerGreetingName(null)).toBe("");
    expect(partnerGreetingName("   ")).toBe("");
  });
});

describe("the greeting itself", () => {
  it("opens with Hello and the partner's name", () => {
    // Not Namaste and not Salaam: the partner list runs across communities.
    expect(PARTNER_GREETING_TEMPLATE_BODY.startsWith("Hello {{1}}")).toBe(true);
    expect(PARTNER_GREETING_TEMPLATE_BODY).not.toMatch(/namaste|salaam|salam/i);
  });

  it("takes exactly one value, which the daily run fills", () => {
    const placeholders = PARTNER_GREETING_TEMPLATE_BODY.match(/\{\{\s*\d+\s*\}\}/g) ?? [];
    expect(placeholders).toEqual(["{{1}}"]);
  });

  it("names services this shop actually files", () => {
    // Taken from the live agent_services catalogue. The first draft ended
    // "...Services, including:" with nothing after the colon.
    for (const service of ["Aadhaar", "PAN", "Passport", "GST", "ITR", "E-Shram"]) {
      expect(PARTNER_GREETING_TEMPLATE_BODY).toContain(service);
    }
    expect(PARTNER_GREETING_TEMPLATE_BODY).not.toMatch(/including:\s*$/);
  });

  it("fits what Meta accepts in a template body", () => {
    expect(PARTNER_GREETING_TEMPLATE_BODY.length).toBeLessThanOrEqual(1024);
  });
});

describe("choosing who the partner audience is", () => {
  it("returns one recipient per partner, named", () => {
    const audience = selectPartnerAudience([
      { full_name: "Ramesh Kumar", whatsapp: "9876543210", mobile: null },
      { full_name: "Suresh Singh", whatsapp: null, mobile: "+91 91234 56789" },
    ]);

    expect(audience.recipients).toEqual([
      { local: "9876543210", name: "Ramesh" },
      { local: "9123456789", name: "Suresh" },
    ]);
    expect(audience.partners).toBe(2);
  });

  it("messages one person once when two records share a number", () => {
    // There are known duplicate partner rows — the same shop entered twice.
    const audience = selectPartnerAudience([
      { full_name: "Ramesh Kumar", whatsapp: "9876543210" },
      { full_name: "Ramesh K", whatsapp: "+919876543210" },
    ]);

    expect(audience.recipients).toHaveLength(1);
    expect(audience.duplicates).toBe(1);
  });

  it("sets aside a partner with no usable number, and counts them", () => {
    const audience = selectPartnerAudience([{ full_name: "No Phone", whatsapp: "", mobile: "" }]);
    expect(audience.recipients).toEqual([]);
    expect(audience.unreachable).toBe(1);
  });

  it("sets aside a partner with no name rather than greeting a gap", () => {
    const audience = selectPartnerAudience([{ full_name: "  ", whatsapp: "9876543210" }]);
    expect(audience.recipients).toEqual([]);
    expect(audience.unnamed).toBe(1);
  });

  it("counts a partner once, under the first reason that applies", () => {
    const audience = selectPartnerAudience([
      { full_name: "Ramesh Kumar", whatsapp: "9876543210" },
      { full_name: "", whatsapp: "9000000001" },
      { full_name: "No Phone", whatsapp: "" },
    ]);
    expect(audience.recipients).toHaveLength(1);
    expect(audience.unnamed).toBe(1);
    expect(audience.unreachable).toBe(1);
    expect(audience.duplicates).toBe(0);
  });
});
