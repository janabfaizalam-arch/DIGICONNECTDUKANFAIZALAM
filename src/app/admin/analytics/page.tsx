import { redirect } from "next/navigation";

import { AdminPageHeader } from "@/components/admin/admin-shell";
import { SiteAnalytics } from "@/components/admin/site-analytics";
import { LOOKBACK_DAYS, parseRange, summariseVisits, type VisitRow } from "@/lib/analytics/summarise";
import { getCurrentUser, getCurrentUserRole, isAdminRole } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * The site's own visitor numbers, read from our own table.
 *
 * Two months of rows are read (a range plus the stretch it is compared with)
 * and counted in tested plain functions. The database hands back at most a
 * thousand rows per request — the old page asked for 50,000 in one go, got
 * the newest thousand, and silently showed a fraction of the month — so the
 * rows come in pages of a thousand, fetched side by side.
 */
const PAGE = 1000;
const MAX_ROWS = 120_000;
const COLUMNS =
  "occurred_at, visit_day, visitor_hash, session_id, path, page_title, source, city, region, country, device, is_entry";

export default async function AdminAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string }>;
}) {
  const range = parseRange((await searchParams).range);
  const user = await getCurrentUser();
  const role = await getCurrentUserRole(user);

  if (!user) redirect("/admin/login");
  if (!isAdminRole(role)) redirect("/unauthorized");

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return (
      <div className="space-y-5">
        <AdminPageHeader
          title="Website visitors"
          description="Who opened the site, where they came from, and what they looked at."
        />
        <p className="rounded-2xl bg-red-50 p-5 text-sm font-semibold text-red-600">
          Database configuration is missing, so nothing can be read.
        </p>
      </div>
    );
  }

  const since = new Date(Date.now() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000).toISOString();

  const { count, error: countError } = await supabase
    .from("site_visits")
    .select("id", { count: "exact", head: true })
    .gte("occurred_at", since);

  const total = Math.min(count ?? 0, MAX_ROWS);
  const pages = await Promise.all(
    Array.from({ length: Math.ceil(total / PAGE) }, (_, index) =>
      supabase
        .from("site_visits")
        .select(COLUMNS)
        .gte("occurred_at", since)
        .order("id", { ascending: false })
        .range(index * PAGE, index * PAGE + PAGE - 1),
    ),
  );
  const error = countError ?? pages.find((page) => page.error)?.error ?? null;
  const data = pages.flatMap((page) => (page.data ?? []) as VisitRow[]);

  if (error) {
    const missingTable = /relation .*site_visits.* does not exist|schema cache/i.test(error.message);
    return (
      <div className="space-y-5">
        <AdminPageHeader
          title="Website visitors"
          description="Who opened the site, where they came from, and what they looked at."
        />
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
          <p className="text-sm font-bold text-amber-900">
            {missingTable ? "The visits table is not there yet." : "Visits could not be read."}
          </p>
          <p className="mt-1 text-[13px] font-medium text-amber-800">
            {missingTable
              ? "Run supabase/migrations/20260903140000_site_visits.sql, then reload this page."
              : error.message}
          </p>
        </div>
      </div>
    );
  }

  const now = new Date();
  const summary = summariseVisits(data, now, range);

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Website visitors"
        description="Who opened the site, where they came from, and what they looked at. Our own counting — staff and partner panels excluded, India time."
      />
      <SiteAnalytics summary={summary} generatedAt={now.toISOString()} />
    </div>
  );
}
