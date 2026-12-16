import { describe, expect, it } from "vitest";

import { orderMatchesBasket, planApplyWallet } from "@/lib/apply/wallet-checkout";
import { readCode } from "@/lib/testing/source";

describe("planApplyWallet", () => {
  it("uses 50% of the fee when the wallet holds plenty", () => {
    // ₹500 signup bonus, ₹199 service: half the fee, ₹99.
    expect(planApplyWallet({ cartTotal: 199, walletBalance: 500, useWallet: true })).toEqual({
      usable: 99,
      walletUse: 99,
      payable: 100,
    });
  });

  it("uses 50% of the wallet when that is the lower figure", () => {
    expect(planApplyWallet({ cartTotal: 1000, walletBalance: 300, useWallet: true })).toEqual({
      usable: 150,
      walletUse: 150,
      payable: 850,
    });
  });

  it("uses nothing when the customer switches it off", () => {
    expect(planApplyWallet({ cartTotal: 199, walletBalance: 500, useWallet: false })).toEqual({
      usable: 99,
      walletUse: 0,
      payable: 199,
    });
  });

  it("uses nothing for an empty wallet or a guest", () => {
    expect(planApplyWallet({ cartTotal: 199, walletBalance: 0, useWallet: true }).walletUse).toBe(0);
    expect(planApplyWallet({ cartTotal: 199, walletBalance: Number.NaN, useWallet: true }).walletUse).toBe(0);
  });

  it("never lets the wallet pay more than half", () => {
    for (const [total, balance] of [[1, 1000], [99, 1000], [100, 1000], [3001, 2], [5000, 5000]]) {
      const plan = planApplyWallet({ cartTotal: total, walletBalance: balance, useWallet: true });
      expect(plan.walletUse).toBeLessThanOrEqual(Math.floor(total / 2));
      expect(plan.walletUse).toBeLessThanOrEqual(Math.floor(balance / 2));
      expect(plan.payable).toBe(total - plan.walletUse);
    }
  });
});

describe("orderMatchesBasket", () => {
  it("accepts an order that charges the basket less the server's wallet share", () => {
    expect(orderMatchesBasket({ cartTotal: 199, servicePrice: 199, walletUsed: 99, amountPaise: 10000 })).toBe(true);
    expect(orderMatchesBasket({ cartTotal: 199, servicePrice: 199, walletUsed: 0, amountPaise: 19900 })).toBe(true);
  });

  it("accepts a smaller wallet share than shown, as long as Razorpay charges the rest", () => {
    expect(orderMatchesBasket({ cartTotal: 199, servicePrice: 199, walletUsed: 40, amountPaise: 15900 })).toBe(true);
  });

  it("refuses a different price, a wrong charge, or a wallet share above half", () => {
    expect(orderMatchesBasket({ cartTotal: 199, servicePrice: 249, walletUsed: 0, amountPaise: 24900 })).toBe(false);
    expect(orderMatchesBasket({ cartTotal: 199, servicePrice: 199, walletUsed: 99, amountPaise: 19900 })).toBe(false);
    expect(orderMatchesBasket({ cartTotal: 199, servicePrice: 199, walletUsed: 150, amountPaise: 4900 })).toBe(false);
    expect(orderMatchesBasket({ cartTotal: 199, servicePrice: 199, walletUsed: -10, amountPaise: 20900 })).toBe(false);
  });
});

describe("the apply page offers the wallet", () => {
  const hook = readCode("src/components/apply/use-apply-flow.ts");
  const payment = readCode("src/components/apply/step-payment.tsx");

  it("sends the wallet share with the order instead of always ₹0", () => {
    expect(hook).toMatch(/walletUseAmount: walletPlan\.walletUse/);
    expect(hook).toMatch(/replacesApplicationIds: pendingApplicationIdsRef\.current/);
  });

  it("shows the wallet line and a way to switch it off", () => {
    expect(payment).toContain("From DigiWallet");
    expect(payment).toMatch(/setUseWalletBalance\(event\.target\.checked\)/);
    expect(payment).toMatch(/formatINR\(payableTotal\)/);
  });
});

describe("create-order prices the wallet against what is not already promised", () => {
  const route = readCode("src/app/api/create-order/route.ts");

  it("subtracts open checkouts' wallet shares from the balance", () => {
    expect(route).toMatch(/getOpenRewardWalletHolds\(supabase, user\.id, replacedIds\)/);
    expect(route).toMatch(/walletBalance: walletBalanceForOrder/);
  });
});
