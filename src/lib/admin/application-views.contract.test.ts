/**
 * The applications queue's tabs.
 *
 * The owner found this one himself, from the screen: a tab that read "32 In
 * progress" and opened an empty page. Measured against production on
 * 13 December 2026, all five tabs were wrong in the same way — the NUMBER was
 * computed in `getApplicationCommandMeta` and the FILTER in
 * `getAdminApplications`, with nothing holding them to the same rule:
 *
 *     tab                 said      clicking it gave
 *     ──────────────────────────────────────────────
 *     Needs assigning      213      249
 *     Payment pending      177      170
 *     In progress           32        0
 *
 * These tests exist so that cannot come back. The rule is that a view is
 * declared once and both the count and the query are derived from it, and
 * every test below is a different way of refusing to take that on trust.
 */

import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

import {
  APPLICATION_VIEWS,
  applicationViewOf,
  applicationViewQueryPlan,
  countApplicationViews,
  getApplicationView,
  matchesApplicationView,
  type ApplicationViewKey,
} from "./application-views";
import { APPLICATION_STATUS_VALUES } from "@/lib/application-status";

/**
 * Every status the system can produce, not just the ones it declares.
 *
 * `payment_failed` is on seven live applications and is absent from
 * `APPLICATION_STATUS_OPTIONS`; the empty string and the unknown value stand
 * for a row written by something that did not read this file.
 */
const ALL_STATUSES = [
  ...APPLICATION_STATUS_VALUES,
  "payment_failed",
  "in_process",
  "assigned_to_agent",
  "",
  "something_new_nobody_declared",
];

/**
 * The real shape of the queue, from production on 13 December 2026.
 *
 * Nine status/payment_status pairs, 253 applications. Pinned here as the
 * regression: these are the exact numbers the owner was shown, so a change
 * that moves them has to move them on purpose.
 */
const PRODUCTION_SNAPSHOT: { status: string; count: number }[] = [
  { status: "payment_pending", count: 170 },
  { status: "completed", count: 39 },
  { status: "submitted", count: 31 },
  { status: "payment_failed", count: 7 },
  { status: "cancelled", count: 5 },
  { status: "document_pending", count: 1 },
];

function expandSnapshot(): string[] {
  return PRODUCTION_SNAPSHOT.flatMap((entry) => Array.from({ length: entry.count }, () => entry.status));
}

/**
 * Interpret a query plan the way PostgREST would, independently of the code
 * that decides which rows belong to a view.
 *
 * This is the point of the whole file. `matchesApplicationView` answers "is
 * this row in this view?" for the COUNT; this function answers the same
 * question from the QUERY PLAN the database is actually sent. If the two ever
 * disagree, a tab shows one number and opens a different list — which is
 * exactly what production was doing.
 */
function queryWouldReturn(key: ApplicationViewKey, status: string): boolean {
  const plan = applicationViewQueryPlan(key);
  if (plan === null) return true;
  if (plan.op === "in") return plan.values.includes(status);

  // `not.in.(a,b,c)` — parsed back out of the string the database is sent,
  // not read off the array it was built from, so a broken join is caught.
  const inner = plan.postgrest.replace(/^\(/, "").replace(/\)$/, "");
  return !inner.split(",").includes(status);
}

describe("a tab's number and a tab's filter cannot disagree", () => {
  it("returns exactly the rows it counted, for every view and every status", () => {
    for (const view of APPLICATION_VIEWS) {
      for (const status of ALL_STATUSES) {
        const counted = matchesApplicationView(view, status);
        const returned = queryWouldReturn(view.key, status);
        expect(
          returned,
          `"${view.label}" counts ${JSON.stringify(status)} as ${counted} but the query would return ${returned}`,
        ).toBe(counted);
      }
    }
  });

  it("is the only translation — the data layer applies the plan, verbatim", () => {
    /*
      A second translation built by hand in the data layer is how the first
      mismatch happened, so this checks the CALL rather than the import.
      Asserting only that the name appears somewhere in the file passes while
      the import sits there unused — which is exactly what a mutation of the
      call site produced when this test was weaker.

      The three lines below are the whole of the narrowing: the plan is read
      from the requested view, and each branch passes the plan's own fields
      to the query builder rather than re-deriving them.
    */
    const crm = readFileSync(join(process.cwd(), "src/lib/admin-crm.ts"), "utf8");
    const body = crm.replace(/^import[\s\S]*?\n\n/, "");

    expect(body, "the view is no longer turned into a plan").toContain(
      "applicationViewQueryPlan(filters.view)",
    );
    expect(body, "the in-list is no longer taken from the plan").toContain(
      "query.in(plan.column, plan.values)",
    );
    expect(body, "the not-in list is no longer taken from the plan").toContain(
      'query.not(plan.column, "in", plan.postgrest)',
    );
    expect(body, "the counts no longer come from the view declarations").toContain(
      "countApplicationViews(",
    );
  });
});

describe("the numbers add up", () => {
  it("puts every application in exactly one view", () => {
    const tabs = APPLICATION_VIEWS.filter((view) => view.key !== "all");
    for (const status of ALL_STATUSES) {
      const matching = tabs.filter((view) => matchesApplicationView(view, status));
      expect(
        matching.length,
        `${JSON.stringify(status)} is in ${matching.length} views: ${matching.map((v) => v.label).join(", ")}`,
      ).toBe(1);
    }
  });

  it("makes Everything the sum of the other four", () => {
    /*
      The property that makes the row of numbers trustworthy. If the parts do
      not add up to the whole, either something is counted twice or something
      is in no tab at all — and the second one is invisible, which is worse.
    */
    const counts = countApplicationViews(ALL_STATUSES);
    const parts = APPLICATION_VIEWS.filter((view) => view.key !== "all").reduce(
      (sum, view) => sum + counts[view.key],
      0,
    );
    expect(parts).toBe(counts.all);
    expect(counts.all).toBe(ALL_STATUSES.length);
  });

  it("reproduces the production queue the owner was looking at", () => {
    const counts = countApplicationViews(expandSnapshot());
    expect(counts).toEqual({ all: 253, unpaid: 170, todo: 32, done: 39, problem: 12 });
    expect(counts.unpaid + counts.todo + counts.done + counts.problem).toBe(counts.all);
  });

  it("shows work where the broken tab showed nothing", () => {
    /*
      The specific regression. The old "In progress" tab filtered on
      `in_process`/`in_progress`, and NEITHER EXISTS in the database — the 31
      applications it meant are `submitted`. "To do" has to find them.
    */
    const counts = countApplicationViews(expandSnapshot());
    expect(counts.todo).toBeGreaterThan(0);
    expect(applicationViewOf("submitted")).toBe("todo");
    expect(queryWouldReturn("todo", "submitted")).toBe(true);
  });
});

describe("a status nobody declared still has somewhere to go", () => {
  it("files an unknown status under To do rather than losing it", () => {
    /*
      `payment_failed` is real, is on seven applications, and is not in
      `APPLICATION_STATUS_OPTIONS`. It is named in the Problem list, so it is
      found. Anything NOT named anywhere falls to To do, where a person sees
      it — the alternative is a row that appears in Everything and in no other
      tab, which is how a dead filter survives long enough to be found from
      the screen.
    */
    expect(applicationViewOf("payment_failed")).toBe("problem");
    expect(applicationViewOf("something_new_nobody_declared")).toBe("todo");
    expect(applicationViewOf("")).toBe("todo");
    expect(applicationViewOf(null)).toBe("todo");
    expect(applicationViewOf(undefined)).toBe("todo");
  });

  it("treats the status case- and space-insensitively, as the database is not tidy", () => {
    expect(applicationViewOf("  Completed  ")).toBe("done");
    expect(applicationViewOf("PAYMENT_PENDING")).toBe("unpaid");
  });

  it("falls back to Everything for a tab name that is not one", () => {
    expect(getApplicationView("no-such-view").key).toBe("all");
    expect(applicationViewQueryPlan("no-such-view")).toBeNull();
  });
});

describe("the query plan is the shape PostgREST takes", () => {
  it("sends a parenthesised comma list for not-in, and an array for in", () => {
    const todo = applicationViewQueryPlan("todo");
    expect(todo?.op).toBe("not_in");
    expect(todo && "postgrest" in todo ? todo.postgrest : "").toMatch(/^\([a-z_,]+\)$/);

    const done = applicationViewQueryPlan("done");
    expect(done?.op).toBe("in");
    expect(done && "values" in done ? done.values : []).toContain("completed");
  });

  it("narrows on status alone, so counting one column is enough", () => {
    // The counts read `status` and nothing else. A plan that reached for a
    // second column would make the number and the query diverge again, this
    // time silently.
    for (const view of APPLICATION_VIEWS) {
      const plan = applicationViewQueryPlan(view.key);
      if (plan) expect(plan.column).toBe("status");
    }
  });
});
