/**
 * Working out who a broadcast reaches, before it reaches them.
 *
 * A broadcast is the one WhatsApp action with no undo: the messages leave, each
 * one is billed, each one lands on a real phone. Everything here is a mistake
 * that would otherwise be made at that scale — a number counted twice, a
 * pasted spreadsheet column misread, somebody who opted out being included.
 */

import { describe, expect, it } from "vitest";

import {
  broadcastEventKeyParts,
  consentScopesFor,
  kindForCategory,
  parseRecipients,
  planBroadcast,
} from "@/lib/whatsapp/broadcast-core";

describe("reading pasted numbers", () => {
  it("takes whatever separator the paste happens to use", () => {
    const parsed = parseRecipients("9876543210, 9123456789\n9000000001;9000000002 9000000003");
    expect(parsed.valid).toEqual(["9876543210", "9123456789", "9000000001", "9000000002", "9000000003"]);
  });

  it("treats +91, 91 and the bare ten digits as one number", () => {
    const parsed = parseRecipients("+91 98765 43210\n919876543210\n9876543210");
    expect(parsed.valid).toEqual(["9876543210"]);
    expect(parsed.duplicates).toBe(2);
  });

  it("handles the realistic spreadsheet paste: spaced numbers, one per line", () => {
    // Both readings of a space have to work in the same paste.
    const parsed = parseRecipients("+91 98765 43210,\n0 91234 56789\n9000000001 9000000002");
    expect(parsed.valid).toEqual(["9876543210", "9123456789", "9000000001", "9000000002"]);
    expect(parsed.invalid).toEqual([]);
  });

  it("keeps the order they were pasted in", () => {
    expect(parseRecipients("9222222222 9111111111").valid).toEqual(["9222222222", "9111111111"]);
  });

  it("sets aside what is not a mobile number, and shows it back", () => {
    // A pasted spreadsheet column brings headers and stray cells with it.
    const parsed = parseRecipients("Phone 9876543210 1234567890 abc 98765");
    expect(parsed.valid).toEqual(["9876543210"]);
    expect(parsed.invalid).toEqual(["Phone", "1234567890", "abc", "98765"]);
  });

  it("does not grow unbounded on one absurd token", () => {
    expect(parseRecipients("x".repeat(500)).invalid[0]?.length).toBeLessThanOrEqual(24);
  });

  it("reads an empty paste as nobody, not as an error", () => {
    expect(parseRecipients("   ")).toEqual({ valid: [], invalid: [], duplicates: 0 });
  });
});

describe("the plan", () => {
  it("drops opted-out numbers into their own bucket rather than sending to them", () => {
    const plan = planBroadcast({
      raw: "9876543210 9123456789 9000000001",
      optedOut: ["9123456789"],
    });

    expect(plan.recipients).toEqual(["9876543210", "9000000001"]);
    expect(plan.skippedOptedOut).toEqual(["9123456789"]);
    expect(plan.total).toBe(2);
  });

  it("matches an opt-out however it was stored", () => {
    // Consent rows have been written with and without the country code.
    const plan = planBroadcast({ raw: "9876543210", optedOut: ["+91 98765 43210"] });
    expect(plan.recipients).toEqual([]);
    expect(plan.skippedOptedOut).toEqual(["9876543210"]);
  });

  it("counts a duplicate once, so nobody is billed twice for one message", () => {
    const plan = planBroadcast({ raw: "9876543210 9876543210 9876543210", optedOut: [] });
    expect(plan.total).toBe(1);
    expect(plan.duplicates).toBe(2);
  });

  it("reaches nobody when every number opted out", () => {
    const plan = planBroadcast({ raw: "9876543210 9123456789", optedOut: ["9876543210", "9123456789"] });
    expect(plan.total).toBe(0);
    expect(plan.skippedOptedOut).toHaveLength(2);
  });
});

describe("which consent governs the send", () => {
  it("reads a marketing template as marketing", () => {
    expect(kindForCategory("MARKETING")).toBe("marketing");
    expect(kindForCategory("marketing")).toBe("marketing");
  });

  it("reads everything else as utility", () => {
    expect(kindForCategory("UTILITY")).toBe("utility");
    expect(kindForCategory("AUTHENTICATION")).toBe("utility");
    expect(kindForCategory("")).toBe("utility");
  });

  it("stops marketing for an offers opt-out, but not utility", () => {
    // Somebody who opted out of offers has not opted out of being told their
    // document is ready.
    expect(consentScopesFor("marketing")).toContain("marketing");
    expect(consentScopesFor("utility")).not.toContain("marketing");
  });

  it("lets a service opt-out stop both", () => {
    expect(consentScopesFor("marketing")).toContain("service");
    expect(consentScopesFor("utility")).toContain("service");
  });
});

describe("the idempotency key", () => {
  it("is per broadcast and per person, so a double press sends once", () => {
    const first = broadcastEventKeyParts("abc-123", "9876543210");
    expect(first).toEqual(["broadcast", "abc-123", "9876543210"]);
    expect(broadcastEventKeyParts("abc-123", "+91 98765 43210")).toEqual(first);
  });

  it("differs for a deliberate second broadcast to the same list", () => {
    expect(broadcastEventKeyParts("abc-123", "9876543210")).not.toEqual(
      broadcastEventKeyParts("def-456", "9876543210"),
    );
  });
});
