/**
 * Telling an applicant which detail is already registered.
 *
 * A real case: somebody had been approved as a DC Partner on one mobile
 * number, had never signed in, and came back to the signup form with a
 * *different* number and the same email. The screen told him his mobile number
 * was already a DC Partner — in red, under the mobile field. It was not: that
 * number was free and nowhere in the database. The email was the duplicate,
 * and nothing on the screen said so.
 *
 * Neither the applicant nor the admin reading the screen could work that out.
 * It took a database query to find.
 *
 * (Numbers and addresses below are invented. Real applicant details do not
 * belong in a repository.)
 */

import { describe, expect, it } from "vitest";

import { describeIdentityConflict } from "@/lib/partner-applications";

/** The account they already have. */
const EXISTING_MOBILE = "9000000001";
const EXISTING_EMAIL = "existing.partner@example.com";

/** The new number they are applying with. */
const NEW_MOBILE = "9000000002";

const partner = (over: Record<string, unknown> = {}) => ({
  mobile: EXISTING_MOBILE,
  email: EXISTING_EMAIL,
  partner_code: "DCD-AP-0091",
  ...over,
});

describe("nothing matches", () => {
  it("is not a conflict", () => {
    expect(describeIdentityConflict([], { mobile: NEW_MOBILE, email: "new@example.com" })).toBeNull();
  });

  it("is not a conflict when neither detail is the applicant's", () => {
    expect(describeIdentityConflict([partner()], { mobile: NEW_MOBILE, email: "new@example.com" })).toBeNull();
  });
});

describe("the email is the duplicate, not the number", () => {
  it("points at the email field, not the mobile", () => {
    // The exact case above: a free number, a taken email.
    const conflict = describeIdentityConflict([partner()], { mobile: NEW_MOBILE, email: EXISTING_EMAIL });

    expect(conflict?.field).toBe("email");
    expect(conflict?.error).toContain("email");
  });

  it("names the account they already have, so they can go and use it", () => {
    const conflict = describeIdentityConflict([partner()], { mobile: NEW_MOBILE, email: EXISTING_EMAIL });

    expect(conflict?.error).toContain("DCD-AP-0091");
    expect(conflict?.error).toContain("mobile number");
  });

  it("ignores case and stray spaces on the email", () => {
    const conflict = describeIdentityConflict([partner({ email: "  Existing.Partner@Example.com " })], {
      mobile: NEW_MOBILE,
      email: EXISTING_EMAIL,
    });
    expect(conflict?.field).toBe("email");
  });
});

describe("the number is the duplicate", () => {
  it("points at the mobile field and says to sign in", () => {
    const conflict = describeIdentityConflict([partner()], {
      mobile: EXISTING_MOBILE,
      email: "someone-else@example.com",
    });

    expect(conflict?.field).toBe("mobile");
    expect(conflict?.error).toContain("sign in");
    expect(conflict?.error).toContain("DCD-AP-0091");
  });

  it("wins over an email match, because the mobile is the login", () => {
    // Two different partners, one holding each detail. The mobile is the one
    // they can actually sign in with, so that is where they are sent.
    const conflict = describeIdentityConflict(
      [
        partner({ email: "other@example.com", partner_code: "DCD-AP-0001" }),
        partner({ mobile: "9000000009" }),
      ],
      { mobile: EXISTING_MOBILE, email: EXISTING_EMAIL },
    );

    expect(conflict?.field).toBe("mobile");
    expect(conflict?.error).toContain("DCD-AP-0001");
  });
});

describe("awkward rows", () => {
  it("survives a partner with no code to name", () => {
    const conflict = describeIdentityConflict([partner({ partner_code: null })], {
      mobile: EXISTING_MOBILE,
      email: null,
    });
    expect(conflict?.field).toBe("mobile");
    expect(conflict?.error).not.toContain("(");
  });

  it("does not match an applicant who gave no email against a partner row with none", () => {
    // Both empty must not read as equal, or every such applicant is refused.
    expect(describeIdentityConflict([partner({ email: null })], { mobile: NEW_MOBILE })).toBeNull();
    expect(describeIdentityConflict([partner({ email: "" })], { mobile: NEW_MOBILE, email: "" })).toBeNull();
  });
});
