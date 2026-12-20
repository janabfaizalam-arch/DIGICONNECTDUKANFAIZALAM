/**
 * Pure helpers for the admin Ads screen: the date range, and turning Meta's
 * Graph API replies into the few numbers the shop reads every day (spend,
 * people reached, WhatsApp chats started, cost per chat, money left).
 *
 * No network and no database here, so all of it is unit tested. The fetching
 * lives in `meta-ads-insights.ts`.
 */

export const AD_RANGES = ["today", "7d", "30d"] as const;
export type AdRange = (typeof AD_RANGES)[number];

export const AD_RANGE_LABELS: Record<AdRange, string> = {
  today: "Aaj",
  "7d": "7 din",
  "30d": "30 din",
};

export function parseAdRange(value: string | undefined | null): AdRange {
  return AD_RANGES.includes(value as AdRange) ? (value as AdRange) : "7d";
}

const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The range in India time, today included. `since`/`until` are calendar days
 * for Meta's `time_range`; `sinceIso` is the instant midnight IST began on
 * `since`, for our own tables.
 */
export function adRangeWindow(range: AdRange, now: Date = new Date()) {
  const days = range === "today" ? 1 : range === "7d" ? 7 : 30;
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  const istMidnightToday = Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate());
  const startIst = istMidnightToday - (days - 1) * DAY_MS;
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return {
    since: day(startIst),
    until: day(istMidnightToday),
    sinceIso: new Date(startIst - IST_OFFSET_MS).toISOString(),
    days,
  };
}

export const CHAT_ACTION = "onsite_conversion.messaging_conversation_started_7d";

type GraphAction = { action_type?: string; value?: string | number };

export type InsightsRow = {
  spend?: string | number;
  impressions?: string | number;
  reach?: string | number;
  actions?: GraphAction[];
};

export type AdTotals = {
  spend: number;
  impressions: number;
  reach: number;
  chats: number;
};

function num(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number.parseFloat(String(value ?? ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function parseInsights(rows: InsightsRow[] | undefined | null): AdTotals {
  const totals: AdTotals = { spend: 0, impressions: 0, reach: 0, chats: 0 };
  for (const row of rows ?? []) {
    totals.spend += num(row.spend);
    totals.impressions += num(row.impressions);
    totals.reach += num(row.reach);
    totals.chats += num(row.actions?.find((action) => action.action_type === CHAT_ACTION)?.value);
  }
  return totals;
}

export function costPer(spend: number, count: number): number | null {
  return count > 0 ? spend / count : null;
}

/**
 * A prepaid account reports its funds only as text, for example
 * "Available balance: ₹127.43 INR". Returns the rupee amount, or null when
 * the text holds no amount (a card-billed account, say).
 */
export function parsePrepaidBalance(displayString: string | undefined | null): number | null {
  if (!displayString) return null;
  // Only an amount marked as rupees: a card's "Visa *1234" is not money left.
  const text = displayString.replace(/,/g, "");
  const match = text.match(/(?:₹|Rs\.?|INR)\s*(\d+(?:\.\d+)?)/i) ?? text.match(/(\d+(?:\.\d+)?)\s*INR/i);
  return match ? Number.parseFloat(match[1]) : null;
}

/** Meta's `account_status` codes, in words. */
export function accountStatusLabel(status: number | undefined): { label: string; ok: boolean } {
  switch (status) {
    case 1:
      return { label: "Chalu", ok: true };
    case 2:
      return { label: "Band (disabled)", ok: false };
    case 3:
      return { label: "Bill baaki (unsettled)", ok: false };
    case 7:
      return { label: "Review mein", ok: false };
    case 9:
      return { label: "Grace period", ok: false };
    case 101:
      return { label: "Closed", ok: false };
    default:
      return { label: "Pata nahi", ok: false };
  }
}

/** Days the money left lasts at the running daily budgets; null when unknown. */
export function runwayDays(balance: number | null, dailyBudget: number): number | null {
  if (balance === null || dailyBudget <= 0) return null;
  return balance / dailyBudget;
}

export function sumTotals(list: AdTotals[]): AdTotals {
  return list.reduce(
    (acc, item) => ({
      spend: acc.spend + item.spend,
      impressions: acc.impressions + item.impressions,
      reach: acc.reach + item.reach,
      chats: acc.chats + item.chats,
    }),
    { spend: 0, impressions: 0, reach: 0, chats: 0 },
  );
}
