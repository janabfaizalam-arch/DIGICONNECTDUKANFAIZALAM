"use client";

import { Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { STATUS_TONE_CLASS, type StatusTone } from "@/lib/admin/status-tone";
import { cn } from "@/lib/utils";

/**
 * What has been queued, what went, and what did not.
 *
 * This lived under Communications, a different corner of the panel from the
 * screen that queues the messages — so after pressing Send there was nowhere
 * in sight that said whether anything had happened. It is now the pane next
 * to the one that sent it.
 */

/** One row as /api/admin/communications returns it. */
type OutboxRow = {
  id: string;
  status: string;
  purpose: string | null;
  eventType: string;
  /** Masked by the API — the panel never holds a full number it only lists. */
  recipientMasked: string;
  createdAt: string;
  attemptCount: number;
  failureSummary: string | null;
};

/**
 * What a status means for the person waiting — named as a tone, not a colour.
 *
 * The colours themselves live in STATUS_TONE_CLASS. Spelling them out here
 * would be a second place to change green, which is how a panel ends up with
 * two greens.
 */
const TONE: Record<string, StatusTone> = {
  sent: "success",
  delivered: "success",
  read: "success",
  queued: "info",
  processing: "info",
  retryable: "warning",
  configuration_required: "warning",
  failed: "danger",
  cancelled: "neutral",
  suppressed: "neutral",
};

const FILTERS = ["all", "queued", "sent", "failed"] as const;
type Filter = (typeof FILTERS)[number];

export function OutboxPanel() {
  const [rows, setRows] = useState<OutboxRow[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ pageSize: "50" });
      if (filter !== "all") params.set("status", filter);
      const response = await fetch(`/api/admin/communications?${params}`, { cache: "no-store" });
      const data = (await response.json()) as { ok?: boolean; error?: string; items?: OutboxRow[] };
      if (!response.ok || !data.ok) {
        setError(data.error || "The outbox could not be read.");
        setRows([]);
        return;
      }
      setRows(data.items ?? []);
    } catch {
      setError("Could not reach the server.");
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void load();
    // Sending is immediate now, so a message queued a second ago should
    // appear as sent without the operator reaching for the refresh button.
    const timer = setInterval(() => void load(), 15_000);
    return () => clearInterval(timer);
  }, [load]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-ds-border bg-ds-surface px-4 py-2.5">
        {FILTERS.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setFilter(option)}
            className={cn(
              "rounded-full px-3 py-1 text-xs font-bold capitalize transition",
              filter === option
                ? "bg-ds-primary text-ds-on-primary"
                : "bg-ds-surface-sunken text-ds-text-secondary hover:bg-ds-surface-elevated",
            )}
          >
            {option}
          </button>
        ))}
        <button
          type="button"
          onClick={() => void load()}
          className="ml-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold text-ds-text-secondary hover:bg-ds-surface-sunken"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Refresh
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {error ? (
          <p className={cn("rounded-xl p-3 text-sm", STATUS_TONE_CLASS.danger)}>{error}</p>
        ) : rows.length === 0 && !loading ? (
          <p className="text-sm text-ds-text-muted">
            {filter === "all" ? "Nothing in the outbox." : `Nothing ${filter}.`}
          </p>
        ) : (
          <ul className="space-y-1.5">
            {rows.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center gap-2 rounded-xl border border-ds-border bg-ds-surface px-3 py-2"
              >
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[11px] font-bold",
                    STATUS_TONE_CLASS[TONE[row.status] ?? "neutral"],
                  )}
                >
                  {row.status}
                </span>
                <span className="font-mono text-xs text-ds-text-primary">{row.recipientMasked || "—"}</span>
                <span className="text-xs text-ds-text-secondary">{row.purpose ?? row.eventType}</span>
                {row.failureSummary ? (
                  <span className="basis-full text-xs text-ds-danger">{row.failureSummary}</span>
                ) : null}
                <span className="ml-auto text-[11px] text-ds-text-muted">
                  {row.createdAt ? new Date(row.createdAt).toLocaleString("en-IN") : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
