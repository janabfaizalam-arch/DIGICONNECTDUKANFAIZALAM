import "server-only";

import {
  accountStatusLabel,
  parseInsights,
  parsePrepaidBalance,
  type AdTotals,
  type InsightsRow,
} from "@/lib/marketing/ads-summary";

/**
 * Reads the shop's Meta ad accounts for the admin Ads screen.
 *
 * Read-only: it asks for numbers and never changes an ad. It needs a token
 * with the `ads_read` permission in META_ADS_READ_TOKEN (a System User token
 * from Business Settings). Without it the screen says how to add one.
 *
 * Each account is read on its own, so one account the token cannot see does
 * not hide the others. Never throws.
 */

const DEFAULT_GRAPH_VERSION = "v23.0";
const TIMEOUT_MS = 8000;

/** The shop's ad accounts, used when META_ADS_ACCOUNT_IDS is not set. */
export const DEFAULT_AD_ACCOUNT_IDS = ["1891438324825815", "1681028439800880", "1115169471477495"];

type Env = Record<string, string | undefined>;

export function metaAdsConfig(env: Env = process.env) {
  const accessToken = (env.META_ADS_READ_TOKEN || "").trim();
  if (!accessToken) return null;
  const ids = (env.META_ADS_ACCOUNT_IDS || "")
    .split(/[\s,]+/)
    .map((id) => id.trim().replace(/^act_/, ""))
    .filter((id) => /^\d{6,20}$/.test(id));
  const version = (env.META_ADS_API_VERSION?.trim() || env.META_CAPI_API_VERSION?.trim() || DEFAULT_GRAPH_VERSION).replace(
    /^v?/,
    "v",
  );
  return { accessToken, accountIds: ids.length ? ids : DEFAULT_AD_ACCOUNT_IDS, version };
}

export type CampaignRow = {
  id: string;
  name: string;
  /** Running daily budget in rupees: the campaign's own, or its live ad sets' together. */
  dailyBudget: number;
  totals: AdTotals;
};

export type AdAccountReport =
  | {
      ok: true;
      id: string;
      name: string;
      status: { label: string; ok: boolean };
      /** Prepaid funds left in rupees; null when Meta gives no amount. */
      balance: number | null;
      fundingText: string | null;
      dailyBudget: number;
      totals: AdTotals;
      campaigns: CampaignRow[];
    }
  | { ok: false; id: string; error: string };

type GraphError = { error?: { message?: string; code?: number } };

async function graphGet<T>(path: string, params: Record<string, string>, config: { accessToken: string; version: string }) {
  const url = new URL(`https://graph.facebook.com/${config.version}/${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${config.accessToken}` },
      signal: controller.signal,
      cache: "no-store",
    });
    const body = (await response.json().catch(() => ({}))) as T & GraphError;
    if (!response.ok || body.error) {
      const code = body.error?.code;
      const hint =
        code === 190
          ? "Token galat hai ya expire ho gaya. Naya token banao."
          : code === 200 || code === 10
            ? "Is token ko ye ad account dekhne ki permission nahi hai (system user ko account diya hai? token mein ads_read hai?)."
            : null;
      // Meta's own words go along with the hint: a guess alone hid the real
      // cause once already.
      const meta = body.error?.message ? `Meta: ${body.error.message}${code ? ` (code ${code})` : ""}` : `Meta ne ${response.status} lautaya.`;
      return { ok: false as const, error: hint ? `${hint} ${meta}` : meta };
    }
    return { ok: true as const, data: body as T };
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    return { ok: false as const, error: aborted ? "Meta ne time par jawab nahi diya." : "Meta tak pahunch nahi paaye." };
  } finally {
    clearTimeout(timer);
  }
}

type AccountReply = {
  name?: string;
  account_status?: number;
  funding_source_details?: { display_string?: string };
};

type CampaignReply = {
  data?: Array<{
    id: string;
    name?: string;
    daily_budget?: string;
    adsets?: { data?: Array<{ daily_budget?: string; effective_status?: string }> };
  }>;
};

type InsightsReply = { data?: Array<InsightsRow & { campaign_id?: string; campaign_name?: string }> };

const paise = (value: string | undefined) => {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) ? parsed / 100 : 0;
};

export async function readAdAccount(
  id: string,
  window: { since: string; until: string },
  config: { accessToken: string; version: string },
): Promise<AdAccountReport> {
  const act = `act_${id}`;
  const [account, funding, campaigns, insights] = await Promise.all([
    graphGet<AccountReply>(act, { fields: "name,account_status" }, config),
    // Asked apart: the money-left text can need more than ads_read, and its
    // absence must not hide the account's numbers.
    graphGet<AccountReply>(act, { fields: "funding_source_details" }, config),
    graphGet<CampaignReply>(
      `${act}/campaigns`,
      {
        fields: "name,daily_budget,adsets.limit(50){daily_budget,effective_status}",
        effective_status: JSON.stringify(["ACTIVE"]),
        limit: "50",
      },
      config,
    ),
    graphGet<InsightsReply>(
      `${act}/insights`,
      {
        level: "campaign",
        fields: "campaign_id,campaign_name,spend,impressions,reach,actions",
        time_range: JSON.stringify(window),
        limit: "100",
      },
      config,
    ),
  ]);

  if (!account.ok) return { ok: false, id, error: account.error };

  const insightRows = insights.ok ? (insights.data.data ?? []) : [];
  const running = campaigns.ok ? (campaigns.data.data ?? []) : [];

  const rows: CampaignRow[] = running.map((campaign) => {
    const own = paise(campaign.daily_budget);
    const fromAdSets = (campaign.adsets?.data ?? [])
      .filter((adset) => adset.effective_status === "ACTIVE")
      .reduce((sum, adset) => sum + paise(adset.daily_budget), 0);
    return {
      id: campaign.id,
      name: campaign.name ?? campaign.id,
      dailyBudget: own || fromAdSets,
      totals: parseInsights(insightRows.filter((row) => row.campaign_id === campaign.id)),
    };
  });

  // Campaigns that spent in the range but are not running now still count.
  for (const row of insightRows) {
    if (row.campaign_id && !rows.some((campaign) => campaign.id === row.campaign_id)) {
      rows.push({
        id: row.campaign_id,
        name: `${row.campaign_name ?? row.campaign_id} (ruka hua)`,
        dailyBudget: 0,
        totals: parseInsights([row]),
      });
    }
  }

  const fundingText = funding.ok ? (funding.data.funding_source_details?.display_string ?? null) : null;
  return {
    ok: true,
    id,
    name: account.data.name || id,
    status: accountStatusLabel(account.data.account_status),
    balance: parsePrepaidBalance(fundingText),
    fundingText,
    dailyBudget: rows.reduce((sum, row) => sum + row.dailyBudget, 0),
    totals: parseInsights(insightRows),
    campaigns: rows.sort((a, b) => b.totals.spend - a.totals.spend),
  };
}

export async function readAdAccounts(window: { since: string; until: string }, env: Env = process.env) {
  const config = metaAdsConfig(env);
  if (!config) return null;
  return Promise.all(config.accountIds.map((id) => readAdAccount(id, window, config)));
}
