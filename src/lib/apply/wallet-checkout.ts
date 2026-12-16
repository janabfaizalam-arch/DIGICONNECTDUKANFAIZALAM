import { calculateMaxWalletRedeem } from "@/lib/reward-rules";

/**
 * The wallet share of an apply-page checkout, as the customer sees it.
 *
 * Only a preview: the server works the real figure out again from the
 * wallet balance it reads itself (`/api/create-order`), and the amount the
 * customer pays at Razorpay is the server's. The rule is the same on both
 * sides: up to 50% of the service amount and 50% of the wallet balance,
 * whichever is lower.
 */
export function planApplyWallet({
  cartTotal,
  walletBalance,
  useWallet,
}: {
  cartTotal: number;
  walletBalance: number;
  useWallet: boolean;
}) {
  const total = Math.max(0, Math.round(Number(cartTotal) || 0));
  const usable = calculateMaxWalletRedeem(total, Number(walletBalance) || 0);
  const walletUse = useWallet ? usable : 0;

  return {
    usable,
    walletUse,
    payable: Math.max(0, total - walletUse),
  };
}

/**
 * Checks the order the server created against the basket on screen.
 *
 * The server decides the wallet share, so the check is that the service
 * price is the basket, the wallet share stays inside the 50% cap, and
 * Razorpay is charging exactly the rest.
 */
export function orderMatchesBasket({
  cartTotal,
  servicePrice,
  walletUsed,
  amountPaise,
}: {
  cartTotal: number;
  servicePrice: number;
  walletUsed: number;
  amountPaise: number;
}) {
  const total = Number(cartTotal);
  const price = Number(servicePrice);
  const wallet = Number(walletUsed ?? 0);
  const paise = Number(amountPaise);

  if (![total, price, wallet, paise].every(Number.isFinite)) return false;
  if (price !== total) return false;
  if (wallet < 0 || wallet > Math.floor(total / 2)) return false;

  return Math.round((price - wallet) * 100) === Math.round(paise);
}
