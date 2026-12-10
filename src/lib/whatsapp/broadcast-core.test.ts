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
  fixedParam,
  kindForCategory,
  parseRecipientRows,
  parseRecipients,
  planBroadcast,
  resolveParams,
  rowsFromCsv,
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

describe("reading a name beside each number", () => {
  it("takes the number first and that person's details after it", () => {
    const parsed = parseRecipientRows("9876543210, Ramesh Kumar\n9123456789, Suresh Singh");
    expect(parsed.rows).toEqual([
      { local: "9876543210", columns: ["Ramesh Kumar"] },
      { local: "9123456789", columns: ["Suresh Singh"] },
    ]);
    expect(parsed.columnCount).toBe(1);
  });

  it("still reads a bare list of numbers, whatever separates them", () => {
    // The same box takes both shapes, because operators paste both. A pasted
    // spreadsheet column must not start reading as names.
    const parsed = parseRecipientRows("9876543210, 9123456789\n9000000001 9000000002");
    expect(parsed.rows.map((row) => row.local)).toEqual([
      "9876543210",
      "9123456789",
      "9000000001",
      "9000000002",
    ]);
    expect(parsed.columnCount).toBe(0);
  });

  it("reads tabs and semicolons, so a spreadsheet copy works", () => {
    expect(parseRecipientRows("9876543210\tRamesh\tLucknow").rows).toEqual([
      { local: "9876543210", columns: ["Ramesh", "Lucknow"] },
    ]);
    expect(parseRecipientRows("9876543210; Ramesh").rows[0].columns).toEqual(["Ramesh"]);
  });

  it("keeps a space inside a number rather than reading it as a name", () => {
    // WhatsApp itself writes "+91 98765 43210".
    expect(parseRecipientRows("+91 98765 43210, Ramesh").rows).toEqual([
      { local: "9876543210", columns: ["Ramesh"] },
    ]);
  });

  it("keeps the first row's details when a number repeats", () => {
    const parsed = parseRecipientRows("9876543210, Ramesh\n9876543210, Someone Else");
    expect(parsed.rows).toEqual([{ local: "9876543210", columns: ["Ramesh"] }]);
    expect(parsed.duplicates).toBe(1);
  });

  it("reports a row whose first field is not a number", () => {
    const parsed = parseRecipientRows("Phone, Name\n9876543210, Ramesh");
    expect(parsed.rows).toEqual([{ local: "9876543210", columns: ["Ramesh"] }]);
    expect(parsed.invalid).toContain("Phone");
  });
});

describe("filling the template for one person", () => {
  const row = { local: "9876543210", columns: ["Ramesh Kumar", "Lucknow"] };

  it("takes a fixed value for everyone and a column for each person", () => {
    const resolved = resolveParams(row, [
      { mode: "column", column: 1 },
      fixedParam("DigiConnect Dukan"),
    ]);
    expect(resolved).toEqual({ ok: true, params: ["Ramesh Kumar", "DigiConnect Dukan"] });
  });

  it("refuses rather than send a message with a gap in it", () => {
    // "Namaste {{1}} ji" with nothing for {{1}} does not fail at Meta — it
    // delivers "Namaste  ji" to a real person.
    const resolved = resolveParams({ local: "9876543210", columns: [] }, [{ mode: "column", column: 1 }]);
    expect(resolved).toEqual({ ok: false, missing: [1] });
  });

  it("names every placeholder it could not fill", () => {
    const resolved = resolveParams({ local: "9876543210", columns: ["", "  "] }, [
      { mode: "column", column: 1 },
      { mode: "column", column: 2 },
    ]);
    expect(resolved).toEqual({ ok: false, missing: [1, 2] });
  });
});

describe("planning a personalised broadcast", () => {
  it("gives each person their own values from one send", () => {
    const plan = planBroadcast({
      raw: "9876543210, Ramesh Kumar\n9123456789, Suresh Singh",
      optedOut: [],
      params: [{ mode: "column", column: 1 }],
    });

    expect(plan.messages).toEqual([
      { local: "9876543210", params: ["Ramesh Kumar"] },
      { local: "9123456789", params: ["Suresh Singh"] },
    ]);
    expect(plan.total).toBe(2);
  });

  it("leaves a row with no name out of the send and reports it", () => {
    const plan = planBroadcast({
      raw: "9876543210, Ramesh Kumar\n9123456789",
      optedOut: [],
      params: [{ mode: "column", column: 1 }],
    });

    expect(plan.recipients).toEqual(["9876543210"]);
    expect(plan.skippedIncomplete).toEqual([{ local: "9123456789", missing: [1] }]);
  });

  it("does not count an opted-out number as a missing-value row", () => {
    const plan = planBroadcast({
      raw: "9876543210",
      optedOut: ["9876543210"],
      params: [{ mode: "column", column: 1 }],
    });

    expect(plan.skippedOptedOut).toEqual(["9876543210"]);
    expect(plan.skippedIncomplete).toEqual([]);
  });

  it("sends one value to everybody when nothing is mapped to a column", () => {
    const plan = planBroadcast({
      raw: "9876543210\n9123456789",
      optedOut: [],
      params: [fixedParam("DigiConnect Dukan")],
    });

    expect(plan.messages.map((message) => message.params)).toEqual([
      ["DigiConnect Dukan"],
      ["DigiConnect Dukan"],
    ]);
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

describe("a spreadsheet pasted in as a list", () => {
  it("turns a two-column CSV into rows the list already understands", () => {
    expect(rowsFromCsv("9876543210,Ramesh Kumar\n9123456789,Suresh Singh")).toBe(
      "9876543210, Ramesh Kumar\n9123456789, Suresh Singh",
    );
  });

  it("keeps a quoted cell as one value, comma and all", () => {
    /*
      Exported from a sheet, "Kumar, Ramesh" is one name. Its comma cannot
      survive into the row, because the row format separates columns on
      commas — it would be read straight back as two columns and the greeting
      would say "Hello Kumar". So the comma becomes a space and the name
      stays one value.
    */
    expect(rowsFromCsv('9876543210,"Kumar, Ramesh"')).toBe("9876543210, Kumar Ramesh");
  });

  it("unescapes a doubled quote, which is how a sheet writes one", () => {
    expect(rowsFromCsv('9876543210,"Ramesh ""Raja"" Kumar"')).toBe('9876543210, Ramesh "Raja" Kumar');
  });

  it("drops blank lines and trailing commas a sheet leaves behind", () => {
    expect(rowsFromCsv("9876543210,Ramesh,,\n\n\n9123456789,Suresh,")).toBe(
      "9876543210, Ramesh\n9123456789, Suresh",
    );
  });

  it("reads a file saved on Windows, with carriage returns", () => {
    expect(rowsFromCsv("9876543210,Ramesh\r\n9123456789,Suresh")).toBe(
      "9876543210, Ramesh\n9123456789, Suresh",
    );
  });

  it("reads a one-column sheet of nothing but numbers", () => {
    expect(rowsFromCsv("9876543210\n9123456789")).toBe("9876543210\n9123456789");
  });

  it("produces something parseRecipientRows can read straight back", () => {
    const parsed = parseRecipientRows(rowsFromCsv('9876543210,"Kumar, Ramesh"\n9123456789,Suresh'));
    expect(parsed.rows.map((row) => row.local)).toEqual(["9876543210", "9123456789"]);
    // The whole name, not the half before the comma.
    expect(parsed.rows[0].columns).toEqual(["Kumar Ramesh"]);
  });
});
