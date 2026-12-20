import Link from "next/link";
import { redirect } from "next/navigation";

import { AdminPageHeader } from "@/components/admin/admin-shell";
import { AnalyticsAutoRefresh } from "@/components/admin/analytics-auto-refresh";
import { STATUS_TONE_CLASS } from "@/lib/admin/status-tone";
import { getCurrentUser, getCurrentUserRole, isAdminRole } from "@/lib/auth";
import {
  AD_RANGES,
  AD_RANGE_LABELS,
  adRangeWindow,
  costPer,
  parseAdRange,
  runwayDays,
  sumTotals,
  type AdTotals,
} from "@/lib/marketing/ads-summary";
import { readAdAccounts, type AdAccountReport } from "@/lib/marketing/meta-ads-insights";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * Meta ads next to what they brought in: spend, reach and WhatsApp chats per
 * ad account (read live from Meta), and new chats and partner signups from
 * our own tables over the same India-time days. Refreshes itself every minute.
 */

const rupees = (value: number | null, digits = 0) =>
  value === null
    ? "—"
    : `₹${value.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
const count = (value: number) => value.toLocaleString("en-IN");

async function readOurNumbers(sinceIso: string) {
  const supabase = getSupabaseAdmin();
  if (!supabase) return null;
  const head = { count: "exact" as const, head: true };
  const [chats, botChats, signups, botSignups] = await Promise.all([
    supabase.from("whatsapp_conversations").select("id", head).gte("created_at", sinceIso),
    supabase
      .from("whatsapp_conversations")
      .select("id", head)
      .gte("created_at", sinceIso)
      .not("metadata->vle_bot", "is", null),
    supabase.from("agency_partner_applications").select("id", head).gte("created_at", sinceIso),
    supabase
      .from("agency_partner_applications")
      .select("id", head)
      .gte("created_at", sinceIso)
      .ilike("referral_source", "%bot%"),
  ]);
  return {
    chats: chats.count ?? 0,
    botChats: botChats.count ?? 0,
    signups: signups.count ?? 0,
    botSignups: botSignups.count ?? 0,
  };
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-ds-border bg-ds-surface p-4">
      <p className="text-[12px] font-semibold text-ds-text-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold text-ds-text-primary">{value}</p>
      {hint ? <p className="mt-0.5 text-[12px] font-medium text-ds-text-secondary">{hint}</p> : null}
    </div>
  );
}

function TotalsCells({ totals }: { totals: AdTotals }) {
  return (
    <>
      <td className="px-3 py-2 text-right">{count(totals.reach)}</td>
      <td className="px-3 py-2 text-right">{rupees(totals.spend, 2)}</td>
      <td className="px-3 py-2 text-right">{count(totals.chats)}</td>
      <td className="px-3 py-2 text-right">{rupees(costPer(totals.spend, totals.chats), 2)}</td>
    </>
  );
}

function AccountCard({ account }: { account: AdAccountReport }) {
  if (!account.ok) {
    return (
      <div className={`rounded-2xl p-4 ${STATUS_TONE_CLASS.warning}`}>
        <p className="text-sm font-bold text-ds-text-primary">Ad account {account.id}</p>
        <p className="mt-1 text-[13px] font-medium text-ds-text-secondary">{account.error}</p>
      </div>
    );
  }

  const runway = runwayDays(account.balance, account.dailyBudget);
  const low = runway !== null && runway < 2;

  return (
    <div className="rounded-2xl border border-ds-border bg-ds-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-bold text-ds-text-primary">{account.name}</p>
          <p className="text-[12px] font-medium text-ds-text-muted">ID {account.id}</p>
        </div>
        <span
          className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${
            STATUS_TONE_CLASS[account.status.ok ? "success" : "danger"]
          }`}
        >
          {account.status.label}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 text-[13px] sm:grid-cols-4">
        <p>
          <span className="block text-ds-text-muted">Bacha paisa</span>
          <span className="font-bold text-ds-text-primary">
            {account.balance !== null ? rupees(account.balance, 2) : (account.fundingText ?? "—")}
          </span>
        </p>
        <p>
          <span className="block text-ds-text-muted">Budget / din</span>
          <span className="font-bold text-ds-text-primary">{rupees(account.dailyBudget)}</span>
        </p>
        <p>
          <span className="block text-ds-text-muted">Kitne din chalega</span>
          <span className={`font-bold ${low ? "text-ds-danger" : "text-ds-text-primary"}`}>
            {runway === null ? "—" : `~${runway.toFixed(1)} din`}
          </span>
        </p>
        <p>
          <span className="block text-ds-text-muted">Chalu campaigns</span>
          <span className="font-bold text-ds-text-primary">
            {account.campaigns.filter((campaign) => campaign.dailyBudget > 0).length}
          </span>
        </p>
      </div>

      {low ? (
        <p className={`mt-3 rounded-xl px-3 py-2 text-[13px] font-semibold ${STATUS_TONE_CLASS.danger}`}>
          Paisa khatam hone wala hai. Is account mein recharge karo, warna ads ruk jaayenge.
        </p>
      ) : null}

      {account.campaigns.length ? (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] text-[13px] text-ds-text-primary">
            <thead>
              <tr className="border-b border-ds-border text-left text-[12px] text-ds-text-muted">
                <th className="px-3 py-2 font-semibold">Campaign</th>
                <th className="px-3 py-2 text-right font-semibold">Logon ko dikha</th>
                <th className="px-3 py-2 text-right font-semibold">Kharch</th>
                <th className="px-3 py-2 text-right font-semibold">WhatsApp chats</th>
                <th className="px-3 py-2 text-right font-semibold">Ek chat ka kharch</th>
              </tr>
            </thead>
            <tbody>
              {account.campaigns.map((campaign) => (
                <tr key={campaign.id} className="border-b border-ds-border last:border-0">
                  <td className="px-3 py-2 font-medium">{campaign.name}</td>
                  <TotalsCells totals={campaign.totals} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-3 text-[13px] font-medium text-ds-text-muted">Is range mein koi campaign nahi chala.</p>
      )}
    </div>
  );
}

export default async function AdminAdsPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const user = await getCurrentUser();
  const role = await getCurrentUserRole(user);
  if (!user) redirect("/admin/login");
  if (!isAdminRole(role)) redirect("/unauthorized");

  const range = parseAdRange((await searchParams).range);
  const window = adRangeWindow(range);
  const [accounts, ours] = await Promise.all([
    readAdAccounts({ since: window.since, until: window.until }),
    readOurNumbers(window.sinceIso),
  ]);

  const readable = (accounts ?? []).filter((account) => account.ok);
  const totals = sumTotals(readable.map((account) => account.totals));
  // With no account read, a ₹0 spend would be a wrong number, not a zero.
  const haveAds = readable.length > 0;
  const spend = haveAds ? totals.spend : null;
  const generatedAt = new Date().toISOString();

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Ads"
        description="Meta ads ka kharch, kitni WhatsApp chats aayi, aur kitne partners ne signup kiya. India time, har minute apne aap update."
        action={<AnalyticsAutoRefresh generatedAt={generatedAt} />}
      />

      <nav className="flex gap-2" aria-label="Range">
        {AD_RANGES.map((option) => (
          <Link
            key={option}
            href={`/admin/ads?range=${option}`}
            className={`rounded-full px-3 py-1.5 text-[13px] font-semibold ${
              option === range
                ? "bg-ds-primary text-ds-on-primary"
                : "border border-ds-border bg-ds-surface text-ds-text-secondary"
            }`}
          >
            {AD_RANGE_LABELS[option]}
          </Link>
        ))}
      </nav>

      {accounts === null ? (
        <div className={`rounded-2xl p-5 ${STATUS_TONE_CLASS.warning}`}>
          <p className="text-sm font-bold text-ds-text-primary">Meta se judna baaki hai.</p>
          <p className="mt-1 text-[13px] font-medium text-ds-text-secondary">
            Vercel mein META_ADS_READ_TOKEN daalo (ads_read permission wala System User token), phir redeploy karo.
            Tab tak neeche sirf hamare database ke numbers dikhenge.
          </p>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Ads ka kharch" value={rupees(spend, 2)} hint={haveAds ? `${count(totals.reach)} logon ko dikha` : "Meta se data nahi aaya"} />
        <Stat
          label="WhatsApp chats (ads se)"
          value={haveAds ? count(totals.chats) : "—"}
          hint={`Ek chat: ${rupees(haveAds ? costPer(totals.spend, totals.chats) : null, 2)}`}
        />
        <Stat
          label="Nayi WhatsApp chats (sab)"
          value={ours ? count(ours.chats) : "—"}
          hint={ours ? `${count(ours.botChats)} bot ne sambhali` : "Database nahi mila"}
        />
        <Stat
          label="Naye partner signups"
          value={ours ? count(ours.signups) : "—"}
          hint={
            ours
              ? `${count(ours.botSignups)} bot link se · ek signup: ${rupees(spend === null ? null : costPer(spend, ours.signups))}`
              : undefined
          }
        />
      </div>

      <div className="space-y-3">
        {(accounts ?? []).map((account) => (
          <AccountCard key={account.id} account={account} />
        ))}
      </div>

      <p className="text-[12px] font-medium text-ds-text-muted">
        {window.since === window.until ? window.since : `${window.since} se ${window.until}`} · &quot;Ek signup&quot; kul
        ads kharch ÷ kul signups hai; har signup ad se aaya ho, zaroori nahi.
      </p>
    </div>
  );
}
