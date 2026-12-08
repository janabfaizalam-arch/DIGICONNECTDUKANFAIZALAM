/**
 * The refusals that stand between a button and a thousand billed messages.
 *
 * A broadcast cannot be recalled, so each of these is a thing that must happen
 * before anything is queued — not a thing the operator is trusted to remember.
 */

import { describe, expect, it } from "vitest";

import { readCode } from "@/lib/testing/source";

const send = readCode("src/lib/whatsapp/broadcast-send.ts");
const route = readCode("src/app/api/admin/whatsapp/broadcast/route.ts");
const composer = readCode("src/components/admin/whatsapp/workspace/broadcast-panel.tsx");
const workspacePage = readCode("src/app/admin/whatsapp/page.tsx");

describe("before anything is queued", () => {
  it("reads the template's status from Meta rather than trusting the form", () => {
    // A template paused or rejected since the page loaded means every message
    // fails and every failure is still a send attempt.
    expect(send).toContain("listAllTemplates(");
    expect(send).toMatch(/\n  if \(template\.status !== "APPROVED"\) \{\n[\s\S]{0,300}return \{/);
  });

  it("checks the value count against the template's own placeholders", () => {
    // Meta rejects the whole send on a parameter mismatch.
    expect(send).toContain("extractPlaceholders(");
    expect(send).toMatch(/!== expected[\s\S]{0,260}return \{\s*ok: false/);
  });

  it("refuses the send when opt-outs cannot be read, rather than assuming none", () => {
    // Treating an unreadable consent table as "nobody opted out" would send
    // marketing to people who said no.
    // Pinned on the guard itself, not on the identifier appearing somewhere:
    // `if (false && consentError)` would satisfy a looser pattern.
    expect(send).toMatch(/\n  if \(consentError\) \{\n[\s\S]{0,260}return \{ ok: false/);
  });

  it("caps one broadcast, so a pasted database cannot go out in one press", () => {
    expect(send).toContain("BROADCAST_RECIPIENT_CAP");
    expect(send).toMatch(/> BROADCAST_RECIPIENT_CAP[\s\S]{0,260}return \{\s*ok: false/);
  });

  it("queues nothing on a dry run", () => {
    const dryRunAt = send.indexOf("request.dryRun");
    const enqueueAt = send.indexOf("enqueueCommunication(");
    expect(dryRunAt).toBeGreaterThan(-1);
    expect(dryRunAt, "the dry-run return must come before any enqueue").toBeLessThan(enqueueAt);
  });
});

describe("how it is sent", () => {
  it("goes through the existing outbox, not a direct Meta call", () => {
    // The outbox owns retries, delivery status and the audit trail.
    expect(send).toContain("enqueueCommunication(");
    expect(send).not.toContain("postMetaMessage");
    expect(send).not.toContain("sendWhatsAppTemplate");
  });

  it("carries the template's language, which the registry cannot supply", () => {
    // Meta treats `en` and `hi` as different templates. Without this the
    // outbox resolves the language from the registry, which only knows the
    // few templates the app sends by name — so a Hindi broadcast would be
    // rejected for a template that plainly exists.
    expect(send).toContain("templateLanguage: language");

    const adapter = readCode("src/lib/communications/provider-adapter.ts");
    expect(adapter).toContain("language: input.templateLanguage?.trim() || undefined");

    const processor = readCode("src/lib/communications/processor.ts");
    expect(processor).toContain("templateLanguage: templateLanguage || null");
  });

  it("gives each recipient a key that makes a second press a no-op", () => {
    expect(send).toContain("broadcastEventKeyParts(broadcastId");
  });

  it("lets the template's category decide which consent applies", () => {
    expect(send).toContain("kindForCategory(template.category)");
  });

  it("sends each recipient their OWN values, not the list's", () => {
    // This was `templateParams: params` — one array built once and handed to
    // every enqueue. A template written to greet somebody by name therefore
    // greeted all 3,800 people by whatever the operator typed once, and the
    // mistake is invisible in the composer, which only ever showed one value.
    expect(send).toContain("templateParams: message.params");
    expect(send).not.toMatch(/templateParams: params/);
  });

  it("will not send a message with a gap where a name should be", () => {
    // Meta does not reject a blank parameter — it delivers "Namaste  ji".
    expect(send).toContain("plan.skippedIncomplete");
    expect(send).toMatch(/for \(const message of plan\.messages\)/);
  });
});

describe("the endpoint", () => {
  it("is admin only", () => {
    expect(route).toContain("isAdminRole(");
  });

  it("rate limits the real send but not the preview", () => {
    expect(route).toMatch(/if \(!dryRun\)[\s\S]{0,200}checkRateLimit\(/);
  });

  it("takes the sender from the session, not from the body", () => {
    expect(route).toContain("createdBy: user.id");
  });
});

describe("the screen", () => {
  it("offers only approved templates", () => {
    // Read once by the workspace page and handed to both the broadcast panel
    // and the template manager, so the two cannot disagree about what Meta
    // has approved.
    expect(workspacePage).toMatch(/status === "APPROVED"/);
  });

  it("shows the plan before the send button exists at all", () => {
    // The send control is rendered inside the plan block, so there is no way
    // to send without having seen who it reaches.
    const planBlockAt = composer.indexOf("{plan ? (");
    const sendButtonAt = composer.indexOf("Send to {plan.total}");
    expect(planBlockAt).toBeGreaterThan(-1);
    expect(sendButtonAt).toBeGreaterThan(planBlockAt);
  });

  it("asks for confirmation naming the count and the cost", () => {
    const confirmAt = composer.indexOf("window.confirm");
    expect(confirmAt).toBeGreaterThan(-1);
    const prompt = composer.slice(confirmAt, confirmAt + 500);
    expect(prompt).toContain("plan.total");
    expect(prompt).toContain("cannot be recalled");
  });

  it("says plainly when there is no approved template to send", () => {
    expect(composer).toContain("No approved template to send.");
  });

  it("previews a real recipient's message, not the placeholder text", () => {
    // With a column mapping, a wrong column is otherwise invisible until the
    // whole list has been messaged. Seeing the first row's own name is what
    // catches it.
    expect(composer).toContain("resolveParams(first, sources)");
    expect(composer).toContain("parsed.rows[0]");
  });

  it("offers the partner list instead of asking for 98 numbers by hand", () => {
    // Pasting them, with each name beside each number, is most of why the
    // old screen went unused.
    expect(composer).toContain("/api/admin/whatsapp/audiences");
    expect(composer).toContain("pickAudience");
  });

  it("puts the steps in an order and says what each is waiting for", () => {
    expect(composer).toContain("Who is it going to?");
    expect(composer).toContain("What does it say?");
    expect(composer).toContain("This is what arrives");
    expect(composer).toContain("Check, then send");
  });

  it("names the rows it is about to leave out of the send", () => {
    expect(composer).toContain("plan.skippedIncomplete");
  });
});
