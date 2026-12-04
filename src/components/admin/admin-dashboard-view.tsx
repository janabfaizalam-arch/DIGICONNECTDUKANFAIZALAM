"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useTransition } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  FileWarning,
  Handshake,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  UserPlus,
} from "lucide-react";

import { AdminTrendChart, type TrendSeries } from "@/components/admin/admin-trend-chart";
import type { AdminDashboardPayload, DashboardMetric, DashboardWidgetItem } from "@/lib/admin/dashboard-data";
import { STATUS_TONE_CLASS } from "@/lib/admin/status-tone";
import { cn } from "@/lib/utils";

/**
 * The admin home page.
 *
 * It answers one question — what do I do first — and everything is ranked by
 * how much it deserves to be the answer: the work actually waiting, then how
 * the period is going, then what happened, then whether the machinery is
 * healthy. A counter reading zero never takes a row.
 *
 * ## What this rebuild changed, and why
 *
 * **One fact, one place.** Messages that failed were counted in the queue at
 * the top AND again in the System card at the bottom, both linking to the same
 * screen. The System card now carries only what nothing else shows, and
 * renders at all only when something is wrong.
 *
 * **The header was costing a screenful.** A display-size "Here is what is
 * waiting" over a subtitle pushed the first number roughly 400px down the
 * page, on a screen somebody opens twenty times a day. It is one compact row
 * now; the question it asked is answered by the queue directly beneath it.
 *
 * **Density is the point.** The reference this was built against is a grid of
 * quiet cards with real whitespace and one accent colour — not a poster. The
 * queue is a grid rather than a stack of full-width bars, so four waiting
 * items take one band of the screen instead of four.
 *
 * ## Why rings and not borders
 *
 * `globals.css` carries an unlayered `* { border-color: var(--border) }`.
 * Unlayered declarations outrank anything in `@layer utilities`, so every
 * Tailwind border-colour class on this surface is dead — it renders as that
 * one grey whatever you asked for. `ring` is a shadow and unaffected. Every
 * outline here is a ring for that reason.
 */

/** Ranked highest-consequence first: money that failed beats a headcount. */
const FEATURED_METRICS = [
  "revenue_period",
  "period_applications",
  "new_customers",
  "pending_applications",
  "failed_payments",
] as const;

export function AdminDashboardView({ payload }: { payload: AdminDashboardPayload }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const still = useReducedMotion();

  const ar = payload.actionRequired;

  /**
   * The queue, most urgent first, with the empty rows dropped.
   *
   * A counter reading zero is not information — it is a row you read and
   * discard. Only what is actually waiting appears.
   */
  const queue = [
    {
      label: "Applications with nobody on them",
      count: ar.unassignedApplications,
      href: "/admin/applications?agent=unassigned",
      icon: ClipboardList,
      tone: "danger" as const,
    },
    {
      label: "Follow-ups now overdue",
      count: ar.overdueFollowUps,
      href: "/admin/leads",
      icon: TrendingUp,
      tone: "danger" as const,
    },
    {
      label: "Documents waiting to be checked",
      count: ar.pendingDocuments,
      href: "/admin/applications",
      icon: FileWarning,
      tone: "warning" as const,
    },
    {
      label: "Payments still due",
      count: ar.paymentsDue,
      href: "/admin/payments",
      icon: CreditCard,
      tone: "warning" as const,
    },
    {
      label: "Partner applications to approve",
      count: payload.workload.pendingPartnerApprovals,
      href: "/admin/partner-applications",
      icon: Handshake,
      tone: "warning" as const,
    },
    {
      label: "Messages that did not send",
      count: ar.failedOrConfigMessages,
      href: "/admin/communications",
      icon: ShieldAlert,
      tone: "warning" as const,
    },
  ].filter((row) => row.count > 0);

  const metrics = useMemo(() => {
    const byId = new Map(payload.metrics.map((metric) => [metric.id, metric]));
    return FEATURED_METRICS.map((id) => byId.get(id)).filter(Boolean) as DashboardMetric[];
  }, [payload.metrics]);

  const trends = useMemo<TrendSeries[]>(() => {
    const out: TrendSeries[] = [];
    if (payload.charts.applicationsTrend.length) {
      out.push({
        id: "applications",
        label: "Applications",
        /*
          A literal, not `var(--ds-primary)`. The chart passes this straight
          into SVG `stroke` and `stopColor`, which are presentation ATTRIBUTES
          — browsers do not resolve var() there, only in CSS declarations. The
          value is the one --ds-primary resolves to, and the two have to be
          changed together. Two series need two distinguishable colours, so
          this is data encoding rather than a second interactive colour.
        */
        colour: "#1268e8",
        points: payload.charts.applicationsTrend.map((row) => ({
          label: row.label,
          value: row.applications,
        })),
      });
    }
    if (payload.charts.revenueTrend.length) {
      out.push({
        id: "revenue",
        label: "Revenue",
        /* What --ds-accent resolves to; see the note above. */
        colour: "#b84200",
        money: true,
        points: payload.charts.revenueTrend.map((row) => ({ label: row.label, value: row.revenue })),
      });
    }
    return out;
  }, [payload.charts]);

  const setRange = (preset: string) => {
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    params.set("range", preset);
    params.delete("from");
    params.delete("to");
    startTransition(() => router.push(`/admin?${params.toString()}`));
  };

  const rise = (index: number) =>
    still
      ? {}
      : {
          initial: { opacity: 0, y: 10 },
          animate: { opacity: 1, y: 0 },
          transition: { delay: index * 0.04, type: "spring" as const, stiffness: 420, damping: 34 },
        };

  return (
    <div className="mx-auto max-w-[1400px] pb-10">
      <div className="space-y-4">
        {/* ── One compact bar: where you are, which period, what you can do ── */}
        <motion.header
          {...rise(0)}
          /*
            The only glass on the page. `backdrop-blur` costs a compositor pass
            per scrolled frame, so it earns its place exactly once — on the bar
            that stays put — and nowhere else. The references this was built
            against are not glass either; they are quiet cards.
          */
          className="sticky top-0 z-20 -mx-1 flex flex-col gap-3 rounded-2xl bg-ds-surface/85 px-4 py-3 ring-1 ring-ds-border backdrop-blur-md sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-ds-text-muted">
              {payload.range.label}
            </p>
            <h1 className="truncate text-[17px] font-bold tracking-[-0.01em] text-ds-text-primary">
              {queue.length ? `${queue.length} things need you` : "Nothing is waiting"}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <div className="mr-1 flex gap-1 rounded-full bg-ds-surface-sunken p-0.5">
              {[
                { preset: "today", label: "Today" },
                { preset: "last_7_days", label: "7 days" },
                { preset: "current_month", label: "Month" },
              ].map((option) => (
                <button
                  key={option.preset}
                  type="button"
                  onClick={() => setRange(option.preset)}
                  aria-pressed={payload.range.preset === option.preset}
                  className={cn(
                    "h-8 rounded-full px-3 text-[12px] font-bold transition",
                    payload.range.preset === option.preset
                      ? "bg-ds-primary text-ds-on-primary shadow-ds-sm"
                      : "text-ds-text-muted hover:text-ds-text-primary",
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={pending}
              onClick={() => startTransition(() => router.refresh())}
              aria-label="Refresh"
              className="flex h-9 w-9 items-center justify-center rounded-full text-ds-text-muted ring-1 ring-ds-border transition hover:text-ds-text-primary disabled:opacity-60"
            >
              <RefreshCw className={cn("h-4 w-4", pending && "animate-spin")} />
            </button>
            <Link
              href="/admin/customers/walk-in"
              className="inline-flex h-9 items-center justify-center gap-2 rounded-full bg-ds-primary px-4 text-[13px] font-bold text-ds-on-primary transition hover:bg-ds-primary-hover"
            >
              <UserPlus className="h-4 w-4" />
              <span className="hidden sm:inline">New customer</span>
            </Link>
          </div>
        </motion.header>

        {/* ── What is waiting, as a grid rather than a stack of bars ──────── */}
        <AnimatePresence initial={false}>
          {queue.length ? (
            <motion.section {...rise(1)} className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
              {queue.map((row, index) => {
                const Icon = row.icon;
                return (
                  <motion.div
                    key={row.label}
                    initial={still ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: still ? 0 : 0.04 + index * 0.035 }}
                  >
                    <Link
                      href={row.href}
                      className={cn(
                        "group flex h-full items-center gap-3 rounded-2xl p-4 transition hover:shadow-ds-md",
                        STATUS_TONE_CLASS[row.tone],
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0 opacity-80" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[22px] font-bold leading-none tabular-nums">
                          {row.count}
                        </span>
                        <span className="mt-1 block truncate text-[12.5px] font-semibold opacity-90">
                          {row.label}
                        </span>
                      </span>
                      <ArrowRight
                        className="h-4 w-4 shrink-0 opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-70"
                        aria-hidden="true"
                      />
                    </Link>
                  </motion.div>
                );
              })}
            </motion.section>
          ) : (
            <motion.p
              {...rise(1)}
              className="inline-flex items-center gap-2 rounded-2xl bg-ds-success-soft px-4 py-3 text-[13px] font-bold text-ds-success ring-1 ring-ds-success-border"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              The queue is clear.
            </motion.p>
          )}
        </AnimatePresence>

        {/* ── How the period is going ──────────────────────────────────── */}
        <motion.section {...rise(2)} className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
          {metrics.map((metric, index) => (
            <MetricCard key={metric.id} metric={metric} index={index} still={Boolean(still)} />
          ))}
        </motion.section>

        {/* ── The shape of it ──────────────────────────────────────────── */}
        {trends.length ? (
          <motion.div {...rise(3)}>
            <AdminTrendChart series={trends} />
          </motion.div>
        ) : null}

        {/* ── What actually happened ───────────────────────────────────── */}
        <motion.section {...rise(4)} className="grid gap-3 lg:grid-cols-2">
          <Feed
            title="Latest applications"
            empty="No applications in this period."
            items={payload.widgets.recentApplications.slice(0, 5)}
            failed={payload.widgetStatus.recentApplications === "failed"}
            href="/admin/applications"
          />
          <Feed
            title="Newest customers"
            empty="No new customers in this period."
            items={payload.widgets.recentCustomers.slice(0, 5)}
            failed={payload.widgetStatus.recentCustomers === "failed"}
            href="/admin/customers"
          />
        </motion.section>

        {/* ── Only when something is actually wrong ────────────────────── */}
        <SystemHealth payload={payload} rise={rise(5)} />
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   One number, and which way it moved
   ───────────────────────────────────────────────────────────────────────── */

function MetricCard({
  metric,
  index,
  still,
}: {
  metric: DashboardMetric;
  index: number;
  still: boolean;
}) {
  const { delta } = metric;
  const moved = delta.percent !== null && delta.absolute !== 0;
  const good = delta.absolute > 0 === metric.increaseIsGood;

  return (
    <motion.div
      initial={still ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: still ? 0 : 0.04 + index * 0.035 }}
    >
      <Link
        href={metric.href}
        className="block h-full rounded-2xl bg-ds-surface p-4 ring-1 ring-ds-border transition hover:shadow-ds-md"
      >
        <p className="truncate text-[11px] font-semibold leading-snug text-ds-text-muted">
          {metric.title}
        </p>
        <p className="mt-1.5 text-[26px] font-bold leading-none tracking-[-0.02em] tabular-nums text-ds-text-primary">
          {metric.value}
        </p>
        {moved ? (
          <p
            className={cn(
              "mt-2 inline-flex items-center gap-1 text-[11px] font-bold",
              good ? "text-ds-success" : "text-ds-danger",
            )}
          >
            {delta.absolute > 0 ? (
              <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {/*
              `delta.label` is this same percentage already formatted ("+260%"),
              so rendering it beside this read "260% +260%". Said once.
            */}
            {Math.abs(delta.percent ?? 0)}%
          </p>
        ) : (
          <p className="mt-2 text-[11px] font-medium text-ds-text-muted">{delta.label}</p>
        )}
      </Link>
    </motion.div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   A short list, or an honest reason there is not one
   ───────────────────────────────────────────────────────────────────────── */

function Feed({
  title,
  items,
  empty,
  href,
  failed = false,
}: {
  title: string;
  items: DashboardWidgetItem[];
  empty: string;
  href: string;
  /**
   * The query behind this card did not return. Without this the card shows
   * `empty` instead, which reads as "there is nothing" — the dashboard spent
   * months reporting 237 applications as "No applications in this period"
   * because a rejected query and an empty table looked identical here.
   */
  failed?: boolean;
}) {
  return (
    <div className="rounded-2xl bg-ds-surface p-4 ring-1 ring-ds-border sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-[13px] font-bold text-ds-text-primary">{title}</h2>
        <Link
          href={href}
          className="inline-flex items-center gap-1 text-[12px] font-bold text-ds-primary hover:underline"
        >
          See all
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      {failed ? (
        <div className={cn("rounded-xl px-3 py-4 text-center", STATUS_TONE_CLASS.danger)}>
          <p className="text-[12.5px] font-bold">This list could not be loaded.</p>
          <p className="mt-0.5 text-[11.5px] font-medium opacity-90">
            It does not mean there is nothing here. Refresh to try again.
          </p>
        </div>
      ) : items.length ? (
        <ul className="space-y-0.5">
          {items.map((item) => (
            <li key={item.id}>
              <Link
                href={item.href}
                className="flex items-center gap-3 rounded-xl px-2.5 py-2 transition hover:bg-ds-surface-sunken"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold text-ds-text-primary">
                    {item.title}
                  </span>
                  <span className="block truncate text-[11.5px] text-ds-text-muted">{item.subtitle}</span>
                </span>
                {item.meta ? (
                  <span className="shrink-0 text-[11px] font-semibold text-ds-text-muted">{item.meta}</span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-6 text-center text-[12.5px] font-medium text-ds-text-muted">{empty}</p>
      )}
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   The machinery, only when it needs you
   ───────────────────────────────────────────────────────────────────────── */

function SystemHealth({
  payload,
  rise,
}: {
  payload: AdminDashboardPayload;
  rise: Record<string, unknown>;
}) {
  const health = payload.health;

  /*
    Messages are deliberately NOT here. They are counted in the queue at the
    top of this page, and were counted again here, both linking to the same
    screen — the same fact in two places, which is exactly what makes a
    dashboard feel noisy. This card now holds only what nothing else shows.
  */
  const problems = [
    { label: "Ops alerts open", count: health.openOpsAlerts, href: "/admin/communications" },
    { label: "Automation runs pending", count: health.automationPending, href: "/admin/automation" },
  ].filter((row) => row.count > 0);

  // Nothing wrong and nothing to configure: the card itself is noise.
  if (!problems.length && !payload.alertsSourceError) return null;

  return (
    <motion.section {...rise} className="rounded-2xl bg-ds-surface p-4 ring-1 ring-ds-border sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[13px] font-bold text-ds-text-primary">System</h2>
        <span className="text-[11.5px] font-semibold text-ds-text-muted">
          {health.messagingModeLabel}
        </span>
      </div>

      {payload.alertsSourceError ? (
        <p className={cn("mt-3 rounded-xl px-3 py-2.5 text-[12.5px] font-bold", STATUS_TONE_CLASS.warning)}>
          Alerts could not be read, so this list may be incomplete.
        </p>
      ) : null}

      {problems.length ? (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {problems.map((row) => (
            <li key={row.label}>
              <Link
                href={row.href}
                className="flex items-center gap-2.5 rounded-xl bg-ds-surface-sunken px-3 py-2.5 transition hover:shadow-ds-sm"
              >
                <span className="text-[15px] font-bold tabular-nums text-ds-text-primary">{row.count}</span>
                <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-ds-text-secondary">
                  {row.label}
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-ds-primary" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </motion.section>
  );
}
