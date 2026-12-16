import { describe, expect, it } from "vitest";

import {
  OPEN_WALLET_HOLD_WINDOW_MS,
  getOpenRewardWalletHolds,
  sumOpenRewardWalletHolds,
} from "@/lib/payments/reward-wallet-holds";
import { calculateWalletRedeemBreakdown } from "@/lib/reward-rules";

const NOW = Date.parse("2026-12-16T08:00:00Z");
const minutesAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

describe("sumOpenRewardWalletHolds", () => {
  it("adds up recent unpaid checkouts with a wallet share", () => {
    expect(
      sumOpenRewardWalletHolds(
        [
          { id: "a", wallet_redeemed_amount: 99, created_at: minutesAgo(5), payment_status: "pending" },
          { id: "b", wallet_redeemed_amount: "50.00", created_at: minutesAgo(30), payment_status: "pending" },
        ],
        { now: NOW },
      ),
    ).toBe(149);
  });

  it("leaves out replaced, paid, old, partner-wallet and zero rows", () => {
    expect(
      sumOpenRewardWalletHolds(
        [
          { id: "replaced", wallet_redeemed_amount: 99, created_at: minutesAgo(5), payment_status: "pending" },
          { id: "paid", wallet_redeemed_amount: 99, created_at: minutesAgo(5), payment_status: "verified" },
          { id: "old", wallet_redeemed_amount: 99, created_at: new Date(NOW - OPEN_WALLET_HOLD_WINDOW_MS - 1).toISOString(), payment_status: "pending" },
          { id: "partner", wallet_redeemed_amount: 99, created_at: minutesAgo(5), payment_status: "pending", metadata: { partner_wallet: { amount: 99 } } },
          { id: "zero", wallet_redeemed_amount: 0, created_at: minutesAgo(5), payment_status: "pending" },
          { id: "no-date", wallet_redeemed_amount: 99, created_at: null, payment_status: "pending" },
        ],
        { now: NOW, excludeIds: ["replaced"] },
      ),
    ).toBe(0);
  });

  /*
    The case the holds exist for. A ₹120 wallet and two ₹199 checkouts opened
    side by side: priced against what is left, the second still fits the 50%
    cap after the first one's debit, so verify-payment accepts it.
  */
  it("keeps a second open checkout inside the cap once the first is debited", () => {
    const balance = 120;
    const first = calculateWalletRedeemBreakdown({ serviceAmount: 199, walletBalance: balance, requestedRedeem: 99 });
    const holds = sumOpenRewardWalletHolds(
      [{ id: "first", wallet_redeemed_amount: first.walletRedeem, created_at: minutesAgo(1), payment_status: "pending" }],
      { now: NOW },
    );
    const second = calculateWalletRedeemBreakdown({ serviceAmount: 199, walletBalance: balance - holds, requestedRedeem: 99 });

    const afterFirstDebit = balance - first.walletRedeem;
    const checkAtVerify = calculateWalletRedeemBreakdown({ serviceAmount: 199, walletBalance: afterFirstDebit, requestedRedeem: second.walletRedeem });
    expect(second.walletRedeem).toBeLessThanOrEqual(checkAtVerify.maxRedeem);
    expect(first.walletRedeem + second.walletRedeem).toBeLessThanOrEqual(balance);

    // Without the hold the second would have been priced at ₹60 and refused.
    const unguarded = calculateWalletRedeemBreakdown({ serviceAmount: 199, walletBalance: balance, requestedRedeem: 99 });
    expect(unguarded.walletRedeem).toBeGreaterThan(checkAtVerify.maxRedeem);
  });
});

function fakeClient(result: { data: unknown; error: unknown }) {
  const calls: Array<[string, ...unknown[]]> = [];
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "eq", "gt", "gte"]) {
    builder[method] = (...args: unknown[]) => {
      calls.push([method, ...args]);
      return builder;
    };
  }
  builder.limit = async (...args: unknown[]) => {
    calls.push(["limit", ...args]);
    return result;
  };
  return {
    calls,
    client: {
      from: (table: string) => {
        calls.push(["from", table]);
        return builder;
      },
    },
  };
}

describe("getOpenRewardWalletHolds", () => {
  it("reads only this customer's unpaid wallet checkouts", async () => {
    const { client, calls } = fakeClient({
      data: [{ id: "a", wallet_redeemed_amount: 40, created_at: minutesAgo(3), payment_status: "pending" }],
      error: null,
    });
    await expect(getOpenRewardWalletHolds(client, "user-1", [], NOW)).resolves.toEqual({ ok: true, amount: 40 });
    expect(calls).toContainEqual(["from", "applications"]);
    expect(calls).toContainEqual(["eq", "user_id", "user-1"]);
    expect(calls).toContainEqual(["eq", "payment_status", "pending"]);
  });

  it("reports a failed lookup so the order goes ahead without the wallet", async () => {
    const { client } = fakeClient({ data: null, error: { message: "boom" } });
    await expect(getOpenRewardWalletHolds(client, "user-1", [], NOW)).resolves.toEqual({ ok: false, amount: 0 });
  });
});
