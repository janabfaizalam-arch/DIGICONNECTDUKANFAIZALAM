/**
 * Finding a screen by what you would call it.
 *
 * The case that produced this: the button that puts every DC Partner back on
 * the default password lives on /admin/agency-partners, labelled "Number wale
 * login par laayein", under a section called "DC Partners". Somebody looking
 * for it typed password, then reset, then credentials. The search answered
 * with records, because no screen was indexed and no label contains any of
 * those words.
 *
 * So the tests that matter here are not "does it match a substring" — they are
 * the actual queries that failed.
 */

import { describe, expect, it } from "vitest";

import { flattenAdminNav } from "./nav";
import { searchScreens } from "./screen-search";
import { readCode } from "@/lib/testing/source";

const labelsFor = (query: string) => searchScreens(query).map((hit) => hit.label);
const hrefsFor = (query: string) => searchScreens(query).map((hit) => hit.href);

describe("the queries that found nothing before", () => {
  it.each(["password", "reset", "credentials", "username", "login", "dc@123"])(
    "%s finds DC Partners, where the reset button is",
    (query) => {
      expect(hrefsFor(query)).toContain("/admin/agency-partners");
    },
  );

  it("ranks it first, not merely somewhere in the list", () => {
    // Buried at position five is the same as absent when the dropdown shows
    // six and the records below it are louder.
    expect(labelsFor("password")[0]).toBe("DC Partners");
  });

  it("finds the Excel export, which is a button on that page and not a screen", () => {
    expect(hrefsFor("excel")).toContain("/admin/agency-partners");
  });
});

describe("words people actually use", () => {
  it.each([
    ["refund", "/admin/payments"],
    ["paisa", "/admin/ap-payouts"],
    ["otp", "/admin/diagnostics/otp"],
    ["bill", "/admin/offline-invoices"],
    ["naya customer", "/admin/customers"],
    ["withdrawal", "/admin/ap-payouts"],
  ])("%s → %s", (query, href) => {
    expect(hrefsFor(query)).toContain(href);
  });

  it("prefers the screen that does the work over the one that reports on it", () => {
    // "dpr" is a prefix of "DPR Analytics" but an exact alias of Project
    // Reports, which is where a DPR is actually made.
    expect(labelsFor("dpr")[0]).toBe("DPR");
  });

  it("sends whatsapp to the workspace, the screen used every day", () => {
    // It said "Inbox" when the inbox was its own screen. The inbox is the
    // workspace's first pane now, so this one door is where chats, broadcast,
    // outbox and templates all are.
    expect(labelsFor("whatsapp")[0]).toBe("Open WhatsApp");
  });

  it("sends broadcast and outbox to the same door", () => {
    expect(labelsFor("broadcast")[0]).toBe("Open WhatsApp");
    expect(labelsFor("outbox")[0]).toBe("Open WhatsApp");
  });
});

describe("how it narrows", () => {
  it("requires every word to match, so typing more finds less", () => {
    const one = searchScreens("partner").length;
    const two = searchScreens("partner payouts").length;
    expect(two).toBeLessThanOrEqual(one);
    expect(labelsFor("partner payouts")[0]).toBe("Partner Payouts");
  });

  it("returns nothing for nonsense rather than a weak guess", () => {
    expect(searchScreens("xyzzy")).toEqual([]);
    expect(searchScreens("")).toEqual([]);
    expect(searchScreens("   ")).toEqual([]);
  });

  it("ignores case and stray spacing", () => {
    expect(labelsFor("  PaSSworD ")[0]).toBe("DC Partners");
  });

  it("caps the list, so screens never crowd out the records below them", () => {
    expect(searchScreens("a", 6).length).toBeLessThanOrEqual(6);
  });
});

describe("the index stays honest", () => {
  it("covers every screen in the nav", () => {
    const indexed = new Set(flattenAdminNav().map((item) => item.href));
    // Each screen must be reachable by its own label.
    for (const item of flattenAdminNav()) {
      expect(hrefsFor(item.label), item.label).toContain(item.href);
    }
    expect(indexed.size).toBeGreaterThan(50);
  });

  it("has no alias pointing at a route that does not exist", () => {
    /*
      An alias for a deleted screen fails silently: the word simply stops
      finding anything, and nobody knows the mapping was ever there. This
      reads the alias table out of the source and checks each key against the
      nav.
    */
    const source = readCode("src/lib/admin/screen-search.ts");
    const table = source.slice(source.indexOf("const ALIASES"), source.indexOf("function normalise"));
    const keys = [...table.matchAll(/"(\/admin[^"]*)":/g)].map((m) => m[1]);
    const real = new Set(flattenAdminNav().map((item) => item.href));

    expect(keys.length).toBeGreaterThan(10);
    for (const key of keys) {
      expect(real.has(key), `${key} is aliased but not in the nav`).toBe(true);
    }
  });
});

describe("how it is wired into the search box", () => {
  const search = readCode("src/components/admin/admin-global-search.tsx");

  it("resolves screens in the browser, so they show before the records arrive", () => {
    expect(search).toContain("searchScreens");
    expect(search).toMatch(/useMemo\(/);
  });

  it("lists screens above the record groups, under their own heading", () => {
    // `includes("Screens")` would be tautological — `searchScreens` contains
    // it. This looks for the heading as rendered text.
    expect(search).toMatch(/>\s*Screens\s*</);
    expect(search.indexOf("screens.map")).toBeLessThan(search.indexOf("groups.map"));
  });

  it("counts screens towards the empty state", () => {
    // Otherwise a query that matches only a screen renders "No matches" above
    // the screen it just found.
    expect(search).toContain("records + screens.length");
  });

  it("opens on Ctrl/Cmd+K", () => {
    expect(search).toMatch(/metaKey \|\| event\.ctrlKey/);
    expect(search).toMatch(/=== "k"/);
  });

  it("does not use border utilities, which an unlayered reset kills", () => {
    /*
      globals.css carries an unlayered `* { border-color: var(--border) }`.
      Unlayered declarations outrank anything in @layer utilities, so every
      Tailwind border-colour class on this surface is dead — `border-slate-200`
      was, before this file was migrated. `ring` is a shadow and unaffected.
    */
    expect(search).not.toMatch(/\bborder-ds-[a-z-]+/);
    expect(search).toContain("ring-ds-border");
  });
});
