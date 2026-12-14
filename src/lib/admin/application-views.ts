/**
 * The five views at the top of the applications queue.
 *
 * ──────────────────────────────────────────────────────────────────────────
 * WHY THIS FILE EXISTS
 *
 * Each tab used to be declared twice. The NUMBER came from a `stats` object
 * computed in `getApplicationCommandMeta`, and the FILTER came from a separate
 * `if (status === …)` ladder in `getAdminApplications`. Nothing made the two
 * agree, and on production data they did not:
 *
 *     tab                 said      clicking it actually gave
 *     ───────────────────────────────────────────────────────
 *     Needs assigning      213      249   (the count excluded completed;
 *                                          the filter did not)
 *     Payment pending      177      170   (the count also counted
 *                                          payment_status = pending)
 *     In progress           32        0   ← the count included `submitted`;
 *                                          the filter asked for `in_process`
 *                                          or `in_progress`, and NEITHER OF
 *                                          THOSE EXISTS IN THE DATABASE
 *
 * A tab that reads "32" and then shows an empty page is worse than no tab:
 * it tells you there is work and then tells you there is none.
 *
 * So the view is declared ONCE here, as a status set, and both the count and
 * the query are derived from that one declaration. They cannot drift again
 * because there is no second place to drift to.
 *
 * ──────────────────────────────────────────────────────────────────────────
 * WHY THESE FIVE
 *
 * Measured against all 253 applications on 13 December 2026, the whole
 * database uses nine status/payment_status pairs. The views are built to
 * PARTITION that: every application lands in exactly one, and the four
 * numbers add up to the total.
 *
 *     Unpaid     170        ← payment_pending
 *     To do       32        ← submitted (31) + document_pending (1)
 *     Done        39        ← completed
 *     Problem     12        ← payment_failed (7) + cancelled (5)
 *     ─────────────
 *     Everything 253 ✓
 *
 * That property is what makes the numbers trustworthy: a total that is the
 * sum of its parts cannot be hiding anything, and nothing is counted twice.
 * `applicationViewsPartitionTheQueue` in the contract test holds it.
 *
 * "Needs assigning" is gone. 249 of 253 applications have no agent, because
 * this shop does not assign — it is one counter. A filter that matches 98% of
 * the queue is not a filter, and it was the top-left button on the busiest
 * screen in the panel.
 */

/** Paid for, not finished, nothing wrong — the actual work queue. */
export const APPLICATION_VIEW_TODO = "todo";

export type ApplicationViewKey = "all" | "unpaid" | typeof APPLICATION_VIEW_TODO | "done" | "problem";

/**
 * Money has not arrived.
 *
 * `draft` sits here rather than in the work queue: a half-filled form nobody
 * paid for is something to chase, not something to do.
 */
const UNPAID_STATUSES = ["draft", "payment_pending"] as const;

/** Finished, from this shop's side. */
const DONE_STATUSES = ["completed", "delivered"] as const;

/**
 * Something went wrong and a person has to decide what happens next.
 *
 * `payment_failed` is in this list but NOT in `APPLICATION_STATUS_OPTIONS` —
 * seven live applications carry it, so it is a status the system produces and
 * cannot set by hand. Leaving it out of here would drop those seven out of
 * every view but Everything.
 */
const PROBLEM_STATUSES = [
  "payment_failed",
  "rejected",
  "cancelled",
  "refunded",
  "objection",
] as const;

/**
 * Everything the three lists above do not claim.
 *
 * To do is deliberately the CATCH-ALL rather than its own list of
 * `submitted`, `documents_required`, `assigned_to_agent` and the rest. A
 * status added to the system later — or one like `payment_failed` that the
 * code never declared — then appears in the work queue, where somebody sees
 * it. The alternative is that it belongs to no view and is invisible
 * everywhere except Everything, which is how a dead `in_progress` filter went
 * unnoticed long enough for the owner to find it himself.
 */
const CLAIMED_STATUSES = [...UNPAID_STATUSES, ...DONE_STATUSES, ...PROBLEM_STATUSES];

/**
 * How a view selects rows, as data rather than as a query.
 *
 * `getAdminApplications` turns this into a PostgREST call and the contract
 * test interprets it directly against fixture rows. Because both read the
 * same descriptor, a view whose number and whose query disagree is a test
 * failure rather than something the owner has to notice in production.
 */
export type ApplicationViewFilter =
  | { kind: "all" }
  | { kind: "status_in"; statuses: readonly string[] }
  | { kind: "status_not_in"; statuses: readonly string[] };

export type ApplicationView = {
  key: ApplicationViewKey;
  label: string;
  /** What the number under the label means, for the tab's title attribute. */
  hint: string;
  filter: ApplicationViewFilter;
};

export const APPLICATION_VIEWS: readonly ApplicationView[] = [
  {
    key: "all",
    label: "Everything",
    hint: "Every application, in any state",
    filter: { kind: "all" },
  },
  {
    key: "unpaid",
    label: "Unpaid",
    hint: "Payment has not arrived — chase these",
    filter: { kind: "status_in", statuses: UNPAID_STATUSES },
  },
  {
    key: APPLICATION_VIEW_TODO,
    label: "To do",
    hint: "Paid for and not finished — today's work",
    filter: { kind: "status_not_in", statuses: CLAIMED_STATUSES },
  },
  {
    key: "done",
    label: "Done",
    hint: "Completed or delivered",
    filter: { kind: "status_in", statuses: DONE_STATUSES },
  },
  {
    key: "problem",
    label: "Problem",
    hint: "Failed, cancelled, refunded or under objection",
    filter: { kind: "status_in", statuses: PROBLEM_STATUSES },
  },
] as const;

export function normalizeApplicationStatus(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

export function isApplicationViewKey(value: unknown): value is ApplicationViewKey {
  return APPLICATION_VIEWS.some((view) => view.key === value);
}

export function getApplicationView(key: unknown): ApplicationView {
  return APPLICATION_VIEWS.find((view) => view.key === key) ?? APPLICATION_VIEWS[0];
}

/**
 * Does this row belong to this view?
 *
 * The one place the question is answered. A row with no status at all counts
 * as To do for the reason the catch-all exists: a broken row somebody can see
 * beats a broken row nobody can.
 */
export function matchesApplicationView(view: ApplicationView, status: unknown): boolean {
  const value = normalizeApplicationStatus(status);
  switch (view.filter.kind) {
    case "all":
      return true;
    case "status_in":
      return view.filter.statuses.includes(value);
    case "status_not_in":
      return !view.filter.statuses.includes(value);
  }
}

/**
 * Which single view a row lives in, ignoring Everything.
 *
 * Only meaningful because the four views partition the queue — see the note
 * at the top of this file and the test that holds it.
 */
export function applicationViewOf(status: unknown): ApplicationViewKey {
  const view = APPLICATION_VIEWS.filter((entry) => entry.key !== "all").find((entry) =>
    matchesApplicationView(entry, status),
  );
  return view?.key ?? APPLICATION_VIEW_TODO;
}

export type ApplicationViewCounts = Record<ApplicationViewKey, number>;

/**
 * The numbers on the tabs, from the same declarations the query uses.
 *
 * Takes the statuses rather than whole applications so that the caller can
 * select one column instead of the row: counting 253 applications should not
 * mean reading 253 blobs of form data.
 */
export function countApplicationViews(statuses: readonly unknown[]): ApplicationViewCounts {
  const counts = Object.fromEntries(
    APPLICATION_VIEWS.map((view) => [view.key, 0]),
  ) as ApplicationViewCounts;

  for (const status of statuses) {
    for (const view of APPLICATION_VIEWS) {
      if (matchesApplicationView(view, status)) counts[view.key] += 1;
    }
  }

  return counts;
}

/**
 * The view, as the arguments a PostgREST query needs.
 *
 * Pure, and returned as data rather than applied to a query builder, so the
 * contract test can check the translation without standing up a database or
 * mocking a client. `getAdminApplications` is the only caller; a test asserts
 * that it is, because a second hand-rolled translation somewhere else is
 * precisely how the counts and the filters came apart the first time.
 *
 * `null` means "no narrowing" — the Everything tab.
 */
export type ApplicationViewQueryPlan =
  | null
  | { op: "in"; column: "status"; values: string[] }
  | { op: "not_in"; column: "status"; values: string[]; postgrest: string };

export function applicationViewQueryPlan(key: unknown): ApplicationViewQueryPlan {
  const { filter } = getApplicationView(key);
  switch (filter.kind) {
    case "all":
      return null;
    case "status_in":
      return { op: "in", column: "status", values: [...filter.statuses] };
    case "status_not_in":
      return {
        op: "not_in",
        column: "status",
        values: [...filter.statuses],
        /*
          PostgREST wants the list as a parenthesised string for `not.in`,
          unlike `.in()` which takes an array. Built here so the shape is
          asserted once in a test rather than typed out at the call site.
        */
        postgrest: `(${filter.statuses.join(",")})`,
      };
  }
}
