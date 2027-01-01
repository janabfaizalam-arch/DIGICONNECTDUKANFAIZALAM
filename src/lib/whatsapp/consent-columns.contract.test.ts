/**
 * The consent table's column names, as the code and the schema each believe them.
 *
 * These drifted apart and nothing noticed. The live table was created by hand
 * with `consent_type` / `status` / `source`; every query in the app asks for
 * `consent_scope` / `consent_status` / `consent_source`. The migration that
 * would have settled it opens with `create table if not exists`, which is a
 * no-op against a table that is already there under another shape — so it ran
 * green and changed nothing.
 *
 * What that cost, until 20261205064500 renamed the columns:
 *
 *   - a broadcast could not queue one message. The consent read failed with
 *     42703, and runBroadcast refuses to read an error as "nobody opted out".
 *   - a "STOP" reply was accepted and lost. That upsert's error is not checked.
 *   - the inbox's opt-out check read nothing and treated everyone as reachable.
 *
 * Postgres only reports a wrong column name when the query runs, so this is the
 * cheapest place to hold the two sides together.
 */

import { readdirSync, readFileSync, statSync } from "fs";
import { join, relative, sep } from "path";

import { describe, expect, it } from "vitest";

import { readCode } from "@/lib/testing/source";

const TABLE = "whatsapp_contact_consents";

/**
 * SQL with its comments gone.
 *
 * `readCode` strips `//` and `/* *​/`, not `--`, so a migration read through it
 * still carries its prose — and this file's own migration discusses
 * `consent_type` at length. Asserting against that text would pass on the
 * explanation of the bug instead of the statements that fix it.
 */
function readSql(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8")
    .split("\n")
    .filter((line) => !/^\s*--/.test(line))
    .join("\n");
}

function filesTouching(dir: string, needle: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...filesTouching(full, needle));
      continue;
    }
    if (!/\.tsx?$/.test(entry) || entry.includes(".test.")) continue;
    if (readFileSync(full, "utf8").includes(needle)) out.push(relative(process.cwd(), full).split(sep).join("/"));
  }
  return out;
}

/**
 * Every application file that queries the consent table.
 *
 * `partner-daily-broadcast.ts` is here because this test refused to pass
 * without it — which is the whole point of listing them. It reads opt-outs the
 * same way the hand-driven broadcast does, and it matters more there: it runs
 * unattended every morning, so an opt-out it failed to see would be ignored
 * again tomorrow and the day after.
 */
const CALLERS = [
  "src/lib/whatsapp/broadcast-send.ts",
  "src/lib/whatsapp/flows/send.ts",
  "src/lib/whatsapp/inbox-send.ts",
  "src/lib/whatsapp/inbox-storage.ts",
  "src/lib/whatsapp/partner-daily-broadcast.ts",
];

const code = Object.fromEntries(CALLERS.map((path) => [path, readCode(path)]));
const reconcile = readSql("supabase/migrations/20261205064500_whatsapp_consents_match_the_code.sql");

describe("the consent table's columns", () => {
  it("is queried only from the files this test checks", () => {
    // A fourth caller added later must fail here rather than go unchecked.
    // Going unchecked is how the drift survived in the first place.
    expect(filesTouching(join(process.cwd(), "src"), TABLE).sort()).toEqual([...CALLERS].sort());
  });

  it("no longer uses the hand-made table's names", () => {
    for (const path of CALLERS) {
      expect(code[path], `${path} must not read consent_type`).not.toContain("consent_type");

      // Only the consent table's own `status` is wrong. A bare "status" is
      // checked by the filter it is used in, not by the word appearing in the
      // file: agency_partners really does have a status column, and banning
      // the string outright failed partner-daily-broadcast.ts for reading it.
      expect(code[path], `${path} must not filter consents on a bare status`).not.toMatch(
        /\.eq\("status", *"opted_(out|in)"\)/,
      );
      expect(code[path], `${path} must not select a bare status from consents`).not.toMatch(
        /select\([^)]*\bstatus\b[^)]*\)[\s\S]{0,80}consent_scope/,
      );
    }
  });

  it("asks for scope and status by the names the table now has", () => {
    expect(code["src/lib/whatsapp/broadcast-send.ts"]).toContain('.in("consent_scope"');
    expect(code["src/lib/whatsapp/broadcast-send.ts"]).toContain('.eq("consent_status", "opted_out")');
    expect(code["src/lib/whatsapp/inbox-send.ts"]).toContain('.eq("consent_scope", "marketing")');
    expect(code["src/lib/whatsapp/partner-daily-broadcast.ts"]).toContain('.in("consent_scope"');
    expect(code["src/lib/whatsapp/partner-daily-broadcast.ts"]).toContain('.eq("consent_status", "opted_out")');
  });

  it("upserts an opt-out on the pair the table is unique over", () => {
    // A different conflict target would insert a second row per number instead
    // of recording the change, and the opt-out would then depend on which row a
    // later read happened to see.
    expect(code["src/lib/whatsapp/inbox-storage.ts"]).toContain('onConflict: "phone_number,consent_scope"');
    expect(reconcile).toContain("whatsapp_contact_consents_phone_scope_key");
  });

  it("establishes every column the queries name", () => {
    // Each of these appears in a statement of the migration, not in its prose.
    expect(reconcile).toContain("rename column consent_type to consent_scope");
    expect(reconcile).toContain("rename column status to consent_status");
    expect(reconcile).toContain("rename column source to consent_source");
    expect(reconcile).toContain("add column if not exists customer_id");
    expect(reconcile).toContain("add column if not exists evidence_reference");
  });

  it("keeps `pending` a state the column will accept", () => {
    // The app's vocabulary has three: a number held with no decision recorded
    // is not a number that opted in. The hand-made check allowed only two.
    expect(reconcile).toContain("check (consent_status in ('opted_in', 'opted_out', 'pending'))");
  });

  it("lets a consent row be written without a source", () => {
    // It was `not null`, so a path recording an opt-out without naming its
    // source would lose the opt-out rather than store an unknown source.
    expect(reconcile).toContain("alter column consent_source drop not null");
  });
});

describe("the migration that could not fix a table", () => {
  it("is left as it is, because it is right for a fresh database", () => {
    // Recorded so nobody edits it to pretend it repaired this one, and so the
    // existence of a second migration for one table has a reason on file.
    const shared = readSql("supabase/migrations/20261118120000_whatsapp_shared_inbox.sql");
    expect(shared).toContain(`create table if not exists public.${TABLE}`);
    expect(shared).toContain("consent_scope text not null");
  });
});
