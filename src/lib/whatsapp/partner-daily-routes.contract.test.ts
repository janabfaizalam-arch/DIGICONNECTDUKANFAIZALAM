/**
 * The wiring of an unattended daily send to the whole partner list.
 *
 * Everything here is something that cannot be checked by looking at the screen,
 * because there is no screen: the run happens at 09:00 with nobody present. If
 * one of these comes loose, the failure is 98 people getting the same message
 * twice, or nobody noticing it stopped, or it going out from a template Meta
 * has since rejected.
 */

import { readFileSync } from "fs";

import { describe, expect, it } from "vitest";

import { readCode } from "@/lib/testing/source";

const lib = readCode("src/lib/whatsapp/partner-daily-broadcast.ts");
const route = readCode("src/app/api/cron/partner-daily-greeting/route.ts");
const vercel = JSON.parse(readFileSync("vercel.json", "utf8")) as {
  crons: Array<{ path: string; schedule: string }>;
};

describe("the schedule", () => {
  it("runs at 09:00 India time, which is 03:30 UTC", () => {
    // Vercel cron expressions are UTC. "0 9 * * *" would be 2:30pm in India.
    const entry = vercel.crons.find((cron) => cron.path === "/api/cron/partner-daily-greeting");
    expect(entry, "the cron must be registered or it never runs").toBeTruthy();
    expect(entry?.schedule).toBe("30 3 * * *");
  });

  it("runs once a day, not every hour", () => {
    const entry = vercel.crons.find((cron) => cron.path === "/api/cron/partner-daily-greeting");
    const [minute, hour] = String(entry?.schedule).split(" ");
    expect(minute).not.toContain("*");
    expect(hour).not.toContain("*");
  });
});

describe("what stops a double send", () => {
  it("keys each message to the day, so a retried run reaches nobody twice", () => {
    // Vercel can invoke a cron more than once, and a timeout can leave a run
    // half finished. Without the date in the key a re-run is a second send to
    // everybody; with a random key it would be a second send every time.
    expect(lib).toContain('eventKeyParts: ["partner-daily", day, phoneLocal]');
  });

  it("takes the day from India's clock, not the server's", () => {
    expect(lib).toContain("5.5 * 60 * 60 * 1000");
  });

  it("picks its audience with the same function the Broadcast panel shows", () => {
    // Two implementations of "who is a partner" would drift, and the
    // difference would only ever surface as somebody not receiving something.
    // The behaviour itself is covered in partner-daily-broadcast.test.ts.
    expect(lib).toContain("selectPartnerAudience(partners ?? [])");
  });
});

describe("what it refuses to do", () => {
  it("sends nothing unless a template is named, and has no default", () => {
    // The absence of a default is the brake: clearing the variable stops
    // tomorrow's send with no deploy.
    expect(lib).toContain('const TEMPLATE_ENV = "PARTNER_DAILY_GREETING_TEMPLATE"');
    expect(lib).toMatch(/if \(!templateName\) \{[\s\S]{0,200}code: "not_configured"/);
  });

  it("re-checks the template with Meta on every run", () => {
    // Approved when it was configured is not approved today. A paused template
    // means every message of the run fails, and the failures themselves cost
    // the number its rating.
    expect(lib).toContain("listAllTemplates(");
    expect(lib).toMatch(/template\.status !== "APPROVED"[\s\S]{0,260}ok: false/);
  });

  it("refuses the whole run when opt-outs cannot be read", () => {
    // Pinned on the guard, not on the identifier appearing somewhere.
    expect(lib).toMatch(/\n  if \(consentError\) \{\n[\s\S]{0,320}return \{ ok: false/);
  });

  it("checks marketing consent, not just service consent", () => {
    expect(lib).toContain('consentScopesFor("marketing")');
  });

  it("goes through the outbox rather than calling Meta itself", () => {
    expect(lib).toContain("enqueueCommunication(");
    expect(lib).not.toContain("postMetaMessage");
    expect(lib).not.toContain("sendWhatsAppTemplate");
  });
});

describe("the endpoint", () => {
  it("is behind the cron secret, like every other scheduled route", () => {
    expect(route).toContain("CRON_SECRET");
    expect(route).toContain("secretsEqual(");
  });

  it("refuses rather than runs when the secret is not configured", () => {
    expect(route).toMatch(/if \(!expected\)[\s\S]{0,200}503/);
  });

  it("reports being switched off quietly, and everything else loudly", () => {
    // A daily job that logs an error every morning for being off is a daily
    // job whose real errors nobody reads.
    expect(route).toContain('summary.code === "not_configured"');
    expect(route).toContain('console[off ? "info" : "error"]');
  });
});
