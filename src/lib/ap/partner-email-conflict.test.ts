/**
 * Being a customer must not stop you becoming a DC Partner.
 *
 * A shopkeeper signs up as a customer first — on a phone the blue Login
 * button is the only one with a word on it — and then applies to be a
 * partner. Approval used to fail with "An account with this email already
 * exists", with nothing the admin could do about it from the panel. Every
 * pending application in the queue was stuck on exactly that.
 *
 * The check was also stricter than the database it guarded: both unique
 * indexes on `profiles` are scoped to `role = 'customer'`, so the schema has
 * always allowed one person to hold both.
 */

import { describe, expect, it } from "vitest";

import { findConflictingPartnerProfile } from "@/lib/ap/provision-partner";
import { readCode } from "@/lib/testing/source";

const customer = (over: Record<string, unknown> = {}) => ({
  role: "customer",
  username: null,
  agent_code: null,
  ...over,
});

const partner = (over: Record<string, unknown> = {}) => ({
  role: "agency_partner",
  username: "9876543210",
  agent_code: "CEO-DP-0042",
  ...over,
});

describe("a customer on the same email", () => {
  it("is not a conflict", () => {
    expect(findConflictingPartnerProfile([customer()], "9837626564")).toBeNull();
  });

  it("is still not a conflict when there are several of them", () => {
    expect(
      findConflictingPartnerProfile([customer(), customer(), customer()], "9837626564"),
    ).toBeNull();
  });

  it("is not a conflict whatever role spelling it carries", () => {
    // A legacy row with no role at all reads as a customer in the database's
    // own index predicate, `COALESCE(role, 'customer')`.
    for (const role of [null, undefined, "", "user", "CUSTOMER"]) {
      expect(findConflictingPartnerProfile([customer({ role })], "9837626564"), String(role)).toBeNull();
    }
  });
});

describe("a partner on the same email", () => {
  it("is a conflict when it is somebody else, and names their code", () => {
    const conflict = findConflictingPartnerProfile([partner()], "9837626564");
    expect(conflict).toEqual({ agentCode: "CEO-DP-0042" });
  });

  it("is not a conflict when it is this same partner being provisioned again", () => {
    // Re-approving an existing partner must not be refused by their own row.
    expect(findConflictingPartnerProfile([partner({ username: "9837626564" })], "9837626564")).toBeNull();
  });

  it("matches the same partner regardless of case or stray spaces", () => {
    expect(
      findConflictingPartnerProfile([partner({ username: " 9837626564 " })], "9837626564"),
    ).toBeNull();
  });

  it("survives a partner row with no code to report", () => {
    expect(findConflictingPartnerProfile([partner({ agent_code: null })], "9837626564")).toEqual({
      agentCode: "",
    });
  });

  it("is found even behind a pile of customers", () => {
    expect(
      findConflictingPartnerProfile([customer(), customer(), partner()], "9837626564"),
    ).toEqual({ agentCode: "CEO-DP-0042" });
  });
});

describe("nothing at all on the email", () => {
  it("is not a conflict", () => {
    expect(findConflictingPartnerProfile([], "9837626564")).toBeNull();
  });
});

describe("the provisioning path", () => {
  const source = readCode("src/lib/ap/provision-partner.ts");

  it("asks for the rows the decision needs, not just one", () => {
    // `.maybeSingle()` was part of the bug: with a customer and a partner on
    // one address it would have thrown rather than let the code choose.
    expect(source).toMatch(/from\("profiles"\)[\s\S]{0,200}\.eq\("email", contactEmail\)[\s\S]{0,80}\.limit\(/);
  });

  it("refuses only on a conflicting partner", () => {
    expect(source).toContain("findConflictingPartnerProfile(emailHolders ?? [], username)");
    expect(source).not.toContain('error: "An account with this email already exists."');
  });

  it("creates the partner's login at the internal address, never the contact one", () => {
    // This is why a shared contact email is harmless: the two accounts do not
    // share an auth identity.
    expect(source).toContain("createUser({\n    email: loginEmail,");
  });
});
