/**
 * Guards on the template endpoints.
 *
 * These change the Meta business account, not just this app's database: a
 * delete removes the template for every language and blocks its name for
 * thirty days. So the properties worth pinning are that nobody unauthenticated
 * can reach them, and that a person is asked before a one-way door.
 */

import { describe, expect, it } from "vitest";

import { readCode } from "@/lib/testing/source";

const route = readCode("src/app/api/admin/whatsapp/templates/route.ts");
const manager = readCode("src/components/admin/whatsapp/template-manager.tsx");

describe("the endpoints", () => {
  it("check for an admin on every method, not only on the read", () => {
    for (const method of ["export async function GET", "export async function POST", "export async function DELETE"]) {
      const at = route.indexOf(method);
      expect(at, method).toBeGreaterThan(-1);
      // The guard is the first thing inside the handler.
      expect(route.slice(at, at + 220), method).toContain("requireAdmin()");
    }
  });

  it("writes who created or deleted a template to the log", () => {
    // A template that disappears needs an answer to "who did that", because it
    // cannot be put back under the same name for a month.
    expect(route).toMatch(/\[whatsapp-templates\] created[\s\S]{0,120}by: user\.id/);
    expect(route).toMatch(/\[whatsapp-templates\] deleted[\s\S]{0,120}by: user\.id/);
  });

  it("answers a refused draft differently from a Meta failure", () => {
    // 422 means the person can fix it in the form; 502 means Meta said no.
    expect(route).toContain("result.problems?.length ? 422 : 502");
  });
});

describe("the screen", () => {
  it("asks before deleting, and says the name is blocked for 30 days", () => {
    const confirmAt = manager.indexOf("window.confirm");
    expect(confirmAt).toBeGreaterThan(-1);
    expect(manager.slice(confirmAt, confirmAt + 400)).toContain("30 days");
    expect(manager.indexOf('method: "DELETE"')).toBeGreaterThan(confirmAt);
  });

  it("will not submit a draft the shared validator rejects", () => {
    // The same function the server runs, so the form cannot disagree with it.
    expect(manager).toContain("validateTemplateDraft");
    expect(manager).toMatch(/disabled=\{problems\.length > 0\}/);
  });
});
