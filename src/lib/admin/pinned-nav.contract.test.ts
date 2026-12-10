/**
 * The six screens this shop opens every day.
 *
 * Asked which ones, the owner named: dashboard, applications, customers, DC
 * partners, payments, WhatsApp inbox. Measured against the nav, those six sit
 * in FIVE different groups and TWO different workspaces:
 *
 *   /admin                   customer / Overview
 *   /admin/applications      customer / Work in progress
 *   /admin/customers         customer / Customers
 *   /admin/agency-partners   PARTNER  / DC Partners
 *   /admin/payments          customer / Money
 *   /admin/whatsapp          customer / WhatsApp
 *
 * So the daily cost of this nav was five groups to open, or a workspace
 * switch to reach the sixth — before any work had started. Pinning them is
 * the whole fix, and it is why the workspace switcher could stay: it is for
 * browsing the other fifty-six screens, not for starting the day.
 */

import { describe, expect, it } from "vitest";

import { ADMIN_NAV_GROUPS, ADMIN_PINNED_ROUTES, flattenAdminNav, navigableGroups, pinnedAdminItems } from "./nav";
import { readCode } from "@/lib/testing/source";

const shell = readCode("src/components/admin/admin-shell.tsx");

describe("what is pinned", () => {
  it("is the six screens the owner named, in the order he named them", () => {
    expect(pinnedAdminItems().map((item) => item.href)).toEqual([
      "/admin",
      "/admin/applications",
      "/admin/customers",
      "/admin/agency-partners",
      "/admin/payments",
      // The inbox is the workspace's first pane now, so the pinned shortcut
      // is the workspace. Opening it still lands on chats.
      "/admin/whatsapp",
    ]);
  });

  it("resolves every one of them, so a typo cannot silently pin nothing", () => {
    /*
      The pinned set is a list of hrefs, not copies of the items — label, icon
      and description still come from the single nav definition. The cost of
      that is a href that stops matching, and this is what catches it.
    */
    expect(pinnedAdminItems()).toHaveLength(ADMIN_PINNED_ROUTES.length);
  });

  it("spans sections, which is the reason it exists", () => {
    /*
      If all six lived in one section, opening that section would do the same
      job and this whole block would be decoration. They are spread across
      five, every one of them collapsed by default — that is the five headings
      a day used to start with.
    */
    const sectionOf = (href: string) =>
      ADMIN_NAV_GROUPS.find((group) => group.items.some((item) => item.href === href))?.id;

    const sections = new Set(ADMIN_PINNED_ROUTES.map((href) => sectionOf(href)));
    expect(sections.size).toBeGreaterThanOrEqual(5);
    expect(sectionOf("/admin/agency-partners")).toBe("partners");
  });

  it("is taken out of its own section, so nothing is listed twice", () => {
    /*
      This is the bug the owner caught in the first pinned build: Dashboard in
      Daily AND in Overview, Customers in Daily AND in Customers, Open
      WhatsApp in Daily AND in WhatsApp — "1 hi data kai jagah dikhra".
    */
    const sections = navigableGroups().flatMap((group) => group.items.map((item) => item.href));
    for (const href of ADMIN_PINNED_ROUTES) {
      expect(sections, `${href} is drawn pinned AND inside its section`).not.toContain(href);
    }
  });

  it("pins screens that are really in the nav", () => {
    const real = new Set(flattenAdminNav().map((item) => item.href));
    for (const href of ADMIN_PINNED_ROUTES) {
      expect(real.has(href), `${href} is pinned but not in the nav`).toBe(true);
    }
  });
});

describe("how it is rendered", () => {
  it("sits above the groups, not somewhere in them", () => {
    expect(shell.indexOf("pinned.map")).toBeGreaterThan(0);
    expect(shell.indexOf("pinned.map")).toBeLessThan(shell.indexOf("groups.map"));
  });

  it("is the same NavItem as the grouped rows, not a second look for one screen", () => {
    /*
      A pinned screen that looked subtly different from the same screen in its
      group would read as a different screen. The row component was extracted
      rather than duplicated for exactly that reason.
    */
    expect(shell).toContain("function NavItem({");
    const pinnedBlock = shell.slice(shell.indexOf("pinned.map"), shell.indexOf("groups.map"));
    expect(pinnedBlock).toContain("<NavItem");
  });

  it("reaches the mobile drawer too, because it lives inside AdminNav", () => {
    // Both the sidebar and the drawer render <AdminNav>, so neither can drift.
    expect((shell.match(/<AdminNav/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it("keeps its label at the shell's 11px floor", () => {
    // The foundation files are held to 11px; 9px and 9.5px labels were the
    // hardest text in the panel to read and are already gone.
    const pinnedBlock = shell.slice(shell.indexOf("Daily") - 400, shell.indexOf("Daily") + 40);
    expect(pinnedBlock).not.toMatch(/text-\[(9|9\.5|10)px\]/);
  });
});
