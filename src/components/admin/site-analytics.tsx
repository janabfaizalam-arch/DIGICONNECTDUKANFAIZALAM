import Link from "next/link";
import {
  ArrowDownRight,
  ArrowUpRight,
  Clock,
  Eye,
  Globe2,
  LogIn,
  MapPin,
  Monitor,
  MousePointerClick,
  Smartphone,
  Tablet,
  Timer,
  Users,
} from "lucide-react";

import { AnalyticsAutoRefresh } from "@/components/admin/analytics-auto-refresh";
import {
  RANGE_LABELS,
  RANGES,
  type Kpis,
  type RangeKey,
  type RecentVisit,
  type Tally,
  type VisitSummary,
} from "@/lib/analytics/summarise";

/**
 * The site's own traffic, drawn without a chart library.
 *
 * One brand blue carries "people", a pale tint of it carries "page views", and
 * nothing else is colour-coded — so the eye never has to decode a legend to
 * read a number. Every figure is labelled in place; tooltips are a bonus for a
 * mouse, never the only way to read something on a phone.
 */

const BLUE = "#1268E8";
const BLUE_SOFT = "#cfe0fb";

const nfmt = new Intl.NumberFormat("en-IN");
const nf = (value: number) => nfmt.format(value);
const pct = (value: number | null) => (value === null ? "—" : `${Math.round(value * 100)}%`);

function duration(seconds: number | null): string {
  if (seconds === null) return "—";
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m < 60) return s ? `${m}m ${s}s` : `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function istTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

function istDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}

function ago(iso: string, now: number): string {
  const mins = Math.max(0, Math.round((now - Date.parse(iso)) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hr ago`;
  return `${istDate(iso)}, ${istTime(iso)}`;
}

const COMPARE_LABEL: Record<RangeKey, string> = {
  today: "vs yesterday, same time",
  yesterday: "vs the day before",
  "7d": "vs previous 7 days",
  "30d": "vs previous 30 days",
};

export function SiteAnalytics({ summary, generatedAt }: { summary: VisitSummary; generatedAt: string }) {
  const { current, previous, range } = summary;
  const now = Date.parse(generatedAt);
  const empty = current.views === 0;

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav
          aria-label="Date range"
          className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-xs"
        >
          {RANGES.map((key) => {
            const active = key === range;
            return (
              <Link
                key={key}
                href={key === "today" ? "/admin/analytics" : `/admin/analytics?range=${key}`}
                aria-current={active ? "page" : undefined}
                scroll={false}
                className={`rounded-lg px-3 py-1.5 text-[12.5px] font-bold transition ${
                  active ? "bg-slate-900 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {RANGE_LABELS[key]}
              </Link>
            );
          })}
        </nav>
        <AnalyticsAutoRefresh generatedAt={generatedAt} />
      </div>

      {/* Live + KPIs */}
      <div className="grid gap-3 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
        <LiveCard live={summary.live} />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <Kpi icon={Users} label="Visitors" hint="Different people" value={nf(current.visitors)} now={current.visitors} before={previous.visitors} />
          <Kpi icon={LogIn} label="Visits" hint="Separate sittings" value={nf(current.visits)} now={current.visits} before={previous.visits} />
          <Kpi icon={Eye} label="Page views" hint="Pages opened" value={nf(current.views)} now={current.views} before={previous.views} />
          <Kpi
            icon={Timer}
            label="Avg. time"
            hint="Per visit"
            value={duration(current.avgDuration)}
            now={current.avgDuration ?? 0}
            before={previous.avgDuration ?? 0}
          />
          <Kpi
            icon={MousePointerClick}
            label="Pages / visit"
            hint="How deep they go"
            value={current.pagesPerVisit ? current.pagesPerVisit.toFixed(1) : "—"}
            now={current.pagesPerVisit}
            before={previous.pagesPerVisit}
          />
          <Kpi
            icon={ArrowDownRight}
            label="Bounce rate"
            hint="Left after 1 page"
            value={pct(current.bounceRate)}
            now={current.bounceRate ?? 0}
            before={previous.bounceRate ?? 0}
            lowerIsBetter
          />
        </div>
      </div>
      <p className="-mt-1 text-right text-[11px] font-semibold text-slate-400">Arrows compare {COMPARE_LABEL[range]}</p>

      {empty ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-8 text-center">
          <p className="text-sm font-bold text-slate-900">No visitors in this period</p>
          <p className="mx-auto mt-1 max-w-md text-[13px] font-medium text-slate-500">
            Try a longer range above. Staff and partner panel visits are never counted here.
          </p>
        </div>
      ) : null}

      <TrendCard summary={summary} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Where they came from" note="Per visit">
          <ShareList rows={summary.sources} empty="No visits yet." />
        </Card>
        <Card title="New or returning" note="Visitors">
          <AudienceSplit current={current} audience={summary.audience} />
          <div className="mt-5 border-t border-slate-100 pt-4">
            <p className="mb-2 text-[11px] font-black uppercase tracking-[0.1em] text-slate-400">Device</p>
            <DeviceSplit rows={summary.devices} />
          </div>
        </Card>
        <Card title="When they come" note="Visits by hour, IST">
          <HourStrip hours={summary.hours} />
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Top pages" note="Views · people">
          <PageTable rows={summary.pages.map((p) => ({ ...p, a: nf(p.views), b: nf(p.visitors) }))} heads={["Views", "People"]} />
        </Card>
        <Card title="Landing pages" note="Where visits start">
          <PageTable
            rows={summary.entries.map((p) => ({ ...p, a: nf(p.visits), b: pct(p.bounceRate) }))}
            heads={["Visits", "Bounce"]}
          />
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Towns" note="Approximate, from the network" icon={<MapPin className="h-3.5 w-3.5" />}>
          <ShareList rows={summary.cities} empty="No location reported yet." />
        </Card>
        <Card title="Countries" note="Per visit" icon={<Globe2 className="h-3.5 w-3.5" />}>
          <ShareList rows={summary.countries} empty="No location reported yet." />
        </Card>
      </div>

      <RecentVisits visits={summary.recent} now={now} />
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   Pieces
   ───────────────────────────────────────────────────────────────────────── */

function LiveCard({ live }: { live: VisitSummary["live"] }) {
  return (
    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#082B63] via-[#0b3f8f] to-[#1268E8] p-5 text-white shadow-md">
      <div className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-white/10 blur-2xl" aria-hidden="true" />
      <p className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.14em] text-white/75">
        <span className="relative flex h-2.5 w-2.5">
          {live.now > 0 ? <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-75" /> : null}
          <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${live.now > 0 ? "bg-emerald-400" : "bg-white/40"}`} />
        </span>
        Live now
      </p>
      <p className="mt-3 text-[44px] font-black leading-none tabular-nums">{nf(live.now)}</p>
      <p className="mt-1.5 text-[12.5px] font-semibold text-white/80">
        {live.now === 1 ? "person" : "people"} on the site · last 5 min
      </p>
      <p className="mt-0.5 text-[12px] font-medium text-white/60">{nf(live.lastHalfHour)} in the last 30 min</p>

      {live.pages.length ? (
        <ul className="mt-4 space-y-1.5 border-t border-white/15 pt-3">
          {live.pages.map((page) => (
            <li key={page.key} className="flex items-center justify-between gap-2 text-[12px]">
              <span className="min-w-0 truncate font-semibold text-white/90" title={page.key}>
                {page.label}
              </span>
              <span className="shrink-0 rounded-md bg-white/15 px-1.5 py-0.5 text-[11px] font-black tabular-nums">
                {page.count}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 border-t border-white/15 pt-3 text-[12px] font-medium text-white/60">Nobody right now.</p>
      )}
    </div>
  );
}

function Kpi({
  icon: Icon,
  label,
  hint,
  value,
  now,
  before,
  lowerIsBetter,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  hint: string;
  value: string;
  now: number;
  before: number;
  lowerIsBetter?: boolean;
}) {
  return (
    <div className="flex flex-col rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-[0.1em] text-slate-500">
          <Icon className="h-3.5 w-3.5 text-slate-400" />
          {label}
        </p>
        <Delta now={now} before={before} lowerIsBetter={lowerIsBetter} />
      </div>
      <p className="mt-2 text-[28px] font-black leading-none tracking-tight text-slate-900 tabular-nums">{value}</p>
      <p className="mt-1.5 text-[11.5px] font-semibold text-slate-400">{hint}</p>
    </div>
  );
}

function Delta({ now, before, lowerIsBetter }: { now: number; before: number; lowerIsBetter?: boolean }) {
  if (!before && !now) return null;
  if (!before) {
    return <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10.5px] font-black text-emerald-700">New</span>;
  }
  const change = (now - before) / before;
  const rounded = Math.round(change * 100);
  if (rounded === 0) {
    return <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-black text-slate-500">0%</span>;
  }
  const up = rounded > 0;
  const good = lowerIsBetter ? !up : up;
  const Arrow = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10.5px] font-black tabular-nums ${
        good ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
      }`}
    >
      <Arrow className="h-3 w-3" />
      {Math.abs(rounded)}%
    </span>
  );
}

function Card({
  title,
  note,
  icon,
  children,
}: {
  title: string;
  note?: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs sm:p-5">
      <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-[14px] font-black text-slate-900">
          {icon ? <span className="text-slate-400">{icon}</span> : null}
          {title}
        </h2>
        {note ? <p className="text-[11px] font-semibold text-slate-400">{note}</p> : null}
      </div>
      {children}
    </section>
  );
}

/**
 * People per hour (one day) or per day (a range), as bars.
 *
 * Page views sit behind as a paler bar of the same hue: a tall pale bar over
 * a short dark one means few people reading a lot, which is worth seeing.
 */
function TrendCard({ summary }: { summary: VisitSummary }) {
  const { points, unit } = summary.trend;
  const peak = Math.max(1, ...points.map((p) => p.views));
  const busiest = points.reduce((best, p) => (p.visitors > best.visitors ? p : best), points[0] ?? { label: "", visitors: 0 });
  const dense = points.length > 16;
  const PLOT = 160;

  return (
    <Card
      title={unit === "hour" ? "Visitors by hour" : "Visitors by day"}
      note={busiest && busiest.visitors ? `Busiest: ${busiest.label} · ${nf(busiest.visitors)} people` : undefined}
    >
      <div className="mb-3 flex items-center gap-4 text-[11px] font-bold text-slate-500">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: BLUE }} /> People
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: BLUE_SOFT }} /> Page views
        </span>
      </div>
      {points.length === 0 ? (
        <p className="text-[12.5px] font-medium text-slate-500">Nothing yet today.</p>
      ) : (
        <div className="overflow-x-auto">
          <div className="flex min-w-[28rem] items-end gap-[3px] sm:gap-1.5" style={{ height: PLOT + 40 }}>
            {points.map((p, index) => {
              const viewsH = Math.round((p.views / peak) * PLOT);
              const peopleH = Math.round((p.visitors / peak) * PLOT);
              const showLabel = !dense || index % 3 === 0 || index === points.length - 1;
              return (
                <div
                  key={p.key}
                  className="group flex min-w-0 flex-1 flex-col items-center justify-end gap-1"
                  title={`${p.label}: ${nf(p.visitors)} people, ${nf(p.views)} page views`}
                >
                  <span
                    className={`text-[10px] font-black tabular-nums ${p.visitors ? "text-slate-700" : "text-transparent"} ${
                      dense ? "hidden sm:block" : ""
                    }`}
                  >
                    {p.visitors || 0}
                  </span>
                  <div
                    className="relative w-full max-w-[34px] rounded-t-[5px] transition-colors group-hover:brightness-95"
                    style={{ height: Math.max(p.views ? 4 : 2, viewsH), background: p.views ? BLUE_SOFT : "#eef2f7" }}
                  >
                    {p.visitors ? (
                      <div
                        className="absolute inset-x-0 bottom-0 rounded-t-[5px]"
                        style={{ height: Math.max(4, peopleH), background: BLUE }}
                      />
                    ) : null}
                  </div>
                  <span className={`h-4 truncate text-[10.5px] font-semibold text-slate-400 ${showLabel ? "" : "invisible"}`}>
                    {p.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Card>
  );
}

function ShareList({ rows, empty }: { rows: Tally[]; empty: string }) {
  if (!rows.length) return <p className="text-[12.5px] font-medium text-slate-500">{empty}</p>;
  return (
    <ol className="space-y-2.5">
      {rows.map((row) => (
        <li key={row.key} className="min-w-0">
          <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
            <span className="min-w-0 flex-1 truncate font-bold text-slate-800" title={row.label}>
              {row.label}
            </span>
            <span className="shrink-0 font-black tabular-nums text-slate-900">{nf(row.count)}</span>
            <span className="w-10 shrink-0 text-right text-[11.5px] font-bold tabular-nums text-slate-400">
              {Math.round(row.share * 100)}%
            </span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full" style={{ width: `${Math.max(2, Math.round(row.share * 100))}%`, background: BLUE }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

function AudienceSplit({ current, audience }: { current: Kpis; audience: VisitSummary["audience"] }) {
  const total = audience.newVisitors + audience.returning;
  const share = total ? audience.returning / total : 0;
  return (
    <div>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
        {total ? (
          <>
            <div style={{ width: `${(1 - share) * 100}%`, background: BLUE }} />
            <div style={{ width: `${share * 100}%`, background: "#F25A00" }} />
          </>
        ) : null}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-[11.5px] font-bold text-slate-500">
            <span className="h-2 w-2 rounded-full" style={{ background: BLUE }} /> New
          </p>
          <p className="mt-0.5 text-[20px] font-black tabular-nums text-slate-900">{nf(audience.newVisitors)}</p>
        </div>
        <div>
          <p className="flex items-center gap-1.5 text-[11.5px] font-bold text-slate-500">
            <span className="h-2 w-2 rounded-full bg-[#F25A00]" /> Returning
          </p>
          <p className="mt-0.5 text-[20px] font-black tabular-nums text-slate-900">{nf(audience.returning)}</p>
        </div>
      </div>
      {current.visitors ? null : <p className="mt-2 text-[11.5px] text-slate-400">No visitors in this period.</p>}
    </div>
  );
}

const DEVICE_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  phone: Smartphone,
  tablet: Tablet,
  desktop: Monitor,
};

function DeviceSplit({ rows }: { rows: Tally[] }) {
  if (!rows.length) return <p className="text-[12.5px] font-medium text-slate-500">Nothing counted yet.</p>;
  return (
    <div className="grid grid-cols-3 gap-2">
      {rows.map((row) => {
        const Icon = DEVICE_ICON[row.key] ?? Monitor;
        return (
          <div key={row.key} className="rounded-xl bg-slate-50 px-2.5 py-2">
            <p className="flex items-center gap-1 text-[11px] font-bold text-slate-500">
              <Icon className="h-3.5 w-3.5" /> {row.label}
            </p>
            <p className="mt-0.5 text-[17px] font-black tabular-nums text-slate-900">{Math.round(row.share * 100)}%</p>
          </div>
        );
      })}
    </div>
  );
}

/** Twenty-four cells, darker when busier — reads at a glance which hours matter. */
function HourStrip({ hours }: { hours: number[] }) {
  const peak = Math.max(1, ...hours);
  const top = hours.indexOf(Math.max(...hours));
  const label = (h: number) => `${h % 12 || 12}${h < 12 ? "am" : "pm"}`;
  return (
    <div>
      <div className="grid grid-cols-6 gap-1.5">
        {hours.map((count, hour) => {
          const strength = count / peak;
          return (
            <div
              key={hour}
              className="flex aspect-square flex-col items-center justify-center rounded-lg text-[10px] font-bold"
              style={{
                background: count ? `rgba(18, 104, 232, ${0.12 + strength * 0.88})` : "#f1f5f9",
                color: strength > 0.5 ? "#fff" : "#475569",
              }}
              title={`${label(hour)}: ${count} visits`}
            >
              <span>{label(hour)}</span>
              <span className="text-[11px] font-black tabular-nums">{count || ""}</span>
            </div>
          );
        })}
      </div>
      <p className="mt-3 flex items-center gap-1.5 text-[12px] font-semibold text-slate-500">
        <Clock className="h-3.5 w-3.5" />
        {Math.max(...hours) ? `Busiest around ${label(top)}` : "No visits in this period."}
      </p>
    </div>
  );
}

function PageTable({
  rows,
  heads,
}: {
  rows: { path: string; label: string; a: string; b: string }[];
  heads: [string, string];
}) {
  if (!rows.length) return <p className="text-[12.5px] font-medium text-slate-500">No pages in this period.</p>;
  return (
    <table className="w-full table-fixed text-left">
      <thead>
        <tr className="text-[10.5px] font-black uppercase tracking-[0.1em] text-slate-400">
          <th className="pb-2 font-black">Page</th>
          <th className="w-16 pb-2 text-right font-black">{heads[0]}</th>
          <th className="w-16 pb-2 text-right font-black">{heads[1]}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((row) => (
          <tr key={row.path} className="align-top">
            <td className="min-w-0 py-2 pr-2">
              <p className="truncate text-[12.5px] font-bold text-slate-800" title={row.label}>
                {row.label}
              </p>
              <p className="truncate font-mono text-[11px] text-slate-400" title={row.path}>
                {row.path}
              </p>
            </td>
            <td className="py-2 text-right text-[13px] font-black tabular-nums text-slate-900">{row.a}</td>
            <td className="py-2 text-right text-[12.5px] font-bold tabular-nums text-slate-500">{row.b}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const SOURCE_TONE: Record<string, string> = {
  Google: "bg-sky-50 text-sky-700 ring-sky-200",
  WhatsApp: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  Facebook: "bg-blue-50 text-blue-700 ring-blue-200",
  Instagram: "bg-pink-50 text-pink-700 ring-pink-200",
  YouTube: "bg-red-50 text-red-700 ring-red-200",
};

/** Who came, most recent first: the answer to "kon kon aa raha hai". */
function RecentVisits({ visits, now }: { visits: RecentVisit[]; now: number }) {
  return (
    <Card title="Latest visitors" note="Most recent 30 · no names or numbers are ever stored">
      {visits.length === 0 ? (
        <p className="text-[12.5px] font-medium text-slate-500">No visits yet.</p>
      ) : (
        <>
          <ol className="-mx-1 divide-y divide-slate-100">
            {visits.slice(0, 10).map((visit) => (
              <VisitItem key={visit.id} visit={visit} now={now} />
            ))}
          </ol>
          {visits.length > 10 ? (
            <details className="group mt-1 border-t border-slate-100 pt-2">
              <summary className="cursor-pointer list-none py-1.5 text-center text-[12.5px] font-bold text-[#1268E8] hover:underline">
                <span className="group-open:hidden">Show {visits.length - 10} more</span>
                <span className="hidden group-open:inline">Show fewer</span>
              </summary>
              <ol className="-mx-1 divide-y divide-slate-100">
                {visits.slice(10).map((visit) => (
                  <VisitItem key={visit.id} visit={visit} now={now} />
                ))}
              </ol>
            </details>
          ) : null}
        </>
      )}
    </Card>
  );
}

function VisitItem({ visit, now }: { visit: RecentVisit; now: number }) {
            const DeviceIcon = DEVICE_ICON[visit.device === "Phone" ? "phone" : visit.device === "Tablet" ? "tablet" : "desktop"];
            const live = now - Date.parse(visit.start) - visit.durationSec * 1000 < 5 * 60 * 1000;
            return (
              <li className="flex gap-3 px-1 py-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
                  <DeviceIcon className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[13px] font-black text-slate-900">
                      {visit.place ?? (visit.country ? visit.country : "Unknown place")}
                    </span>
                    {live ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-black text-emerald-700">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" /> Live
                      </span>
                    ) : null}
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-bold ring-1 ring-inset ${
                        SOURCE_TONE[visit.source] ?? "bg-slate-50 text-slate-600 ring-slate-200"
                      }`}
                    >
                      {visit.source}
                    </span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-bold ${
                        visit.returning ? "bg-orange-50 text-orange-700" : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {visit.returning ? "Returning" : "New"}
                    </span>
                  </div>
                  <p className="mt-1 flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[12px] font-semibold text-slate-600">
                    {visit.pages.map((page, index) => (
                      <span key={`${page.path}-${index}`} className="inline-flex items-center gap-1">
                        {index ? <span className="text-slate-300">→</span> : null}
                        <span className="max-w-[12rem] truncate" title={page.path}>
                          {page.label}
                        </span>
                      </span>
                    ))}
                    {visit.views > visit.pages.length ? (
                      <span className="text-slate-400">+{visit.views - visit.pages.length} more</span>
                    ) : null}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-[12px] font-bold text-slate-700">
                    {ago(new Date(Date.parse(visit.start) + visit.durationSec * 1000).toISOString(), now)}
                  </p>
                  <p className="mt-0.5 text-[11px] font-semibold text-slate-400">
                    {visit.views} {visit.views === 1 ? "page" : "pages"} · {duration(visit.durationSec)}
                  </p>
                </div>
              </li>
            );
}
