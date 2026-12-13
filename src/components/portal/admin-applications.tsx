"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  FileText,
  LoaderCircle,
  MessageCircle,
  Paperclip,
  ReceiptText,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";

import { AdminEmptyState } from "@/components/admin/admin-shell";
import { useToast } from "@/components/providers/toast-provider";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { safeCurrency, safeDateTime } from "@/lib/admin-format";
import { applicationReference } from "@/lib/applications/reference";
import { APPLICATION_STATUS_OPTIONS, getApplicationStatusLabel } from "@/lib/application-status";
import { APPLICATION_VIEWS, type ApplicationViewCounts } from "@/lib/admin/application-views";
import type { AdminApplicationsFilterOptions } from "@/lib/admin-crm";
import type { AdminApplicationRow, PortalUser } from "@/lib/portal-types";
import { cn } from "@/lib/utils";
import { buildAdminCustomerWhatsAppMessage, buildCustomerWhatsAppUrl } from "@/lib/whatsapp";

/**
 * The applications queue.
 *
 * ──────────────────────────────────────────────────────────────────────────
 * WHAT WAS WRONG
 *
 * Three things, in the order they cost time.
 *
 * THE TABS LIED. Each one declared its number in one file and its filter in
 * another, and on production data the two disagreed: "Needs assigning" said
 * 213 and showed 249, "Payment pending" said 177 and showed 170, and "In
 * progress" said 32 and showed NOTHING AT ALL, because it filtered on a
 * status that does not exist in the database. That is fixed in
 * `application-views.ts`, where a view is declared once and both the count
 * and the query come from it.
 *
 * YOU HAD TO OPEN A FILE TO SEE ITS STATE. The card showed a badge and hid
 * everything else — how many documents are attached, whether any were
 * rejected, whether the final one is in — behind a tap into the detail page
 * and a tap back. For a queue of 253 that is the whole morning. The status
 * dropdown was itself behind a "Change status or assign" button, so moving
 * one file forward took three clicks before it took one.
 *
 * EACH APPLICATION WAS A BLOCK. Four stacked lines and a bordered footer, so
 * six filled the screen. The list is the screen here; it should fit.
 *
 * ──────────────────────────────────────────────────────────────────────────
 * WHAT IT IS NOW
 *
 * One row per application, two lines: who and what, then the identifiers you
 * read aloud on the phone. Everything you act on is on the right — the status
 * as a live dropdown, what it is worth, what is attached — so the common job
 * (look, move it forward, go to the next) never leaves this page.
 *
 * The row is the link. The controls sit on top of it and stop the click, so
 * there is no "View" button taking up a column.
 */

const DATE_RANGES = [
  { value: "all", label: "Any time" },
  { value: "today", label: "Today" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
];

type FiltersState = {
  query: string;
  view: string;
  paymentStatus: string;
  agentId: string;
  dateRange: string;
};

/**
 * What the status means at a glance, before anybody reads the word.
 *
 * Four tones only, and they are the four views: money missing, work to do,
 * done, something wrong. A status badge with fifteen colours is a legend you
 * have to learn; four is a thing you absorb.
 */
const STATUS_TONE: Record<string, "unpaid" | "todo" | "done" | "problem"> = {
  draft: "unpaid",
  payment_pending: "unpaid",
  completed: "done",
  delivered: "done",
  payment_failed: "problem",
  rejected: "problem",
  cancelled: "problem",
  refunded: "problem",
  objection: "problem",
};

function toneOf(status: string) {
  return STATUS_TONE[String(status ?? "").trim().toLowerCase()] ?? "todo";
}

const TONE_DOT: Record<string, string> = {
  unpaid: "bg-ds-warning",
  todo: "bg-ds-primary",
  done: "bg-ds-success",
  problem: "bg-ds-danger",
};

const TONE_CHIP: Record<string, string> = {
  unpaid: "bg-ds-warning-soft text-ds-warning ring-ds-warning-border",
  todo: "bg-ds-primary-soft text-ds-primary ring-ds-primary-border",
  done: "bg-ds-success-soft text-ds-success ring-ds-success-border",
  problem: "bg-ds-danger-soft text-ds-danger ring-ds-danger-border",
};

function rowHref(row: AdminApplicationRow) {
  return row.application_id ? `/admin/applications/${row.application_id}` : "/admin/applications";
}

function invoiceHref(row: AdminApplicationRow) {
  return row.invoice_id ? `/invoice/${row.invoice_id}` : rowHref(row);
}

function whatsappHref(row: AdminApplicationRow) {
  return buildCustomerWhatsAppUrl(
    buildAdminCustomerWhatsAppMessage({
      applicationId: row.application_id ?? row.id,
      serviceName: row.service,
      customerName: row.customer_name,
      kind: "general",
    }),
    row.mobile,
  );
}

function pageHref(page: number, filters: FiltersState) {
  const params = new URLSearchParams();
  if (filters.query.trim()) params.set("q", filters.query.trim());
  if (filters.view !== "all") params.set("view", filters.view);
  if (filters.paymentStatus !== "all") params.set("payment", filters.paymentStatus);
  if (filters.agentId !== "all") {
    params.set("agent", filters.agentId === "none" ? "unassigned" : `agent:${filters.agentId}`);
  }
  if (filters.dateRange !== "all") params.set("range", filters.dateRange);
  if (page > 1) params.set("page", String(page));
  const suffix = params.toString();
  return suffix ? `/admin/applications?${suffix}` : "/admin/applications";
}

export function AdminApplications({
  rows,
  agents = [],
  total,
  page,
  pageSize,
  initialSearch = "",
  initialView = "all",
  initialPaymentStatus = "all",
  initialAgentId = "all",
  initialDateRange = "all",
  viewCounts,
  filterOptions,
}: {
  rows: AdminApplicationRow[];
  agents?: PortalUser[];
  total: number;
  page: number;
  pageSize: number;
  initialSearch?: string;
  initialView?: string;
  initialPaymentStatus?: string;
  initialAgentId?: string;
  initialDateRange?: string;
  viewCounts: ApplicationViewCounts;
  filterOptions: AdminApplicationsFilterOptions;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [showMore, setShowMore] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const [filters, setFilters] = useState<FiltersState>({
    query: initialSearch,
    view: initialView || "all",
    paymentStatus: initialPaymentStatus || "all",
    agentId: initialAgentId || "all",
    dateRange: initialDateRange || "all",
  });

  const agentOptions = useMemo(
    () => agents.map((item) => ({ id: item.id, label: item.full_name || item.email || item.agent_code || item.id })),
    [agents],
  );
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const go = (next: FiltersState, nextPage = 1) => {
    setFilters(next);
    startTransition(() => router.push(pageHref(nextPage, next)));
  };

  /*
    "/" puts the cursor in the search box, the way it does in every tool this
    job already uses. Not while you are typing in something else, and not
    while a modifier is held, so it never eats a real keystroke.
  */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const active = document.activeElement as HTMLElement | null;
      if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable)) return;
      event.preventDefault();
      searchRef.current?.focus();
      searchRef.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const extraFilters =
    (filters.paymentStatus !== "all" ? 1 : 0) +
    (filters.dateRange !== "all" ? 1 : 0) +
    (filters.agentId !== "all" ? 1 : 0);

  return (
    <div className="mx-auto max-w-6xl space-y-3.5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[1.45rem] font-extrabold leading-tight tracking-[-0.025em] text-ds-text-primary sm:text-[1.75rem]">
            Applications
          </h1>
          <p className="mt-0.5 text-[12.5px] font-semibold text-ds-text-muted">
            {total.toLocaleString("en-IN")} in this view
            {isPending ? " · loading…" : ""}
          </p>
        </div>
        <Link
          href="/dc-partner/applications/new"
          className={cn(
            "inline-flex h-10 shrink-0 items-center justify-center rounded-xl bg-ds-primary px-4",
            "text-[13px] font-bold text-ds-on-primary",
            "transition-[background-color,transform,box-shadow] duration-200 ease-ds-spring",
            "hover:bg-ds-primary-hover hover:-translate-y-px hover:shadow-ds-md",
            "active:translate-y-0 active:scale-[0.97] motion-reduce:transform-none",
          )}
        >
          New application
        </Link>
      </div>

      {/* ── The views ─────────────────────────────────────────────────────
          Each number is counted from the same status set the tab filters by,
          so pressing one can no longer show a different list than it
          promised. The four after Everything add up to it exactly. */}
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
        {APPLICATION_VIEWS.map((view) => {
          const active = filters.view === view.key;
          const count = viewCounts[view.key] ?? 0;
          return (
            <button
              key={view.key}
              type="button"
              title={view.hint}
              onClick={() => go({ ...filters, view: view.key })}
              aria-pressed={active}
              className={cn(
                "group flex shrink-0 items-baseline gap-1.5 rounded-xl px-3 py-2",
                "ring-1 transition-[background-color,color,box-shadow,transform] duration-200 ease-ds-spring",
                "active:scale-[0.97] motion-reduce:transform-none",
                active
                  ? "bg-ds-primary text-ds-on-primary ring-transparent shadow-ds-sm"
                  : "bg-ds-surface text-ds-text-secondary ring-ds-border hover:bg-ds-surface-sunken hover:ring-ds-border-strong",
              )}
            >
              <span className="text-[15px] font-extrabold leading-none tabular-nums">
                {count.toLocaleString("en-IN")}
              </span>
              <span className={cn("text-[12px] font-bold leading-none", active ? "text-ds-on-primary/80" : "")}>
                {view.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* ── Search ────────────────────────────────────────────────────── */}
      <div className="space-y-2">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            go(filters);
          }}
          className="flex gap-2"
        >
          <label className="relative block min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ds-text-muted"
              aria-hidden="true"
            />
            <input
              ref={searchRef}
              value={filters.query}
              onChange={(event) => setFilters((current) => ({ ...current, query: event.target.value }))}
              /*
                The placeholder names what actually works, because a search
                box that says "Search…" is a guess. A number typed the way it
                appears on a receipt — spaces, +91, dashes — now matches: the
                digits are pulled out and the last ten compared, so
                "700 759 5931" finds the same customer "7007595931" does. It
                used to find nobody.
              */
              placeholder="Name, mobile, reference, service — or paste a payment id"
              aria-label="Search applications"
              className={cn(
                "h-11 w-full rounded-xl bg-ds-surface pl-10 pr-16 text-[13.5px] font-semibold text-ds-text-primary",
                "ring-1 ring-ds-border outline-none transition-[box-shadow] duration-200 ease-ds-spring",
                "placeholder:font-medium placeholder:text-ds-text-muted",
                "focus-visible:ring-2 focus-visible:ring-ds-primary",
              )}
            />
            {filters.query ? (
              <button
                type="button"
                onClick={() => go({ ...filters, query: "" })}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-ds-text-muted transition hover:bg-ds-surface-sunken hover:text-ds-text-primary"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded-md bg-ds-surface-sunken px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-ds-text-muted">
                /
              </kbd>
            )}
          </label>
          <button
            type="button"
            onClick={() => setShowMore((open) => !open)}
            aria-expanded={showMore}
            aria-label="More filters"
            className={cn(
              "relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1",
              "transition-[background-color,color,box-shadow,transform] duration-200 ease-ds-spring",
              "active:scale-90 motion-reduce:transform-none",
              showMore || extraFilters
                ? "bg-ds-primary text-ds-on-primary ring-transparent"
                : "bg-ds-surface text-ds-text-secondary ring-ds-border hover:bg-ds-surface-sunken",
            )}
          >
            <SlidersHorizontal className="h-4 w-4" />
            {extraFilters && !showMore ? (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-ds-accent px-1 text-[10px] font-extrabold text-ds-on-accent">
                {extraFilters}
              </span>
            ) : null}
          </button>
        </form>

        {showMore ? (
          <div className="grid gap-2 rounded-xl bg-ds-surface p-2.5 ring-1 ring-ds-border sm:grid-cols-3">
            <Select
              value={filters.paymentStatus}
              onValueChange={(value) => go({ ...filters, paymentStatus: value })}
              disabled={isPending}
            >
              <SelectTrigger aria-label="Payment" className="h-10">
                <SelectValue placeholder="Any payment" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Any payment</SelectItem>
                {filterOptions.paymentStatuses.map((item) => (
                  <SelectItem key={item} value={item}>
                    {item.replace(/_/g, " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={filters.agentId}
              onValueChange={(value) => go({ ...filters, agentId: value })}
              disabled={isPending}
            >
              <SelectTrigger aria-label="Assigned to" className="h-10">
                <SelectValue placeholder="Anyone" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Anyone</SelectItem>
                <SelectItem value="none">Nobody yet</SelectItem>
                {agentOptions.map((agent) => (
                  <SelectItem key={agent.id} value={agent.id}>
                    {agent.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={filters.dateRange}
              onValueChange={(value) => go({ ...filters, dateRange: value })}
              disabled={isPending}
            >
              <SelectTrigger aria-label="When" className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DATE_RANGES.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}

        {filters.query || extraFilters ? (
          <button
            type="button"
            onClick={() => go({ query: "", view: filters.view, paymentStatus: "all", agentId: "all", dateRange: "all" })}
            className="inline-flex items-center gap-1.5 rounded-full bg-ds-surface-sunken px-3 py-1 text-[11.5px] font-bold text-ds-text-secondary transition hover:text-ds-text-primary"
          >
            <X className="h-3 w-3" />
            Clear search and filters
          </button>
        ) : null}
      </div>

      {/* ── The queue ─────────────────────────────────────────────────── */}
      {rows.length ? (
        <ul
          className={cn(
            "divide-y divide-ds-border overflow-hidden rounded-2xl bg-ds-surface ring-1 ring-ds-border",
            isPending && "opacity-60 transition-opacity",
          )}
        >
          {rows.map((row) => (
            <ApplicationRow key={row.id} row={row} agents={agentOptions} />
          ))}
        </ul>
      ) : (
        <AdminEmptyState
          title="Nothing here"
          description="No application matches this view. Try another tab above, or clear the search."
        />
      )}

      {totalPages > 1 ? (
        <nav className="flex items-center justify-between gap-3 pt-0.5" aria-label="Pages">
          <Link
            href={pageHref(Math.max(1, page - 1), filters)}
            aria-disabled={page <= 1}
            className={cn(
              "inline-flex h-10 items-center gap-1.5 rounded-xl px-3.5 text-[12.5px] font-bold ring-1 transition-[background-color,transform] duration-200 ease-ds-spring",
              page <= 1
                ? "pointer-events-none opacity-40 ring-ds-border"
                : "bg-ds-surface text-ds-text-primary ring-ds-border hover:bg-ds-surface-sunken active:scale-[0.97]",
            )}
          >
            <ChevronLeft className="h-4 w-4" />
            Back
          </Link>
          <span className="text-[12px] font-bold text-ds-text-muted tabular-nums">
            Page {page} of {totalPages}
          </span>
          <Link
            href={pageHref(Math.min(totalPages, page + 1), filters)}
            aria-disabled={page >= totalPages}
            className={cn(
              "inline-flex h-10 items-center gap-1.5 rounded-xl px-3.5 text-[12.5px] font-bold ring-1 transition-[background-color,transform] duration-200 ease-ds-spring",
              page >= totalPages
                ? "pointer-events-none opacity-40 ring-ds-border"
                : "bg-ds-surface text-ds-text-primary ring-ds-border hover:bg-ds-surface-sunken active:scale-[0.97]",
            )}
          >
            Next
            <ChevronRight className="h-4 w-4" />
          </Link>
        </nav>
      ) : null}
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   One application
   ───────────────────────────────────────────────────────────────────────── */

/**
 * One row, two lines, everything you act on without opening it.
 *
 * The row is the link; the status dropdown and the two icon buttons sit on
 * top of it and stop the click, so there is no "View" column and no footer.
 */
function ApplicationRow({
  row,
  agents,
}: {
  row: AdminApplicationRow;
  agents: { id: string; label: string }[];
}) {
  const router = useRouter();
  const { success, error } = useToast();
  const [saving, setSaving] = useState<null | "status" | "agent">(null);
  /*
    The dropdown shows what you just chose, immediately, while the request is
    still in flight. Without this the select snaps back to the old value for
    as long as the round trip takes and it reads as "it did not work".
  */
  const [optimisticStatus, setOptimisticStatus] = useState<string | null>(null);

  const status = optimisticStatus ?? row.application_status;
  const tone = toneOf(status);
  const amount = row.total_amount || row.payment_amount || 0;
  const reference = applicationReference(row);
  const whatsapp = whatsappHref(row);

  const documents = row.document_count ?? 0;
  const finals = row.final_document_count ?? 0;
  const rejected = row.rejected_document_count ?? 0;

  /**
   * Move it forward, or hand it to somebody, without leaving the list.
   *
   * One request either way. A second change is blocked while one is in
   * flight, because two PATCHes racing on the same row land in whichever
   * order the network feels like.
   */
  const patch = async (field: "status" | "agent", value: string) => {
    if (saving) return;
    const target = row.application_id ?? row.id;
    if (field === "status") setOptimisticStatus(value);
    setSaving(field);
    try {
      const response = await fetch(`/api/admin/applications/${target}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(field === "status" ? { status: value } : { assignedAgentId: value || null }),
      });
      if (!response.ok) {
        const json = (await response.json().catch(() => ({}))) as { message?: string };
        throw new Error(json.message || "Could not save.");
      }
      success(field === "status" ? `Moved to ${getApplicationStatusLabel(value)}.` : "Assigned.");
      router.refresh();
    } catch (caught) {
      // Put the row back to the truth rather than leaving a lie on screen.
      if (field === "status") setOptimisticStatus(null);
      error(caught instanceof Error ? caught.message : "Could not save.");
    } finally {
      setSaving(null);
    }
  };

  return (
    <li className="group relative transition-colors duration-200 ease-ds-spring hover:bg-ds-surface-sunken">
      <Link href={rowHref(row)} className="block px-3 py-2.5 sm:px-4">
        {/*
          The gutter the controls sit in.

          From `sm` up the controls are pinned to the right so the whole row
          stays one link, which means the text has to be told where to stop.
          Each step is the measured width of what is actually visible there:
          the amount at sm, the document pill at md, the assign select at lg.
          Measured in Chromium at five widths rather than guessed — the first
          guess was 68px short at every breakpoint and ran the service name
          under the status chip.

          There is no gutter below `sm`: on a phone the controls would take
          224px of a 390px row, so they sit on their own line underneath
          instead of squeezing the name into a third of the width.
        */}
        <div className="flex min-w-0 items-start gap-2.5 sm:pr-[19.5rem] md:pr-[24.5rem] lg:pr-[31.5rem]">
          <span
            className={cn("mt-[0.4rem] h-2 w-2 shrink-0 rounded-full", TONE_DOT[tone])}
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-baseline gap-2">
              <span className="truncate text-[13.5px] font-extrabold leading-tight text-ds-text-primary">
                {row.customer_name || "Customer"}
              </span>
              <span className="hidden truncate text-[12px] font-semibold text-ds-text-secondary sm:block">
                {row.service}
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold text-ds-text-muted">
              <span className="font-mono tracking-tight text-ds-primary">{reference}</span>
              {row.mobile ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{row.mobile}</span>
                </>
              ) : null}
              <span aria-hidden="true">·</span>
              <span>{safeDateTime(row.created_at)}</span>
              <span className="truncate sm:hidden">· {row.service}</span>
            </div>
          </div>
        </div>
      </Link>

      {/* ── Everything you act on, without opening it ──────────────────── */}
      <div
        className={cn(
          "pointer-events-none flex items-center gap-2",
          "px-3 pb-2.5 pt-0",
          "sm:absolute sm:right-4 sm:top-1/2 sm:-translate-y-1/2 sm:px-0 sm:pb-0",
        )}
      >
        {/* What it is worth, and whether that money arrived. */}
        <div className="pointer-events-auto hidden text-right sm:block">
          {amount ? (
            <div className="text-[13px] font-extrabold leading-none text-ds-text-primary tabular-nums">
              {safeCurrency(amount)}
            </div>
          ) : null}
          {row.payment_status ? (
            <div className="mt-0.5 text-[10.5px] font-bold capitalize leading-none text-ds-text-muted">
              {row.payment_status.replace(/_/g, " ")}
            </div>
          ) : null}
        </div>

        {/*
          What is attached, outside the file.

          "4 documents, 1 of them the final one" used to be two taps away, so
          the only way to know whether a customer actually has their
          certificate was to open all 253. A completed application without a
          final document is NOT flagged as wrong here — PR #239 made the final
          document optional for completion, and this list is not the place to
          re-litigate that. A REJECTED document is flagged, because that one
          is unambiguous: somebody has to re-upload something.
        */}
        <div
          className="pointer-events-auto hidden items-center gap-1 rounded-lg bg-ds-surface-sunken px-2 py-1 ring-1 ring-ds-border md:flex"
          title={`${documents} document${documents === 1 ? "" : "s"}${finals ? `, ${finals} final` : ""}${rejected ? `, ${rejected} rejected` : ""}`}
        >
          <Paperclip className="h-3 w-3 text-ds-text-muted" aria-hidden="true" />
          <span className="text-[11px] font-extrabold text-ds-text-secondary tabular-nums">{documents}</span>
          {finals ? (
            <span className="ml-0.5 rounded bg-ds-success-soft px-1 text-[10px] font-extrabold text-ds-success tabular-nums">
              {finals} final
            </span>
          ) : null}
          {rejected ? (
            <span className="ml-0.5 inline-flex items-center gap-0.5 rounded bg-ds-danger-soft px-1 text-[10px] font-extrabold text-ds-danger tabular-nums">
              <CircleAlert className="h-2.5 w-2.5" aria-hidden="true" />
              {rejected}
            </span>
          ) : null}
        </div>

        {/*
          Move it forward from here.

          A native select on purpose: it opens instantly, it is reachable by
          keyboard without any work, and on a phone it is the operating
          system's own picker rather than a list this page has to re-invent.
        */}
        <div className="pointer-events-auto relative">
          <select
            value={status}
            disabled={saving !== null}
            aria-label={`Status of ${row.customer_name || "this application"}`}
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => patch("status", event.target.value)}
            className={cn(
              "h-8 w-[8.75rem] cursor-pointer appearance-none truncate rounded-lg pl-2 pr-6 text-[11px] font-extrabold ring-1",
              "outline-none transition-[background-color,box-shadow] duration-200 ease-ds-spring",
              "focus-visible:ring-2 focus-visible:ring-ds-primary disabled:opacity-60",
              TONE_CHIP[tone],
            )}
          >
            {APPLICATION_STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
            {/*
              A status the database holds but the dropdown never offered —
              `payment_failed` is on seven live applications. Without this the
              select would silently show the first option instead, and saving
              would change a status nobody meant to touch.
            */}
            {APPLICATION_STATUS_OPTIONS.some((option) => option.value === status) ? null : (
              <option value={status}>{getApplicationStatusLabel(status)}</option>
            )}
          </select>
          <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2">
            {saving === "status" ? (
              <LoaderCircle className="h-3 w-3 animate-spin" />
            ) : (
              <svg viewBox="0 0 10 6" className="h-2 w-2 fill-current opacity-60" aria-hidden="true">
                <path d="M0 0h10L5 6z" />
              </svg>
            )}
          </span>
        </div>

        {/*
          Who is on it, and the two ways to reach out.

          All three rest at 70% and come up when the row is under the pointer
          or holds focus, so a list of twenty-five is not seventy-five
          competing controls.

          Assignment is here rather than beside the status on purpose: 249 of
          253 live applications have nobody on them, because this shop is one
          counter. It would be the widest control on the row for the rarest
          action. It stays ON the row, though — the whole point of this screen
          is doing the work without opening the file, and pushing assignment
          into the detail page would walk that back for the few rows that use
          it.
        */}
        <div className="pointer-events-auto flex items-center gap-1 opacity-70 transition-opacity duration-200 group-hover:opacity-100 focus-within:opacity-100">
          <label className="hidden lg:block">
            <span className="sr-only">{`Assign ${row.customer_name || "this application"}`}</span>
            <select
              value={row.agent_id ?? ""}
              disabled={saving !== null}
              onClick={(event) => event.stopPropagation()}
              onChange={(event) => patch("agent", event.target.value)}
              title={row.agent_name ? `Assigned to ${row.agent_name}` : "Nobody assigned"}
              className={cn(
                "h-8 w-[6.5rem] cursor-pointer truncate rounded-lg bg-ds-surface-sunken px-2 text-[11px] font-bold ring-1 ring-ds-border",
                "outline-none transition-[box-shadow] duration-200 ease-ds-spring",
                "focus-visible:ring-2 focus-visible:ring-ds-primary disabled:opacity-60",
                row.agent_name ? "text-ds-text-secondary" : "text-ds-text-muted",
              )}
            >
              <option value="">Nobody assigned</option>
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.label}
                </option>
              ))}
            </select>
          </label>
          {whatsapp ? (
            <a
              href={whatsapp}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Message ${row.customer_name || "the customer"} on WhatsApp`}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-ds-success-soft text-ds-success transition-transform duration-200 ease-ds-spring hover:scale-110 active:scale-95 motion-reduce:transform-none"
            >
              <MessageCircle className="h-3.5 w-3.5" />
            </a>
          ) : (
            <span
              title="No mobile number on this application"
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-ds-surface-sunken text-ds-disabled-text"
            >
              <MessageCircle className="h-3.5 w-3.5" />
            </span>
          )}
          <Link
            href={invoiceHref(row)}
            aria-label={row.invoice_id ? "Open the invoice" : "Generate an invoice"}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-ds-surface-sunken text-ds-primary transition-transform duration-200 ease-ds-spring hover:scale-110 active:scale-95 motion-reduce:transform-none"
          >
            {row.invoice_id ? <ReceiptText className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
          </Link>
        </div>
      </div>
    </li>
  );
}
