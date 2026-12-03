/**
 * Turning raw page-view rows into the numbers a shop owner actually asks.
 *
 * Pure functions on purpose: the counting is the part that can be quietly
 * wrong — a "unique visitor" that double-counts, a day that lands in the wrong
 * bucket — and none of it needs a database to be tested.
 *
 * Every number on the panel is built from *cleaned* rows and *sessions*:
 *
 *   1. Staff tabs are dropped whole. Any tab that opened the admin or a
 *      partner panel is ours, including the public pages it looked at.
 *   2. Signed-in pages (customer dashboard and the like) are dropped.
 *   3. The same page recorded twice within ten seconds in one tab is one view.
 *   4. A tab's rows become visits, split after 30 quiet minutes. The first
 *      row of a visit is its arrival — not the `is_entry` flag, which older
 *      code set again on every reload.
 *
 * All days and hours are India time.
 */

import {
  DEVICE_LABELS,
  IST_OFFSET_MS,
  SOURCE_LABELS,
  isPrivatePath,
  isStaffPath,
  isTrackablePath,
  istDay,
  istHour,
  type VisitDevice,
  type VisitSource,
} from "@/lib/analytics/visit";

export type VisitRow = {
  occurred_at: string;
  visit_day: string;
  visitor_hash: string;
  session_id: string;
  path: string;
  page_title: string | null;
  source: string;
  city: string | null;
  region: string | null;
  country?: string | null;
  device: string;
  is_entry: boolean;
};

export const RANGES = ["today", "yesterday", "7d", "30d"] as const;
export type RangeKey = (typeof RANGES)[number];

export const RANGE_LABELS: Record<RangeKey, string> = {
  today: "Today",
  yesterday: "Yesterday",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
};

export function parseRange(value: unknown): RangeKey {
  return RANGES.includes(value as RangeKey) ? (value as RangeKey) : "today";
}

/** How far back the page must read for any range and its comparison. */
export const LOOKBACK_DAYS = 61;

const DAY_MS = 24 * 60 * 60 * 1000;
const SESSION_GAP_MS = 30 * 60 * 1000;
// Older tracking fired twice when the cookie banner was answered — seconds apart.
const DUPLICATE_MS = 10_000;
const LIVE_MS = 5 * 60 * 1000;

export type Tally = { key: string; label: string; count: number; share: number };

export type PageStat = { path: string; label: string; views: number; visitors: number };
export type EntryStat = { path: string; label: string; visits: number; bounceRate: number };

export type Kpis = {
  visitors: number;
  visits: number;
  views: number;
  /** Share of visits that saw one page, 0–1; null without visits. */
  bounceRate: number | null;
  /** Mean seconds from first to last page of a visit; null without visits. */
  avgDuration: number | null;
  pagesPerVisit: number;
};

export type TrendPoint = { key: string; label: string; visitors: number; views: number };

export type RecentVisit = {
  id: string;
  start: string;
  durationSec: number;
  views: number;
  pages: { path: string; label: string }[];
  source: string;
  place: string | null;
  country: string | null;
  device: string;
  returning: boolean;
};

export type VisitSummary = {
  range: RangeKey;
  current: Kpis;
  previous: Kpis;
  live: { now: number; lastHalfHour: number; pages: Tally[] };
  trend: { unit: "hour" | "day"; points: TrendPoint[] };
  /** Visits started in each IST hour, 0–23, over the range. */
  hours: number[];
  audience: { newVisitors: number; returning: number };
  sources: Tally[];
  pages: PageStat[];
  entries: EntryStat[];
  cities: Tally[];
  devices: Tally[];
  countries: Tally[];
  recent: RecentVisit[];
};

/* ─────────────────────────────────────────────────────────────────────────
   Cleaning and sessions
   ───────────────────────────────────────────────────────────────────────── */

type CleanRow = VisitRow & { at: number };

export type Session = {
  id: string;
  visitor: string;
  start: number;
  end: number;
  rows: CleanRow[];
  source: string;
  city: string | null;
  region: string | null;
  country: string | null;
  device: string;
};

function tabKey(row: VisitRow): string {
  const id = String(row.session_id ?? "").trim();
  return id && id !== "unknown" ? `s:${id}` : `v:${row.visitor_hash}`;
}

/** Rows a visitor made, oldest first, with staff tabs, private pages and double-fires removed. */
export function cleanRows(rows: VisitRow[]): CleanRow[] {
  const staffTabs = new Set<string>();
  for (const row of rows) if (isStaffPath(row.path)) staffTabs.add(tabKey(row));

  const sorted = rows
    .map((row) => ({ ...row, at: Date.parse(row.occurred_at) }))
    .filter((row) => Number.isFinite(row.at))
    .sort((a, b) => a.at - b.at);

  const lastInTab = new Map<string, CleanRow>();
  const out: CleanRow[] = [];
  for (const row of sorted) {
    const tab = tabKey(row);
    if (staffTabs.has(tab) || isPrivatePath(row.path) || !isTrackablePath(row.path)) continue;
    const last = lastInTab.get(tab);
    if (last && last.path === row.path && row.at - last.at < DUPLICATE_MS) continue;
    lastInTab.set(tab, row);
    out.push(row);
  }
  return out;
}

/** One visit per tab, split after half an hour of nothing. */
export function buildSessions(rows: CleanRow[]): Session[] {
  const open = new Map<string, Session>();
  const sessions: Session[] = [];
  for (const row of rows) {
    const tab = tabKey(row);
    const current = open.get(tab);
    if (current && row.at - current.end <= SESSION_GAP_MS) {
      current.rows.push(row);
      current.end = row.at;
      continue;
    }
    const session: Session = {
      id: `${tab}:${row.at}`,
      visitor: row.visitor_hash,
      start: row.at,
      end: row.at,
      rows: [row],
      source: row.source || "direct",
      city: row.city,
      region: row.region,
      country: row.country ?? null,
      device: row.device,
    };
    open.set(tab, session);
    sessions.push(session);
  }
  return sessions;
}

/* ─────────────────────────────────────────────────────────────────────────
   Periods, in India time
   ───────────────────────────────────────────────────────────────────────── */

export type Window = { from: number; to: number };

/** Midnight IST of the day `now` falls in, as an instant. */
export function istMidnight(now: Date): number {
  return Date.parse(`${istDay(now)}T00:00:00Z`) - IST_OFFSET_MS;
}

/** The range and the equally long stretch just before it. */
export function rangeWindows(range: RangeKey, now: Date): { current: Window; previous: Window } {
  const t = now.getTime();
  const midnight = istMidnight(now);
  switch (range) {
    case "today":
      // Compared with yesterday up to the same time of day, so a morning is
      // not measured against a whole day.
      return { current: { from: midnight, to: t }, previous: { from: midnight - DAY_MS, to: t - DAY_MS } };
    case "yesterday":
      return {
        current: { from: midnight - DAY_MS, to: midnight },
        previous: { from: midnight - 2 * DAY_MS, to: midnight - DAY_MS },
      };
    case "7d":
      return {
        current: { from: midnight - 6 * DAY_MS, to: t },
        previous: { from: midnight - 13 * DAY_MS, to: midnight - 6 * DAY_MS },
      };
    case "30d":
      return {
        current: { from: midnight - 29 * DAY_MS, to: t },
        previous: { from: midnight - 59 * DAY_MS, to: midnight - 29 * DAY_MS },
      };
  }
}

const inWindow = (at: number, w: Window) => at >= w.from && at < w.to + 1;

/* ─────────────────────────────────────────────────────────────────────────
   Counting
   ───────────────────────────────────────────────────────────────────────── */

export function kpis(sessions: Session[], rows: CleanRow[]): Kpis {
  const visits = sessions.length;
  const views = rows.length;
  const visitors = new Set(rows.map((row) => row.visitor_hash)).size;
  const bounced = sessions.filter((session) => session.rows.length === 1).length;
  const duration = sessions.reduce((sum, session) => sum + (session.end - session.start), 0);
  const sessionViews = sessions.reduce((sum, session) => sum + session.rows.length, 0);
  return {
    visitors,
    visits,
    views,
    bounceRate: visits ? bounced / visits : null,
    avgDuration: visits ? Math.round(duration / visits / 1000) : null,
    pagesPerVisit: visits ? Math.round((sessionViews / visits) * 10) / 10 : 0,
  };
}

function tally(keys: (string | null | undefined)[], label: (key: string) => string, limit: number): Tally[] {
  const counts = new Map<string, number>();
  let total = 0;
  for (const raw of keys) {
    const key = String(raw ?? "").trim();
    if (!key) continue;
    total += 1;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([key, count]) => ({ key, label: label(key), count, share: total ? count / total : 0 }));
}

const SPECIAL_LABELS: Record<string, string> = {
  "/": "Home",
  "/services": "All services",
  "/become-dc-partner": "Become a DC Partner",
  "/packages": "Packages",
  "/contact": "Contact",
  "/about": "About us",
  "/login": "Sign in",
  "/signup": "Create account",
  "/customer-login": "Customer sign in",
  "/customer/login": "Customer sign in",
  "/customer/signup": "Customer sign up",
  "/customer/forgot-password": "Forgot password",
  "/become-dc-partner/apply": "DC Partner · Apply",
  "/become-dc-partner/apply/status": "DC Partner · Application status",
  "/track-application": "Track application",
  "/credit-cards": "Credit cards",
  "/portfolio": "Portfolio",
  "/print": "Print",
};

function words(segment: string): string {
  const text = decodeURIComponent(segment).replace(/[-_]+/g, " ").trim();
  return text.replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(Gst|Pan|Itr|Dpr|Cm|Pvc|Kyc|Dc)\b/g, (m) => m.toUpperCase());
}

/** A readable name for a path: "/services/gst-registration" → "GST Registration". */
export function pageLabel(path: string): string {
  if (SPECIAL_LABELS[path]) return SPECIAL_LABELS[path];
  const parts = path.split("/").filter(Boolean);
  if (!parts.length) return "Home";
  if (parts[0] === "p" && parts[1]) return `Shared page · ${parts[1]}`;
  if (parts[0] === "apply" && parts[1]) return `Apply · ${words(parts[1])}`;
  if (parts[0] === "become-dc-partner") return `DC Partner · ${words(parts.slice(1).join(" "))}`;
  try {
    return words(parts[parts.length - 1]);
  } catch {
    return path;
  }
}

function placeOf(session: Pick<Session, "city" | "region">): string | null {
  if (!session.city) return session.region || null;
  return session.region ? `${session.city}, ${session.region}` : session.city;
}

function hourLabel(hour: number): string {
  const h = hour % 12 || 12;
  return `${h}${hour < 12 ? "am" : "pm"}`;
}

function dayLabel(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
}

/**
 * The whole dashboard, from one list of rows.
 *
 * `now` is passed in rather than read, so a test can ask what the panel showed
 * at a particular minute and get the same answer twice.
 */
export function summariseVisits(rows: VisitRow[], now: Date = new Date(), range: RangeKey = "today"): VisitSummary {
  const clean = cleanRows(rows);
  const sessions = buildSessions(clean);
  const { current, previous } = rangeWindows(range, now);
  const t = now.getTime();

  const curSessions = sessions.filter((s) => inWindow(s.start, current));
  const curRows = clean.filter((r) => inWindow(r.at, current));
  const prevSessions = sessions.filter((s) => inWindow(s.start, previous));
  const prevRows = clean.filter((r) => inWindow(r.at, previous));

  // A visitor is returning if the same browser had a visit before this
  // range began, or an earlier visit inside it.
  const firstSeen = new Map<string, number>();
  for (const s of sessions) if (!firstSeen.has(s.visitor)) firstSeen.set(s.visitor, s.start);
  const isReturning = (s: Session) => (firstSeen.get(s.visitor) ?? s.start) < s.start;
  const curVisitors = new Map<string, boolean>();
  for (const s of curSessions) {
    const before = (firstSeen.get(s.visitor) ?? s.start) < current.from;
    curVisitors.set(s.visitor, (curVisitors.get(s.visitor) ?? false) || before || isReturning(s));
  }
  const returning = [...curVisitors.values()].filter(Boolean).length;

  // Live: whoever loaded a page in the last five minutes, on their latest page.
  const liveRows = clean.filter((r) => t - r.at <= LIVE_MS && r.at <= t);
  const latestByVisitor = new Map<string, CleanRow>();
  for (const r of liveRows) latestByVisitor.set(r.visitor_hash, r);
  const halfHour = new Set(clean.filter((r) => t - r.at <= SESSION_GAP_MS && r.at <= t).map((r) => r.visitor_hash));

  // Trend: hours for a single day, days otherwise.
  let trend: VisitSummary["trend"];
  if (range === "today" || range === "yesterday") {
    const buckets = Array.from({ length: 24 }, (_, hour) => ({ views: 0, visitors: new Set<string>(), hour }));
    for (const r of curRows) {
      const b = buckets[istHour(new Date(r.at))];
      b.views += 1;
      b.visitors.add(r.visitor_hash);
    }
    const lastHour = range === "today" ? istHour(now) : 23;
    trend = {
      unit: "hour",
      points: buckets.slice(0, lastHour + 1).map((b) => ({
        key: String(b.hour),
        label: hourLabel(b.hour),
        views: b.views,
        visitors: b.visitors.size,
      })),
    };
  } else {
    const days = range === "7d" ? 7 : 30;
    const byDay = new Map<string, CleanRow[]>();
    for (const r of curRows) {
      const day = istDay(new Date(r.at));
      const list = byDay.get(day);
      if (list) list.push(r);
      else byDay.set(day, [r]);
    }
    const midnight = istMidnight(now);
    const points: TrendPoint[] = [];
    for (let back = days - 1; back >= 0; back -= 1) {
      // Noon of that IST day, so the date never slips across midnight.
      const day = istDay(new Date(midnight - back * DAY_MS + DAY_MS / 2));
      const list = byDay.get(day) ?? [];
      points.push({ key: day, label: dayLabel(day), views: list.length, visitors: new Set(list.map((r) => r.visitor_hash)).size });
    }
    trend = { unit: "day", points };
  }

  const hours = Array.from({ length: 24 }, () => 0);
  for (const s of curSessions) hours[istHour(new Date(s.start))] += 1;

  // Pages: views and distinct people per path.
  const pageMap = new Map<string, { views: number; visitors: Set<string> }>();
  for (const r of curRows) {
    const p = pageMap.get(r.path) ?? { views: 0, visitors: new Set<string>() };
    p.views += 1;
    p.visitors.add(r.visitor_hash);
    pageMap.set(r.path, p);
  }
  const pages = [...pageMap.entries()]
    .map(([path, p]) => ({ path, label: pageLabel(path), views: p.views, visitors: p.visitors.size }))
    .sort((a, b) => b.views - a.views || a.path.localeCompare(b.path))
    .slice(0, 10);

  const entryMap = new Map<string, { visits: number; bounced: number }>();
  for (const s of curSessions) {
    const path = s.rows[0].path;
    const e = entryMap.get(path) ?? { visits: 0, bounced: 0 };
    e.visits += 1;
    if (s.rows.length === 1) e.bounced += 1;
    entryMap.set(path, e);
  }
  const entries = [...entryMap.entries()]
    .map(([path, e]) => ({ path, label: pageLabel(path), visits: e.visits, bounceRate: e.bounced / e.visits }))
    .sort((a, b) => b.visits - a.visits || a.path.localeCompare(b.path))
    .slice(0, 8);

  const recent = [...sessions]
    .filter((s) => s.start <= t)
    .sort((a, b) => b.end - a.end)
    .slice(0, 30)
    .map((s) => ({
      id: s.id,
      start: new Date(s.start).toISOString(),
      durationSec: Math.round((s.end - s.start) / 1000),
      views: s.rows.length,
      pages: s.rows.slice(0, 12).map((r) => ({ path: r.path, label: pageLabel(r.path) })),
      source: SOURCE_LABELS[s.source as VisitSource] ?? s.source,
      place: placeOf(s),
      country: s.country,
      device: DEVICE_LABELS[s.device as VisitDevice] ?? s.device,
      returning: isReturning(s),
    }));

  return {
    range,
    current: kpis(curSessions, curRows),
    previous: kpis(prevSessions, prevRows),
    live: {
      now: latestByVisitor.size,
      lastHalfHour: halfHour.size,
      pages: tally([...latestByVisitor.values()].map((r) => r.path), pageLabel, 5),
    },
    trend,
    hours,
    audience: { newVisitors: curVisitors.size - returning, returning },
    sources: tally(curSessions.map((s) => s.source), (key) => SOURCE_LABELS[key as VisitSource] ?? key, 8),
    pages,
    entries,
    cities: tally(curSessions.map(placeOf), (key) => key, 8),
    devices: tally(curSessions.map((s) => s.device), (key) => DEVICE_LABELS[key as VisitDevice] ?? key, 3),
    countries: tally(curSessions.map((s) => s.country), countryName, 6),
    recent,
  };
}

function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}
