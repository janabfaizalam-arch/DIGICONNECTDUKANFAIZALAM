/**
 * WhatsApp as one screen, and the things that would quietly make it five again.
 *
 * It was five: the inbox, the broadcast composer, the template manager, the
 * health report, and the outbox filed under Communications — four corners of
 * the panel, each wrapped in the sidebar and breadcrumbs, none able to see the
 * others. Answering "did that message go" meant leaving the screen that sent
 * it.
 */

import { describe, expect, it } from "vitest";

import { ADMIN_CHILD_ROUTES, flattenAdminNav } from "@/lib/admin/nav";
import {
  DEFAULT_WHATSAPP_SECTION,
  isWhatsAppWorkspacePath,
  sectionFromParam,
  WHATSAPP_SECTIONS,
  WHATSAPP_WORKSPACE_PATH,
} from "@/lib/admin/whatsapp-workspace";
import { readCode } from "@/lib/testing/source";

const shell = readCode("src/components/admin/admin-shell.tsx");
const workspace = readCode("src/components/admin/whatsapp/workspace/whatsapp-workspace.tsx");
const page = readCode("src/app/admin/whatsapp/page.tsx");

describe("which paths own the viewport", () => {
  it("is the workspace itself", () => {
    expect(isWhatsAppWorkspacePath("/admin/whatsapp")).toBe(true);
    expect(isWhatsAppWorkspacePath("/admin/whatsapp/")).toBe(true);
    expect(isWhatsAppWorkspacePath("/admin/whatsapp?section=outbox")).toBe(true);
  });

  it("is not its children, which are ordinary panel screens", () => {
    // They redirect into the workspace, and a redirect rendered without the
    // panel's chrome would flash a blank full-screen page on the way.
    expect(isWhatsAppWorkspacePath("/admin/whatsapp/templates")).toBe(false);
    expect(isWhatsAppWorkspacePath("/admin/whatsapp-inbox")).toBe(false);
    expect(isWhatsAppWorkspacePath("/admin")).toBe(false);
  });
});

describe("the section a URL asks for", () => {
  it("falls back to chats rather than rendering nothing", () => {
    expect(sectionFromParam(undefined)).toBe(DEFAULT_WHATSAPP_SECTION);
    expect(sectionFromParam("nonsense")).toBe(DEFAULT_WHATSAPP_SECTION);
    expect(sectionFromParam(null)).toBe("chats");
  });

  it("honours a real section, so the redirects land where they say", () => {
    expect(sectionFromParam("broadcast")).toBe("broadcast");
    expect(sectionFromParam("templates")).toBe("templates");
  });
});

describe("the panel stands aside for it", () => {
  it("renders the workspace without the sidebar and header", () => {
    expect(shell).toContain("isWhatsAppWorkspacePath(pathname)");
    expect(shell).toMatch(/if \(isFullScreen\) return <>\{children\}<\/>;/);
  });

  it("puts a door to it in the header, on every screen", () => {
    expect(shell).toContain("WHATSAPP_WORKSPACE_PATH");
    expect(shell).toContain("Open WhatsApp");
  });

  it("points the unread badge at the workspace, not the screen it replaced", () => {
    expect(shell).toContain("item.href === WHATSAPP_WORKSPACE_PATH");
    expect(shell).not.toContain('"/admin/whatsapp-inbox"');
  });
});

describe("one door, not five", () => {
  const nav = flattenAdminNav().map((item) => item.href);

  it("leaves exactly one WhatsApp entry in the sidebar", () => {
    const whatsappEntries = nav.filter((href) => href === WHATSAPP_WORKSPACE_PATH || href.includes("whatsapp"));
    expect(whatsappEntries).toEqual([WHATSAPP_WORKSPACE_PATH]);
  });

  it("keeps the screens it replaced reachable, and says from where", () => {
    // Deleting them from the nav without recording a parent is how this panel
    // ended up with screens nobody could find.
    for (const href of [
      "/admin/whatsapp-inbox",
      "/admin/whatsapp/broadcast",
      "/admin/whatsapp/templates",
      "/admin/communications",
    ]) {
      const child = ADMIN_CHILD_ROUTES.find((route) => route.href === href);
      expect(child, `${href} vanished instead of being declared a child`).toBeTruthy();
      expect(child!.reachedFrom).toContain("/admin/whatsapp");
    }
  });
});

describe("the workspace itself", () => {
  it("has a pane for every section the rail offers", () => {
    for (const section of WHATSAPP_SECTIONS) {
      expect(workspace, `no pane for ${section.id}`).toContain(`"${section.id}"`);
    }
  });

  it("keeps chats mounted while another section is showing", () => {
    /*
      Unmounting it would drop the realtime channel and the unread counts, and
      an inbox that reloads every time you glance at the outbox is an inbox
      that misses a message while it is reloading. So chats is hidden with a
      class, and the others are mounted and unmounted.
    */
    expect(workspace).toContain('section === "chats" ? "flex flex-col" : "hidden"');
    expect(workspace).toMatch(/section === "outbox" \? <OutboxPanel \/> : null/);
  });

  it("reads the templates once and hands them to both panes", () => {
    // Two reads would be two answers to "what has Meta approved".
    expect(page.match(/listAllTemplates\(/g) ?? []).toHaveLength(1);
    expect(page).toContain("approvedTemplates={approved}");
    expect(page).toContain("allTemplates={listed.ok ? listed.templates : []}");
  });

  it("mounts the inbox in its embedded form, not the standalone one", () => {
    expect(workspace).toContain('variant="workspace"');
  });
});
