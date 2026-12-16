import { describe, expect, it } from "vitest";

import { readCode } from "@/lib/testing/source";

const queue = readCode("src/components/portal/admin-applications.tsx");

/* ─────────────────────────────────────────────────────────────────────────
   Nothing scrolls sideways
   ───────────────────────────────────────────────────────────────────────── */

/**
 * The queue was five counter cards above a ten-column table — application id,
 * customer, service, source, status, payment, amount, agent, created, actions
 * — with three buttons stacked in every row. On a phone it scrolled sideways
 * past the columns that mattered.
 */
describe("an application is a card, not ten cells", () => {
  it("has no table left", () => {
    for (const tag of ["<table", "<thead", "<tbody", "<th ", "<td "]) {
      expect(queue, `${tag} is back`).not.toContain(tag);
    }
  });

  it("renders one row per application", () => {
    expect(queue).toContain("ApplicationRow");
    expect(queue).toMatch(/rows\.map\(\(row\) => \(/);
  });

  it("makes the row itself the link rather than a View button inside it", () => {
    // A row with a "View" button wastes the other 95% of the tap target.
    expect(queue).toContain("<Link href={rowHref(row)}");
    expect(queue).not.toMatch(/>\s*View\s*</);
  });

  it("keeps the row to two lines, so the list is the screen", () => {
    /*
      It was four stacked lines and a bordered footer per application — six
      filled a laptop. The footer is gone (its one control is on the row now)
      and the identifiers share a line.
    */
    expect(queue, "the separate action footer is back").not.toContain("border-t border-[var(--dc-ink)]/8 px-3.5");
    expect(queue, "rows are no longer a single divided list").toContain("divide-y divide-ds-border");
  });

  it("shows a reference that says something instead of a uuid fragment", () => {
    // "c08ecef1" told nobody anything. "AAD-260830-C08E" carries the service
    // and the day, and can be read down a phone.
    expect(queue).not.toContain("shortId");
    expect(queue).toContain("applicationReference(row)");
  });
});

/* ─────────────────────────────────────────────────────────────────────────
   Act without opening it
   ───────────────────────────────────────────────────────────────────────── */

/**
 * Moving one file forward used to be: open it, find the sidebar, change the
 * dropdown, press Save Changes, go back. For a queue of a hundred that is
 * five hundred clicks.
 */
describe("status change from the list", () => {
  it("patches the application in place", () => {
    expect(queue).toContain("/api/admin/applications/${target}");
    expect(queue).toContain('method: "PATCH"');
    // No assignment step any more: the owner handles every application.
    expect(queue).not.toContain("assignedAgentId");
  });

  it("puts the status on the row itself, not behind a button", () => {
    /*
      The owner's ask, in his words: "status update doc numbers bahar hi
      dikhjayen, page ke andar jaane ki zaroorat kam ho." Moving one file
      forward used to cost a click to reveal the control, a click to open it,
      and a click to choose. The first of those is gone.
    */
    expect(queue, "the status control is hidden behind a reveal again").not.toContain(
      "Change status or assign",
    );
    expect(queue).toContain('onChange={(event) => patch("status", event.target.value)}');
  });

  it("shows the chosen status straight away instead of snapping back", () => {
    // Without this the select reverts to the old value for the length of the
    // round trip, which reads as "it did not work".
    expect(queue).toContain("optimisticStatus");
    expect(queue).toContain("setOptimisticStatus(null)");
  });

  it("can still show a status the dropdown never offered", () => {
    /*
      `payment_failed` is on seven live applications and is absent from
      APPLICATION_STATUS_OPTIONS. Without a fallback option the select falls
      to its first entry, and the next save silently rewrites a status nobody
      meant to touch.
    */
    expect(queue).toContain("APPLICATION_STATUS_OPTIONS.some((option) => option.value === status)");
  });

  it("offers the real status list rather than a hand-written one", () => {
    // A second copy of the statuses drifts from the one the rest of the panel
    // validates against.
    expect(queue).toContain("APPLICATION_STATUS_OPTIONS.map");
  });

  it("refreshes the list so the card shows what was saved", () => {
    expect(queue).toContain("router.refresh()");
  });

  it("blocks a second change while one is in flight", () => {
    expect(queue).toContain("disabled={saving !== null}");
  });

  it("says when a save failed rather than looking like it worked", () => {
    expect(queue).toContain('error(caught instanceof Error ? caught.message : "Could not save.")');
  });
});

/* ─────────────────────────────────────────────────────────────────────────
   The counters are the filter
   ───────────────────────────────────────────────────────────────────────── */

/**
 * "102 unassigned" was a number you read and then went hunting for a dropdown
 * to act on. It is the button that shows you those 102 now.
 */
describe("the counts are how you filter", () => {
  it("renders each count as a pressable view", () => {
    expect(queue).toContain("APPLICATION_VIEWS.map");
    expect(queue).toContain("aria-pressed={active}");
  });

  it("takes both the labels and the numbers from the one declaration", () => {
    /*
      The tabs used to be a literal array here, with each count read off a
      `stats` object computed by a different rule than the filter. That is how
      "In progress" came to say 32 and open an empty page. Neither the labels
      nor the numbers are written in this file any more — see
      `application-views.contract.test.ts`, which holds the rule itself.
    */
    expect(queue, "the tabs are hand-written here again").not.toContain("const views = [");
    expect(queue).toContain("viewCounts[view.key]");
    for (const gone of ["Needs assigning", "In progress"]) {
      expect(queue, `the broken "${gone}" tab is back`).not.toContain(gone);
    }
  });

  it("no longer makes you press Apply before a filter takes effect", () => {
    expect(queue).not.toMatch(/>\s*Apply\s*</);
    expect(queue).not.toContain("submitFilters");
  });

  it("folds the rarely-used filters away and says when they are on", () => {
    expect(queue).toContain("showMore");
    expect(queue).toContain("extraFilters");
    expect(queue).toContain("Clear search and filters");
  });
});

/* ─────────────────────────────────────────────────────────────────────────
   Honest about what is missing
   ───────────────────────────────────────────────────────────────────────── */

describe("the row says what it does not know", () => {
  it("has no assignment control (the owner does all the work)", () => {
    expect(queue).not.toContain("Nobody assigned");
  });

  it("shows what is attached without opening the file", () => {
    /*
      The other half of "doc numbers bahar hi dikhjayen". How many documents,
      how many of them final, and how many were rejected — all three were a
      tap into the detail page and a tap back, for every one of 253 rows.
    */
    expect(queue).toContain("row.document_count");
    expect(queue).toContain("row.final_document_count");
    expect(queue).toContain("row.rejected_document_count");
  });

  it("does not call a completed application wrong for having no final document", () => {
    // PR #239 made the final document optional for completion. This list is
    // not the place to re-litigate that, so only a REJECTED document — which
    // unambiguously needs a re-upload — is flagged.
    expect(queue).not.toMatch(/final document missing/i);
  });

  it("shows a disabled WhatsApp rather than a dead link when there is no mobile", () => {
    expect(queue).toContain("No mobile number on this application");
  });

  it("distinguishes an existing invoice from one still to be made", () => {
    expect(queue).toContain("row.invoice_id ? \"Open the invoice\" : \"Generate an invoice\"");
  });
});
