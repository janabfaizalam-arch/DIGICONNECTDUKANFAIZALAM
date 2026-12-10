import { readdirSync, statSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

import {
  ADMIN_CHILD_ROUTES,
  ADMIN_NAV_GROUPS,
  ADMIN_PINNED_ROUTES,
  allAdminRoutes,
  flattenAdminNav,
  hiddenAdminScreens,
  navigableGroups,
  pinnedAdminItems,
  resolveAdminBreadcrumbs,
} from "@/lib/admin/nav";
import { readCode } from "@/lib/testing/source";

const root = process.cwd();

/** Every admin screen on disk, as the URL that renders it. */
function adminScreensOnDisk(): string[] {
  const found: string[] = [];

  const walk = (dir: string, url: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (!statSync(path).isDirectory()) {
        if (entry === "page.tsx") found.push(url || "/admin");
        continue;
      }
      // A dynamic segment is a detail view of its parent, never a nav target.
      if (entry.startsWith("[")) continue;
      walk(path, `${url}/${entry}`);
    }
    // The directory's own page.tsx.
    if (readdirSync(dir).includes("page.tsx") && !found.includes(url || "/admin")) {
      found.push(url || "/admin");
    }
  };

  walk(join(root, "src/app/admin"), "/admin");
  return [...new Set(found)];
}

/* ─────────────────────────────────────────────────────────────────────────
   Nothing is unreachable
   ───────────────────────────────────────────────────────────────────────── */

/**
 * Twenty-five admin screens had no link anywhere in the panel. The gallery,
 * the homepage slides, the social links, the branches console, the print desk
 * — all built, all working, all reachable only by typing the URL. This is the
 * test that stops it happening again.
 */
describe("every admin screen has a door", () => {
  it("places each screen in the nav or names it as a child route", () => {
    const known = new Set(allAdminRoutes());
    const orphans = adminScreensOnDisk().filter((route) => !known.has(route));

    expect(
      orphans,
      `These admin screens exist but nothing links to them. Put each in a group in ` +
        `src/lib/admin/nav.ts, or add it to ADMIN_CHILD_ROUTES with the screen it ` +
        `is opened from:\n  ${orphans.join("\n  ")}`,
    ).toEqual([]);
  });

  it("does not link to a screen that is not there", () => {
    const onDisk = new Set([...adminScreensOnDisk(), "/admin"]);
    const dangling = flattenAdminNav()
      .map((item) => item.href.split("#")[0])
      .filter((href) => !onDisk.has(href));

    expect(dangling, `nav links with no page: ${dangling.join(", ")}`).toEqual([]);
  });

  it("lists a route once, in one workspace", () => {
    const hrefs = flattenAdminNav().map((item) => item.href);
    expect(hrefs.length).toBe(new Set(hrefs).size);
  });

  it("gives every item a description somebody can act on", () => {
    for (const item of flattenAdminNav()) {
      expect(item.description.length, `${item.href} has no description`).toBeGreaterThan(15);
      // A description that just repeats the label teaches nothing.
      expect(item.description.toLowerCase()).not.toBe(item.label.toLowerCase());
    }
  });
});

/* ─────────────────────────────────────────────────────────────────────────
   Two workspaces
   ───────────────────────────────────────────────────────────────────────── */

/**
 * There were two workspaces here with a toggle between them — Customer, and
 * Partners & Staff — on the reasoning that running the shop should not mean
 * reading past commission rules. The owner's answer to that, once he had used
 * it: "customer aur dc partner alag alag hain, iska concept khatam karo."
 *
 * He is right about his own business. A DC partner's payout and the customer
 * who paid for that work are one transaction; the toggle made him pick a side
 * before navigating and charged him a click on every crossing. These tests
 * guard the removal, because the split is the kind of thing that grows back:
 * a nav split in two is always one `groups` array away.
 */
describe("the nav is one list", () => {
  it("keeps partner work and customer work in the same nav", () => {
    const all = ADMIN_NAV_GROUPS.flatMap((group) => group.items).map((item) => item.href);

    for (const href of [
      "/admin/agency-partners",
      "/admin/ap-payouts",
      "/admin/commission-rules",
      "/admin/branches",
      "/admin/customers",
      "/admin/applications",
      "/admin/services",
    ]) {
      expect(all, `${href} is not in the nav`).toContain(href);
    }
  });

  it("has no second list and nothing to switch between", () => {
    const nav = readCode("src/lib/admin/nav.ts");
    const shell = readCode("src/components/admin/admin-shell.tsx");

    // The exports that WERE the split. Each one coming back brings the two
    // lists back with it.
    for (const gone of ["ADMIN_WORKSPACES", "getAdminWorkspace", "workspaceForPath"]) {
      expect(nav, `${gone} is back in nav.ts`).not.toContain(gone);
      expect(shell, `${gone} is back in the shell`).not.toContain(gone);
    }
    expect(shell, "the workspace switcher is back in the sidebar").not.toContain("AdminWorkspaceSwitch");
  });

  it("adds nothing new — the partner screens were a move, not a build", () => {
    const partnerGroups = ["partners", "earnings"];
    const partner = ADMIN_NAV_GROUPS.filter((group) => partnerGroups.includes(group.id)).flatMap(
      (group) => group.items,
    );
    expect(partner.length).toBeGreaterThan(6);

    const onDisk = new Set(adminScreensOnDisk());
    for (const item of partner) {
      expect(onDisk.has(item.href), `${item.href} has no page — the partner side is a move only`).toBe(true);
    }
  });
});

/**
 * The pinned six are drawn above the sections. Leaving them in their own
 * groups as well is what put Dashboard, Customers and Open WhatsApp in the
 * sidebar twice — the owner's "1 hi data kai jagah dikhra".
 */
describe("nothing is listed twice", () => {
  it("takes the pinned six out of the sections that hold them", () => {
    const sections = navigableGroups().flatMap((group) => group.items.map((item) => item.href));
    for (const href of ADMIN_PINNED_ROUTES) {
      expect(sections, `${href} is drawn both pinned and inside its section`).not.toContain(href);
    }
  });

  it("draws every screen exactly once", () => {
    const drawn = [
      ...pinnedAdminItems().map((item) => item.href),
      ...navigableGroups().flatMap((group) => group.items.map((item) => item.href)),
    ];
    const seen = new Set<string>();
    for (const href of drawn) {
      expect(seen.has(href), `${href} is in the sidebar twice`).toBe(false);
      seen.add(href);
    }
  });

  it("drops a section the pinning empties instead of leaving a bare heading", () => {
    // Overview holds the Dashboard and nothing else, so once the Dashboard is
    // pinned there is nothing left under the heading.
    expect(ADMIN_NAV_GROUPS.find((group) => group.id === "overview")).toBeTruthy();
    expect(navigableGroups().find((group) => group.id === "overview")).toBeFalsy();
  });
});

/* ─────────────────────────────────────────────────────────────────────────
   The website is editable from here
   ───────────────────────────────────────────────────────────────────────── */

/**
 * The homepage slides, the notices, the offer strip, the gallery, the about
 * artwork and the social links were each a working screen with no link. They
 * are one group now, so "change something on the website" is one place.
 */
describe("everything a visitor sees is edited from one group", () => {
  it("gathers the site's content screens under Website", () => {
    const website = ADMIN_NAV_GROUPS.find((group) => group.id === "website");
    expect(website, "the Website group is gone").toBeTruthy();

    const hrefs = website!.items.map((item) => item.href);
    for (const href of [
      "/admin/homepage",
      "/admin/homepage-slides",
      "/admin/homepage-notices",
      "/admin/homepage-offer-strip",
      "/admin/homepage/content",
      "/admin/gallery",
      "/admin/about-page-images",
      "/admin/articles",
      "/admin/social-links",
    ]) {
      expect(hrefs, `${href} is not under Website`).toContain(href);
    }
  });
});

/* ─────────────────────────────────────────────────────────────────────────
   Only what this shop uses
   ───────────────────────────────────────────────────────────────────────── */

/**
 * The first pass placed every screen, which made the sidebar complete and
 * long: rows for work this business does not do, and a dashboard directory
 * that reprinted the sidebar underneath it. Complete is not the same as
 * useful.
 */
describe("the sidebar carries only what this shop works", () => {
  it("keeps the screens this business does not use out of it", () => {
    const sidebar = navigableGroups().flatMap((group) =>
      group.items.map((item) => item.href),
    );

    for (const href of [
      "/admin/documents",
      "/admin/leads/pipeline",
      "/admin/credit-reports",
      "/admin/services/csc-olympiad",
      "/admin/reports/dpr",
      "/admin/reports/itr",
      "/admin/settings/saas",
    ]) {
      expect(sidebar, `${href} is still in the sidebar`).not.toContain(href);
    }
  });

  it("writes down why each one is switched off", () => {
    const hidden = hiddenAdminScreens();
    expect(hidden.length).toBeGreaterThanOrEqual(7);
    for (const screen of hidden) {
      // A reason, not a shrug: the next reader has to know this was decided.
      expect(screen.reason.length, `${screen.href} gives no reason`).toBeGreaterThan(30);
    }
  });

  it("puts the agent catalogue with the partners who sell from it", () => {
    // Not under Services, where it reads as something the shop sells, but
    // under DC Partners, where it is the price list those partners work from.
    const group = ADMIN_NAV_GROUPS.find((entry) =>
      entry.items.some((item) => item.href === "/admin/agent-services"),
    );
    expect(group?.id, "the agent catalogue moved away from DC Partners").toBe("partners");
  });

  it("reaches a service's page content from that service, not from a list of its own", () => {
    const sidebar = navigableGroups().flatMap((group) =>
      group.items.map((item) => item.href),
    );
    for (const href of ["/admin/services/dpr", "/admin/services/itr"]) {
      expect(sidebar, `${href} is still its own sidebar row`).not.toContain(href);
      const child = ADMIN_CHILD_ROUTES.find((route) => route.href === href);
      expect(child, `${href} lost its parent`).toBeTruthy();
      expect(child!.reachedFrom).toContain("/admin/services");
    }
  });

  it("does not reprint the sidebar under the dashboard", () => {
    // The directory listed every screen in the panel — the same menu the
    // sidebar shows, on the same screen, twice.
    const dashboard = readCode("src/app/admin/page.tsx");
    expect(dashboard).not.toContain("AdminScreenDirectory");
  });
});

/* ─────────────────────────────────────────────────────────────────────────
   Breadcrumbs
   ───────────────────────────────────────────────────────────────────────── */

describe("the breadcrumb says where you are", () => {
  it("names the screen, with no workspace to name any more", () => {
    const crumbs = resolveAdminBreadcrumbs("/admin/ap-payouts").map((crumb) => crumb.label);
    expect(crumbs[0]).toBe("Admin");
    expect(crumbs).toContain("Partner Payouts");
    // There is no side to be on, so the crumb no longer claims there is one.
    expect(crumbs).not.toContain("Partners & Staff");
  });

  it("shows the list a detail page came from", () => {
    const crumbs = resolveAdminBreadcrumbs("/admin/customers/9fd2").map((crumb) => crumb.label);
    expect(crumbs).toContain("Customers");
    expect(crumbs[crumbs.length - 1]).toBe("9fd2");
  });

  it("stays two crumbs deep on the dashboard", () => {
    expect(resolveAdminBreadcrumbs("/admin").map((crumb) => crumb.label)).toEqual(["Admin", "Dashboard"]);
  });
});

/* ─────────────────────────────────────────────────────────────────────────
   The shell
   ───────────────────────────────────────────────────────────────────────── */

describe("the shell draws the one nav", () => {
  const shell = readCode("src/components/admin/admin-shell.tsx");

  it("draws it from the filtered list, so a half-built screen is never offered", () => {
    expect(shell).toContain("navigableGroups()");
    expect(shell).toContain("groups={groups}");
  });

  it("presses on the curve rather than fading on a generic ease", () => {
    /*
      "button animation like apple uiux". The press is a transform on Apple's
      own interface curve, and it is off for anyone who asked for less motion
      — a scale that cannot be switched off is a scale that makes somebody
      ill.
    */
    expect(shell).toContain("ease-ds-spring");
    expect(shell).toContain("active:scale-[0.978]");
    expect(shell).toContain("motion-reduce:active:scale-100");
  });

  it("names every child route's parent, so an omission is always deliberate", () => {
    for (const route of ADMIN_CHILD_ROUTES) {
      expect(route.reachedFrom.length, `${route.href} does not say where it is reached from`).toBeGreaterThan(4);
    }
  });
});
