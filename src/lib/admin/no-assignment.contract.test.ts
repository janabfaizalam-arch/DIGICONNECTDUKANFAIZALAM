/**
 * Nobody is assigned anything, because there is nobody to assign it to.
 *
 * The owner's words: "sara kaam mein hi karta hoon, staff aur assign wala
 * system hatao." Measured against production on 17 December 2026, he is
 * describing the data rather than a preference:
 *
 *     profiles           1 admin · 110 agency_partner · 2 agent · 538 customer
 *     leads              143 unassigned, 1 assigned
 *     whatsapp chats      86 unassigned, 1 assigned
 *
 * PR #247 had already removed assignment from applications. What was left
 * was three more surfaces that still asked who should do the work: the
 * WhatsApp inbox ("Assigned to me", an "Assigned Staff" dropdown), the leads
 * workspace (an "Unassigned" tile that matched 143 of 144 leads, an owner
 * filter and a Reassign panel), and the per-task "Assignee" line inside an
 * application's CRM, whose default tasks carried two hardcoded staff names.
 *
 * ──────────────────────────────────────────────────────────────────────────
 * WHAT IS *NOT* REMOVED, AND MUST NOT BE
 *
 * "Agent" means two different things in this codebase and only one of them
 * is staff:
 *
 *   - WHO IS WORKING ON IT   → assignment. Gone.
 *   - WHICH DC PARTNER IT CAME FROM → attribution. This is the business:
 *     110 partners, and it drives commissions and payouts.
 *
 * `agent_id` carries the second meaning on an application, so these tests
 * check for assignment UI by name and deliberately do not ban the word
 * "agent". The database columns are left in place too — nothing here drops
 * data, exactly as #247 left `application_assignment_history` standing.
 */

import { describe, expect, it } from "vitest";

import { readCode } from "@/lib/testing/source";

const inboxList = readCode("src/components/admin/whatsapp-inbox/inbox-conversation-list.tsx");
const inboxDrawer = readCode("src/components/admin/whatsapp-inbox/inbox-customer-drawer.tsx");
const inboxClient = readCode("src/components/admin/whatsapp-inbox/admin-whatsapp-inbox-client.tsx");
const leads = readCode("src/components/admin/lead-operations-workspace.tsx");
const crm = readCode("src/components/admin/admin-operations-crm.tsx");

describe("the WhatsApp inbox does not ask who should answer", () => {
  it("has no 'Assigned to me' filter", () => {
    expect(inboxList).not.toContain("Assigned to me");
    expect(inboxList).not.toContain('id: "mine"');
  });

  it("has no staff dropdown in the drawer", () => {
    for (const gone of ["Assigned Staff", "Active Staff Members", "Assigned to Me", "assignees"]) {
      expect(inboxDrawer, `"${gone}" is back in the drawer`).not.toContain(gone);
    }
  });

  it("does not fetch an assignee list that no longer exists", () => {
    // The route was deleted. A component still asking for it would fail
    // silently on every open of the drawer.
    expect(inboxDrawer).not.toContain("/api/admin/whatsapp-inbox/assignees");
  });

  it("no longer writes an assignee from the client", () => {
    expect(inboxClient).not.toContain("handleAssign");
    expect(inboxClient).not.toContain("onAssign");
  });
});

describe("leads have no owner to be filtered by", () => {
  it("has no Unassigned tile, owner filter or Reassign panel", () => {
    for (const gone of ["Reassignment failed.", "Lead reassigned.", "Save assignee", "All owners"]) {
      expect(leads, `"${gone}" is back`).not.toContain(gone);
    }
  });

  it("does not offer a filter that matched 143 of 144 leads", () => {
    expect(leads).not.toContain('>Unassigned<');
    expect(leads).not.toContain('<option value="unassigned">');
    expect(leads).not.toContain('<option value="me">');
  });

  it("no longer fetches the assignee list or shows assignment history", () => {
    expect(leads).not.toContain("/api/admin/crm/leads/canonical/assignees");
    expect(leads).not.toContain("assignment_reason");
  });
});

describe("a task inside an application has no owner", () => {
  it("does not print an assignee under each task", () => {
    // Checked as code rather than as a word: the comment that explains the
    // removal naturally names the field it removed.
    expect(crm).not.toContain("Assignee: {task.assignedTo}");
    expect(crm).not.toMatch(/^\s*assignedTo[?]?:/m);
    expect(crm).not.toContain("task.assignedTo");
  });

  it("does not seed real applications with made-up staff names", () => {
    /*
      The default checklist shipped with "Faizal Alam" and "Amit Kumar" on it,
      and those four tasks are what every application with nothing saved yet
      displays. One of those names belongs to nobody at this shop.
    */
    expect(crm).not.toContain("Amit Kumar");
  });
});

describe("what assignment meant is not confused with what pays the bills", () => {
  it("leaves DC Partner attribution alone", () => {
    /*
      The guard on the guard. A sweep that removed "agent" everywhere would
      take the partner each application came from with it, and commissions
      and payouts are computed from exactly that. 110 partners depend on it.
    */
    const crmLib = readCode("src/lib/admin-crm.ts");
    expect(crmLib, "partner attribution was removed with the assignment").toContain("agent_id");
  });
});
