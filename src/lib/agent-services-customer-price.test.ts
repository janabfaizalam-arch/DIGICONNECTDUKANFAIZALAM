import { describe, expect, it } from "vitest";

import { customerPricedService } from "@/lib/agent-services";
import { readCode } from "@/lib/testing/source";

/*
  agent_services.customer_fee is the DC Partner rate. Customers were shown and
  charged it until public_price existed; these keep that from coming back.
*/
describe("customer pricing", () => {
  const base = { customer_fee: 90, public_price: 199 as number | null, is_active: true };

  it("charges the customer price, not the partner rate", () => {
    expect(customerPricedService(base)?.customer_fee).toBe(199);
  });

  it("hides services with no customer price or that are switched off", () => {
    expect(customerPricedService({ ...base, public_price: null })).toBeNull();
    expect(customerPricedService({ ...base, is_active: false })).toBeNull();
    expect(customerPricedService(null)).toBeNull();
  });

  it("every customer-facing reader goes through it", () => {
    for (const file of [
      "src/components/apply/use-apply-flow.ts",
      "src/app/api/applications/route.ts",
      "src/app/api/create-order/route.ts",
      "src/app/api/featured-services/route.ts",
      "src/app/featured-services/page.tsx",
    ]) {
      expect(readCode(file), file).toContain("customerPricedService(");
    }
    expect(readCode("src/app/api/create-order/route.ts")).toContain("isPartnerFlow ? found : customerPricedService(found)");
  });
});
