/**
 * Reward wallet money already promised to other open checkouts.
 *
 * `/api/create-order` takes the wallet share off the Razorpay amount at once,
 * but the wallet is only debited when that payment is verified. Two checkouts
 * opened side by side would otherwise both be priced against the full
 * balance, and the second payment would then fail the 50% check in
 * verify-payment after the customer had already paid. Pricing each new
 * checkout against the balance minus what open checkouts have promised keeps
 * every payment inside the cap when it settles.
 *
 * An open checkout is one of this customer's applications that is still
 * waiting for payment, was created recently, and carries a reward wallet
 * share (a DC Partner's own wallet hold is tracked separately). A checkout
 * the customer is replacing (same basket, tried again) does not count.
 */
export const OPEN_WALLET_HOLD_WINDOW_MS = 2 * 60 * 60 * 1000;

export type OpenWalletHoldRow = {
  id: string;
  wallet_redeemed_amount: number | string | null;
  created_at: string | null;
  payment_status?: string | null;
  metadata?: Record<string, unknown> | null;
};

export function sumOpenRewardWalletHolds(
  rows: OpenWalletHoldRow[],
  {
    excludeIds = [],
    now = Date.now(),
    windowMs = OPEN_WALLET_HOLD_WINDOW_MS,
  }: { excludeIds?: string[]; now?: number; windowMs?: number } = {},
) {
  const excluded = new Set(excludeIds);

  return rows.reduce((total, row) => {
    if (excluded.has(row.id)) return total;
    if (row.payment_status && row.payment_status !== "pending") return total;
    if (row.metadata && typeof row.metadata === "object" && "partner_wallet" in row.metadata) return total;

    const createdAt = row.created_at ? Date.parse(row.created_at) : Number.NaN;
    if (!Number.isFinite(createdAt) || now - createdAt > windowMs) return total;

    const amount = Number(row.wallet_redeemed_amount ?? 0);
    return amount > 0 ? total + amount : total;
  }, 0);
}

type HoldsQueryClient = {
  from: (table: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
};

export async function getOpenRewardWalletHolds(
  supabase: HoldsQueryClient,
  userId: string,
  excludeIds: string[] = [],
  now = Date.now(),
) {
  const since = new Date(now - OPEN_WALLET_HOLD_WINDOW_MS).toISOString();
  const { data, error } = await supabase
    .from("applications")
    .select("id, wallet_redeemed_amount, created_at, payment_status, metadata")
    .eq("user_id", userId)
    .eq("payment_status", "pending")
    .gt("wallet_redeemed_amount", 0)
    .gte("created_at", since)
    .limit(50);

  if (error) {
    // Fail closed: without the list we cannot tell what is promised, so the
    // checkout goes ahead without the wallet rather than risk a payment that
    // verify-payment would then refuse.
    console.error("[reward-wallet-holds] open holds lookup failed", { userId, error });
    return { ok: false as const, amount: 0 };
  }

  return {
    ok: true as const,
    amount: sumOpenRewardWalletHolds((data ?? []) as OpenWalletHoldRow[], { excludeIds, now }),
  };
}
