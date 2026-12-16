import { describe, expect, it } from "vitest";

import { buildApplicationTemplateParams } from "@/lib/whatsapp/templates";
import { createCustomerPassword } from "@/lib/whatsapp/journey-core";

describe("invoice message with a new account's login", () => {
  it("puts the login on one line, no newlines (Meta refuses them in params)", () => {
    const params = buildApplicationTemplateParams("invoice_generated", {
      customerName: "Amina",
      serviceName: "Voter Card",
      applicationNumber: "VC-1",
      amount: 199,
      invoiceNumber: "INV-1",
      invoiceLink: "https://www.rnos.in/i/x",
      loginMobile: "9876543210",
      loginPassword: "Dc@234567",
    });
    expect(params[3]).toContain("Login ID: 9876543210 · Password: Dc@234567");
    expect(params[3]).not.toMatch(/\n/);
  });

  it("leaves the login out when there is none", () => {
    const params = buildApplicationTemplateParams("invoice_generated", {
      customerName: "Amina",
      serviceName: "Voter Card",
      applicationNumber: "VC-1",
      amount: 199,
    });
    expect(params[3]).not.toContain("Password");
  });

  it("makes passwords Supabase accepts", () => {
    for (let i = 0; i < 20; i += 1) expect(createCustomerPassword()).toMatch(/^Dc@[2-9]{6}$/);
  });
});
