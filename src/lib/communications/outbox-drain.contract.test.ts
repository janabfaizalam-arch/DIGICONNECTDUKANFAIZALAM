/**
 * The thing that makes a queued message actually leave.
 *
 * `enqueueCommunication` only writes a row. Something has to come along and
 * send it, and for the whole life of this outbox nothing did: the drain route
 * existed, was correct, and was not registered in vercel.json, and the only
 * other caller is the one-at-a-time Retry on /admin/communications. So the
 * broadcast queued rows nobody drained, application notifications queued rows
 * nobody drained, and three messages sat in `queued` for up to 68 days.
 *
 * Two mistakes would each bring that back in a way no screen would show, which
 * is why they are pinned here rather than trusted:
 *
 *   - the cron entry going missing from vercel.json;
 *   - the route losing its GET handler. Vercel Cron issues GET. A POST-only
 *     route is registered, invoked, answers 405, and reports nothing — the
 *     deploy is green and the outbox is as stuck as it was before.
 */

import { readFileSync } from "fs";

import { describe, expect, it } from "vitest";

import { readCode } from "@/lib/testing/source";

const route = readCode("src/app/api/cron/comms-outbox/route.ts");
const broadcastRoute = readCode("src/app/api/admin/whatsapp/broadcast/route.ts");
const dailyRoute = readCode("src/app/api/cron/partner-daily-greeting/route.ts");
const drainNow = readCode("src/lib/communications/drain-now.ts");
const vercel = JSON.parse(readFileSync("vercel.json", "utf8")) as {
  crons: Array<{ path: string; schedule: string }>;
};

const entry = vercel.crons.find((cron) => cron.path === "/api/cron/comms-outbox");

describe("the outbox drain is scheduled", () => {
  it("is registered in vercel.json at all", () => {
    expect(entry, "without this entry nothing ever sends a queued message").toBeTruthy();
  });

  it("runs every minute, because it is the safety net and not the delivery", () => {
    // Sending is immediate now; this catches what a bounded `after` left
    // behind, and retries. A ten-minute tick used to BE the delivery, which
    // is why pressing Send looked like nothing happening.
    const minute = String(entry?.schedule).split(" ")[0];
    expect(minute === "*" || /^\*\/[1-5]$/.test(minute), `minute was ${minute}`).toBe(true);
  });

  it("runs every hour of every day, not on a daily schedule", () => {
    const [, hour, dom, month, dow] = String(entry?.schedule).split(" ");
    expect([hour, dom, month, dow]).toEqual(["*", "*", "*", "*"]);
  });
});

describe("a queued message leaves at once, not on the next tick", () => {
  it("drains after the response rather than inside it", () => {
    // Inside the request it would hold the screen for as long as sending
    // takes; on the next cron tick the operator watches nothing happen and
    // cannot tell a slow queue from a broken one.
    expect(drainNow).toContain('import { after } from "next/server"');
    expect(drainNow).toContain("after(async () => {");
  });

  it("is bounded, so one broadcast cannot eat the whole runtime", () => {
    expect(drainNow).toContain("batchSize: options?.batchSize ?? 30");
    expect(drainNow).toContain("timeBudgetMs: options?.timeBudgetMs ?? 20_000");
  });

  it("swallows its own failure, because the response has already gone", () => {
    // The rows stay queued and the cron comes for them: a delay, not a loss.
    expect(drainNow).toMatch(/catch \(error\)[\s\S]{0,300}console\.error/);
  });

  it("fires on a real broadcast and not on a dry run", () => {
    expect(broadcastRoute).toContain("drainOutboxAfterResponse(");
    expect(broadcastRoute).toMatch(/result\.ok && !dryRun/);
  });

  it("fires on the 9am run, so 9am means 9am", () => {
    expect(dailyRoute).toContain("drainOutboxAfterResponse(");
  });

  it("gives both routes the runtime `after` borrows", () => {
    // Without maxDuration the callback is cut off at the platform default and
    // the send is silently truncated.
    expect(broadcastRoute).toContain("export const maxDuration = 300");
    expect(dailyRoute).toContain("export const maxDuration = 300");
  });
});

describe("the drain answers what Vercel Cron sends", () => {
  it("handles GET, which is the only method Vercel Cron issues", () => {
    // A POST-only route here is the quiet version of not being registered:
    // invoked on schedule, answering 405, deploy green, outbox stuck.
    expect(route).toContain("export async function GET(");
  });

  it("keeps POST, for any scheduler already pointed at it", () => {
    expect(route).toContain("export async function POST(");
  });

  it("does the same work and takes the same secret either way", () => {
    // The method must not be the authorisation, and GET must not be a
    // weaker path into the same send.
    expect(route).toMatch(/export async function GET\(request: Request\) \{\s*return drain\(request\);/);
    expect(route).toMatch(/export async function POST\(request: Request\) \{\s*return drain\(request\);/);
    expect(route.match(/resolveCommsCronSecret\(\)/g) ?? []).toHaveLength(1);
    expect(route.match(/processCommunicationOutbox\(/g) ?? []).toHaveLength(1);
  });

  it("still refuses a secret passed in the query string", () => {
    // Registering the cron did not loosen this: a URL carries the secret into
    // logs and referrers.
    expect(route).toContain('url.searchParams.has("secret")');
    expect(route).toMatch(/searchParams\.has\("secret"\)[\s\S]{0,160}401/);
  });

  it("refuses rather than runs when no secret is configured", () => {
    expect(route).toMatch(/if \(!resolved\.ok\)[\s\S]{0,160}503/);
  });

  it("compares the secret in constant time", () => {
    expect(route).toContain("secretsEqual(provided, resolved.secret)");
  });
});
