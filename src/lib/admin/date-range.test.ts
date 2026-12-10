import { readFileSync } from "fs";
import { join } from "path";

import { describe, expect, it } from "vitest";

import { formatDelta, parseAdminDatePreset, resolveAdminDateRange } from "./date-range";
import {
  ADMIN_NAV_GROUPS,
  flattenAdminNav,
  isAdminNavActive,
  navigableGroups,
  resolveAdminBreadcrumbs,
} from "./nav";

describe("admin date ranges (IST / FY)", () => {
  it("defaults unknown presets to last_7_days", () => {
    expect(parseAdminDatePreset("nope")).toBe("last_7_days");
  });

  it("builds current FY starting April 1 for mid-year dates", () => {
    const range = resolveAdminDateRange({ preset: "current_fy", now: new Date("2026-07-22T10:00:00+05:30") });
    expect(range.preset).toBe("current_fy");
    expect(range.label).toBe("Current Financial Year");
    // FY start 2026-04-01 00:00 IST = 2026-03-31T18:30:00.000Z
    expect(range.fromIso).toBe("2026-03-31T18:30:00.000Z");
  });

  it("handles previous-period zero safely", () => {
    expect(formatDelta(10, 0)).toEqual({ absolute: 10, percent: null, label: "New" });
    // Was "0%", which claimed a measurement where none exists. Both the
    // 0-from-0 case and an unchanged non-zero figure now say so plainly.
    expect(formatDelta(0, 0).label).toBe("No change");
    expect(formatDelta(189, 189).label).toBe("No change");
    expect(formatDelta(189, 189).percent).toBe(0);
    expect(formatDelta(0, 0).percent).toBeNull();
    expect(formatDelta(12, 10).label).toBe("+20%");
  });
});

describe("admin nav IA", () => {
  it("keeps tickets and core-config out of the sidebar without hiding them", () => {
    /*
      Both screens exist and neither saves anything: the ticket desk writes to
      `localStorage`, and core-config's save button persists nothing. They used
      to be deleted from the nav outright, which is how the panel ended up with
      screens nobody could find. They are marked `unfinished` now — listed on
      the directory page with a "not connected yet" label, and kept out of the
      sidebar so nobody is led into one by accident.
    */
    const sidebar = navigableGroups().flatMap((group) =>
      group.items.map((item) => item.href),
    );
    expect(sidebar).not.toContain("/admin/tickets");
    expect(sidebar).not.toContain("/admin/settings/core-config");

    const all = flattenAdminNav();
    for (const href of ["/admin/tickets", "/admin/settings/core-config"]) {
      const item = all.find((entry) => entry.href === href);
      expect(item, `${href} vanished instead of being marked`).toBeTruthy();
      expect(item!.unfinished, `${href} is listed without saying it does not work`).toBeTruthy();
    }

    // `/admin/agency-partners` is one of the pinned six, so it is drawn by
    // the Daily section rather than inside DC Partners — see
    // pinned-nav.contract.test.ts, which asserts the other half of that.
    expect(sidebar).not.toContain("/admin/agency-partners");
    expect(sidebar).toContain("/admin/payment-reconciliation");
    expect(sidebar).toContain("/admin/homepage");
    // The outbox left the sidebar when WhatsApp became one screen; it is a
    // declared child of /admin/whatsapp, reached from its Outbox pane.
    expect(sidebar).not.toContain("/admin/communications");
  });

  it("uses DC Partners label", () => {
    const partners = flattenAdminNav().find((item) => item.href === "/admin/agency-partners");
    expect(partners?.label).toBe("DC Partners");
  });

  it("is one nav, ordered by how often the shop opens each section", () => {
    /*
      One list, customer and partner work interleaved on purpose: the owner
      ended the two-workspace split, so the order is now "what gets opened
      most" rather than "which half of the company this belongs to".

      Partners and Commissions sit high, directly after the day's work,
      because DC Partners is one of the six screens he opens daily. Website,
      Messages and Reports sit low because they are weekly at most, and
      Settings is last because it is a switch you touch once.
    */
    expect(ADMIN_NAV_GROUPS.map((group) => group.id)).toEqual([
      "overview",
      "whatsapp",
      "customers",
      "work",
      "partners",
      "earnings",
      "money",
      "catalogue",
      "website",
      "messages",
      "insight",
      "settings",
    ]);
  });

  it("has no workspace concept left to switch between", () => {
    /*
      Guards the removal rather than the arrangement. `ADMIN_WORKSPACES`,
      `getAdminWorkspace` and `workspaceForPath` were the whole of the split;
      if any of them comes back, two lists come back with it and the duplicate
      rows in the sidebar come back too.
    */
    const nav = readFileSync(join(process.cwd(), "src/lib/admin/nav.ts"), "utf8");
    for (const gone of ["ADMIN_WORKSPACES", "getAdminWorkspace", "workspaceForPath", "AdminWorkspaceId"]) {
      expect(nav, `${gone} is back — the nav has two lists again`).not.toContain(gone);
    }
  });

  it("highlights nested routes", () => {
    expect(isAdminNavActive("/admin/applications/abc", "/admin/applications")).toBe(true);
    expect(isAdminNavActive("/admin", "/admin")).toBe(true);
    expect(isAdminNavActive("/admin/customers", "/admin")).toBe(false);
  });

  it("builds breadcrumbs", () => {
    const crumbs = resolveAdminBreadcrumbs("/admin/agency-partners");
    expect(crumbs[0]?.label).toBe("Admin");
    expect(crumbs.some((c) => c.label === "DC Partners")).toBe(true);
  });
});
