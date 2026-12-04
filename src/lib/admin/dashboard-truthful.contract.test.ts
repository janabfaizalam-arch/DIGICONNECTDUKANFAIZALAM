/**
 * The admin dashboard has to be believable before it is anything else.
 *
 * It was not. Two widgets selected `applications.customer_name`, a column that
 * has never existed; PostgREST rejected both queries; the code read
 * `(result.data ?? [])` and rendered the rejection as *"No applications in
 * this period"* — on the same screen as a stat card correctly showing 18,
 * because that one counted through a different query. Production held 237
 * applications throughout.
 *
 * A third widget printed the literal "Customer record" for every row while the
 * customer's name was being selected and dropped.
 *
 * These pin the fixes. They assert on source rather than on a rendered DOM:
 * vitest runs `environment: "node"` here, with no browser and no database.
 */

import { describe, expect, it } from "vitest";

import { readCode } from "@/lib/testing/source";
import {
  APPLICATION_IDENTITY_COLUMNS,
  customerMobileFromApplication,
  customerNameFromApplication,
} from "./application-identity";

const DATA = "src/lib/admin/dashboard-data.ts";
const VIEW = "src/components/admin/admin-dashboard-view.tsx";
const LEGACY = "src/lib/admin/admin-dashboard.ts";

const data = readCode(DATA);
const view = readCode(VIEW);

/* ─────────────────────────────────────────────────────────────────────────
   The bug itself
   ───────────────────────────────────────────────────────────────────────── */

/**
 * Columns that do NOT exist in production, verified against
 * `information_schema` on 4 December 2026, each of which was being selected.
 *
 * A name alone is not enough to judge: `insurance_quotations.customer_name`
 * is a real column and selecting it is correct. Only the table-and-column
 * pair is wrong, so that is what this checks.
 */
const NONEXISTENT_COLUMNS: ReadonlyArray<{ table: string; column: string; found: string }> = [
  { table: "applications", column: "customer_name", found: "customer_details / form_data hold the name" },
  { table: "customers", column: "full_name", found: "the column is called `name`" },
];

/** Every `.select(...)` that belongs to a `from("<table>")` in one file. */
function selectsOn(source: string, table: string): string[] {
  const out: string[] = [];
  const from = `from("${table}")`;
  let at = source.indexOf(from);
  while (at !== -1) {
    // The select may sit on the same line or a few lines down the chain.
    const window = source.slice(at, at + 400);
    const select = window.match(/\.select\((["'`])([^"'`]*)\1/);
    if (select) out.push(select[2]);
    at = source.indexOf(from, at + from.length);
  }
  return out;
}

describe("no query asks the database for a column that does not exist", () => {
  const files = [DATA, LEGACY] as const;

  // A plain loop rather than it.each, so a failure names the column instead of
  // reading "never selects undefined".
  for (const { table, column, found } of NONEXISTENT_COLUMNS) {
    it(`never selects ${table}.${column} — ${found}`, () => {
    /*
      This is the whole bug in one assertion. Such a column is fine to READ off
      a row object — a missing key just falls through — but naming it in a
      PostgREST select rejects the entire query, and a caller reading
      `(result.data ?? [])` turns that rejection into an empty list.
    */
      for (const file of files) {
        for (const select of selectsOn(readCode(file), table)) {
          expect(select.split(",").map((c) => c.trim()), `${file}: from("${table}")`).not.toContain(column);
        }
      }
    });
  }

  it("still selects the two jsonb columns the name is actually resolved from", () => {
    for (const column of APPLICATION_IDENTITY_COLUMNS.split(",").map((c) => c.trim())) {
      expect(data, column).toContain(column);
    }
  });

  it("leaves alone a same-named column that genuinely exists elsewhere", () => {
    // insurance_quotations really does have customer_name. A blanket ban on
    // the string would have flagged it and taught the next reader to ignore
    // this test.
    const quotations = selectsOn(readCode(LEGACY), "insurance_quotations");
    expect(quotations.some((select) => select.includes("customer_name"))).toBe(true);
  });
});

/* ─────────────────────────────────────────────────────────────────────────
   The helper that replaces it
   ───────────────────────────────────────────────────────────────────────── */

describe("resolving who an application belongs to", () => {
  it("prefers customer_details, then form_data", () => {
    expect(customerNameFromApplication({ customer_details: { name: "Asha" }, form_data: { name: "Other" } })).toBe("Asha");
    expect(customerNameFromApplication({ form_data: { name: "Ramesh" } })).toBe("Ramesh");
  });

  it("tolerates the absent customer_name key rather than depending on it", () => {
    // The row has no such property, exactly as a real row does not. Reading it
    // must not throw and must not change the answer.
    expect(customerNameFromApplication({ customer_details: { name: "Asha" } })).toBe("Asha");
    expect(customerNameFromApplication({})).toBe("Not available");
  });

  it("survives a jsonb column arriving as null or a non-object", () => {
    expect(customerNameFromApplication({ customer_details: null, form_data: { name: "Sita" } })).toBe("Sita");
    expect(customerNameFromApplication({ customer_details: "not an object" })).toBe("Not available");
  });

  it("never returns a blank name", () => {
    expect(customerNameFromApplication({ customer_details: { name: "   " } })).toBe("Not available");
  });

  it("reduces a mobile to its last ten digits", () => {
    expect(customerMobileFromApplication({ customer_details: { mobile: "+91 98765 43210" } })).toBe("9876543210");
    expect(customerMobileFromApplication({})).toBe("");
  });

  it("is the one definition, not a copy in each file", () => {
    // The duplicate in admin-dashboard.ts tolerated the missing column; the
    // select beside it did not. One shared helper is what keeps the two from
    // drifting again.
    expect(readCode(LEGACY)).toContain('from "@/lib/admin/application-identity"');
    expect(readCode(LEGACY)).not.toMatch(/function customerNameFromApplication/);
  });
});

/* ─────────────────────────────────────────────────────────────────────────
   A failed query must not look like good news
   ───────────────────────────────────────────────────────────────────────── */

describe("a widget that could not load says so", () => {
  it("reports a per-widget status rather than only an array", () => {
    expect(data).toContain("widgetStatus");
    expect(data).toContain("function widgetStatusOf");
  });

  it("derives that status from each query's own error", () => {
    for (const result of [
      "recentAppsResult",
      "attentionAppsResult",
      "failedPaymentsResult",
      "pendingPartnersResult",
      "recentCustomersResult",
    ]) {
      expect(data, result).toContain(`widgetStatusOf(${result})`);
    }
  });

  it("logs the failure instead of swallowing it", () => {
    // Five of seven widgets turned a rejection into an empty list with no
    // trace anywhere, which is how a missing column went unnoticed.
    expect(data).toContain("widget_query_failed");
  });

  it("treats an unconfigured database as failed, not as empty", () => {
    const fallback = data.slice(data.indexOf("Supabase admin client is not configured") - 2000);
    expect(fallback).toContain('recentApplications: "failed"');
  });

  it("renders a distinct state in the card, not the empty copy", () => {
    expect(view).toMatch(/failed\?:\s*boolean/);
    expect(view).toContain("{failed ? (");
    expect(view).toContain("could not be loaded");
    // The misleading copy may still exist for the genuinely-empty case, but it
    // must no longer be what a failure shows.
    expect(view.indexOf("{failed ? (")).toBeLessThan(view.indexOf("{empty}"));
  });

  it("passes the status at every Feed that has one", () => {
    for (const key of ["recentApplications", "recentCustomers"]) {
      expect(view, key).toContain(`payload.widgetStatus.${key} === "failed"`);
    }
  });
});

/* ─────────────────────────────────────────────────────────────────────────
   Numbers that say what they mean
   ───────────────────────────────────────────────────────────────────────── */

describe("the figures on the card", () => {
  it("does not hardcode a placeholder where the customer's name was fetched", () => {
    expect(data).not.toContain('title: "Customer record"');
    expect(data).toContain("c.name");
  });

  it("shows who an application belongs to, not only which service", () => {
    expect(data).toContain("title: customerNameFromApplication(app)");
  });

  it("prints a percentage once", () => {
    // `delta.label` is that same percentage already formatted, so rendering
    // both read "260% +260%".
    const moved = view.slice(view.indexOf("{moved ? ("), view.indexOf("{moved ? (") + 900);
    expect(moved).toContain("Math.abs(delta.percent ?? 0)}%");
    expect(moved).not.toMatch(/\{delta\.label\}<\/span>/);
  });

  it("distinguishes the unassigned count from the pending one in words", () => {
    // 196 and 189 are both correct and measure different things; only the
    // labels made them look like a contradiction.
    expect(data).toContain("Open, with no agent assigned");
  });
});
