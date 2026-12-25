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
const registryCode = readCode("src/lib/whatsapp/template-registry.ts");
const draft = readCode("src/lib/whatsapp/template-draft.ts");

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
    expect(presets).toContain('body: preset.category === "AUTHENTICATION" ? undefined : preset.body');
    expect(presets).toContain(
      'bodyExamples: preset.category === "AUTHENTICATION" ? undefined : preset.bodyExamples',
    );
  });

  it("shows what will be sent before sending it", () => {
    // `whatItSays` is the body for a written template and Meta's description
    // for an authentication one, which has no body to show.
    expect(presets).toMatch(/window\.confirm\([\s\S]{0,200}whatItSays/);
    expect(presets).toContain("preset.body ?? \"\"");
  });

  it("will not submit one that is already on the account", () => {
    expect(presets).toContain("already.has(preset.name.toLowerCase())");
  });
});

/**
 * The sign-in codes.
 *
 * `login_otp` was absent from the account for a month: 41 partners asked for
 * a code between 19 November and 17 December and not one of them signed in.
 * The panel could say the template was missing and could do nothing about it.
 *
 * What stops that recurring is not the button but where the button gets its
 * names: the same registry the sender reads. A preset that invented its own
 * name could create a template nothing sends, which is the same outage with
 * a green tick on it.
 */
describe("the authentication templates come from the registry", () => {
  it("lists every authentication template the app sends", () => {
    expect(presets).toContain("WHATSAPP_TEMPLATES");
    expect(presets).toContain('WHATSAPP_TEMPLATES[key].category === "AUTHENTICATION"');
  });

  it("prefers the resolved name over the default, so an override is honoured", () => {
    // WHATSAPP_TEMPLATE_LOGIN_OTP can point the key at another approved name.
    expect(presets).toContain("const resolved = registry.find((row) => row.key === key);");
    expect(presets).toContain("name: resolved?.name || definition.defaultName");
  });

  it("sends no body, because Meta writes one", () => {
    // Meta rejects an authentication template that carries body text, and
    // `validateTemplateDraft` refuses it before the request is made.
    expect(registryCode).toContain('category: "AUTHENTICATION"');
    expect(draft).toContain("Meta writes the text of an authentication template");
  });

  it("asks for an expiry the app can keep", () => {
    // Meta puts this in the footer; promising longer than the code lasts is
    // a message that lies to the person reading it.
    expect(presets).toContain("const CODE_EXPIRY_MINUTES = 5;");
    expect(presets).toContain("codeExpirationMinutes: preset.codeExpirationMinutes");
  });

  it("says what each one is for, in words meant for a person", () => {
    expect(registryCode).toContain("usedFor:");
    expect(presets).toContain("why: definition.usedFor");
  });
});
