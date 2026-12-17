import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => null }));

import { customerSafeApplicationInput } from "@/lib/whatsapp/application-notify";

const base = {
  applicationId: "a1",
  recipientMobile: "9999999999",
  customerName: "Amina",
  serviceName: "Voter Card",
};

describe("customerSafeApplicationInput", () => {
  it("leaves direct customers alone", () => {
    const input = { ...base, eventType: "invoice_generated" as const, amount: 199, invoiceLink: "x" };
    expect(customerSafeApplicationInput(input, false)).toBe(input);
  });

  it("never sends a DC partner's customer the invoice or the partner rate", () => {
    const out = customerSafeApplicationInput(
      { ...base, eventType: "invoice_generated", amount: 90, invoiceNumber: "INV1", invoiceLink: "x" },
      true,
    );
    expect(out.eventType).toBe("application_submitted");
    expect(out.amount).toBeUndefined();
    expect(out.invoiceLink).toBeUndefined();
    expect(out.invoiceNumber).toBeUndefined();
  });

  it("drops the amount from payment messages", () => {
    const out = customerSafeApplicationInput({ ...base, eventType: "payment_success", amount: 90 }, true);
    expect(out.eventType).toBe("payment_success");
    expect(out.amount).toBeUndefined();
  });
});
