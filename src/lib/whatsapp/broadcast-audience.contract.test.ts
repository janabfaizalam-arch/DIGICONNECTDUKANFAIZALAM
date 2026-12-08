/**
 * "All DC Partners" meaning all of them at the moment Send is pressed.
 *
 * The screen used to paste the list it fetched when it loaded. The count on
 * the button said 94 and it was true when the page opened — but a partner who
 * joined in the half hour since was left out, and nothing said so, because the
 * number had looked right. A list that is nearly everybody is worse than one
 * that is obviously partial: nobody goes looking for who is missing.
 */

import { describe, expect, it } from "vitest";

import { readCode } from "@/lib/testing/source";
import { isBroadcastAudience } from "@/lib/whatsapp/broadcast-send";

const send = readCode("src/lib/whatsapp/broadcast-send.ts");
const route = readCode("src/app/api/admin/whatsapp/broadcast/route.ts");
const panel = readCode("src/components/admin/whatsapp/workspace/broadcast-panel.tsx");
const audiences = readCode("src/app/api/admin/whatsapp/audiences/route.ts");
const presets = readCode("src/components/admin/whatsapp/workspace/template-presets.tsx");
const core = readCode("src/lib/whatsapp/broadcast-core.ts");

describe("which named lists exist", () => {
  it("accepts the partner list and nothing invented by the caller", () => {
    expect(isBroadcastAudience("dc-partners")).toBe(true);
    expect(isBroadcastAudience("everyone")).toBe(false);
    expect(isBroadcastAudience("")).toBe(false);
    expect(isBroadcastAudience(undefined)).toBe(false);
  });
});

describe("the list is read at send time", () => {
  it("resolves the audience on the server, not from what was posted", () => {
    expect(send).toContain('request.audience === "dc-partners"');
    expect(send).toContain('.from("agency_partners")');
    expect(send).toContain('.eq("status", "active")');
  });

  it("uses the same definition of a partner as the 9am run", () => {
    // Two definitions would drift, and the difference would only ever show up
    // as somebody not receiving something.
    expect(send).toContain("selectPartnerAudience(partners ?? [])");
  });

  it("plans against the resolved list, not the posted one", () => {
    // Planning against request.recipientsRaw would make the audience a label
    // on a list that was still frozen.
    expect(send).toContain("raw: recipientsRaw,");
    expect(send).not.toContain("raw: request.recipientsRaw");
  });

  it("only takes an audience the server knows", () => {
    expect(route).toContain("isBroadcastAudience(body.audience) ? body.audience : null");
  });

  it("is sent by the screen whenever a list is picked", () => {
    expect(panel).toContain("audience: pickedAudience,");
  });
});

describe("what the button promises", () => {
  it("does not put a count on it that will go stale", () => {
    // The count was the thing that made a frozen list look current.
    expect(panel).not.toContain("{audience.count}");
  });

  it("says in the screen that the list is read again on send", () => {
    expect(panel).toContain("read again when you press Send");
  });

  it("still reports who the list left out, and why", () => {
    expect(audiences).toContain("setAside");
    expect(audiences).toMatch(/noNumber|noName|duplicate/);
  });
});

describe("a spreadsheet as the list", () => {
  it("offers a file picker that takes what a sheet exports", () => {
    expect(panel).toContain('accept=".csv,text/csv,text/plain"');
    expect(panel).toContain("rowsFromCsv(text)");
  });

  it("parses it where the rest of the list parsing lives", () => {
    // Beside parseRecipientRows rather than inside the component, so the
    // quoting rules are tested directly — see broadcast-core.test.ts.
    expect(core).toContain("export function rowsFromCsv");
    expect(panel).toContain('from "@/lib/whatsapp/broadcast-core"');
  });

  it("says how to get there from a sheet, rather than assuming", () => {
    expect(panel).toContain("save the sheet as CSV");
  });
});

describe("a template that is written rather than typed", () => {
  it("submits the body from the repository, not a textarea", () => {
    // A template cannot be edited once Meta approves it, and deleting one
    // blocks its name for 30 days — so a retype is not cheap to undo.
    expect(presets).toContain("PARTNER_GREETING_TEMPLATE");
    expect(presets).toContain("body: preset.body");
    expect(presets).toContain("bodyExamples: preset.bodyExamples");
  });

  it("shows the whole body before sending it", () => {
    expect(presets).toMatch(/window\.confirm\([\s\S]{0,200}preset\.body/);
  });

  it("will not submit one that is already on the account", () => {
    expect(presets).toContain("already.has(preset.name.toLowerCase())");
  });
});
