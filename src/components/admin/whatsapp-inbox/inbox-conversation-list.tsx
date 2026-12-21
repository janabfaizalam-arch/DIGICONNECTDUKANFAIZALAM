"use client";

import { useEffect, useMemo, useRef } from "react";
import {
  FileText,
  Filter,
  Image as ImageIcon,
  Loader2,
  Mic,
  RefreshCw,
  Search,
  User,
  Video,
  X,
} from "lucide-react";

import type { InboxConversationSummary, InboxFilter } from "@/lib/whatsapp/inbox-ops";
import { CONVERSATION_STATUS_TONE } from "@/lib/admin/whatsapp-workspace";
import { STATUS_TONE_CLASS, toneFrom } from "@/lib/admin/status-tone";
import { cn } from "@/lib/utils";

const FILTER_TABS: { id: InboxFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "unread", label: "Unread" },
  { id: "open", label: "Open" },
  { id: "pending", label: "Pending" },
  { id: "resolved", label: "Resolved" },
];

function formatTime(timestamp: string): string {
  if (!timestamp) return "";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";

  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMinutes = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMinutes / 60);

  if (diffMinutes < 1) return "Just now";
  if (diffMinutes < 60) return `${diffMinutes}m`;
  if (diffHours < 24 && date.getDate() === now.getDate()) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  if (diffHours < 48) return "Yesterday";
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

/**
 * Names the system invents when nobody told it one.
 *
 * A row headed "WhatsApp Customer" identifies nobody, so for these the number
 * becomes the title — which is what the phone app does for a stranger. A real
 * name beats a number, and a placeholder beats neither.
 */
const PLACEHOLDER_NAMES = new Set(["whatsapp customer", "customer", "unknown", "unknown customer"]);

function rowTitle(name: string, phone: string): string {
  const trimmed = String(name ?? "").trim();
  if (trimmed && !PLACEHOLDER_NAMES.has(trimmed.toLowerCase())) return trimmed;
  const digits = String(phone ?? "").replace(/\D/g, "").slice(-10);
  return digits ? `+91 ${digits}` : trimmed || "Unknown";
}

/**
 * The attachment marker on a preview line.
 *
 * One muted colour, not four. These were blue, amber, emerald and purple —
 * four hues in a 14px glyph, next to a status chip that also carries colour,
 * so the row had five things competing to be noticed and the unread count,
 * the only one that matters, lost. The icon's job is to say "this is a photo,
 * not a sentence"; the shape already does that.
 */
function previewIcon(text: string) {
  const className = "h-3.5 w-3.5 flex-shrink-0 text-ds-text-muted";
  if (text.startsWith("[Image")) return <ImageIcon className={className} />;
  if (text.startsWith("[Document")) return <FileText className={className} />;
  if (text.startsWith("[Voice") || text.startsWith("[Audio")) return <Mic className={className} />;
  if (text.startsWith("[Video")) return <Video className={className} />;
  return null;
}

export function InboxConversationList({
  conversations,
  activeId,
  onSelect,
  filter,
  onFilterChange,
  searchQuery,
  onSearchChange,
  totalUnread,
  loading,
  onRefresh,
  total,
  hasMore,
  loadingMore,
  onLoadMore,
}: {
  conversations: InboxConversationSummary[];
  activeId: string | null;
  onSelect: (conv: InboxConversationSummary) => void;
  filter: InboxFilter;
  onFilterChange: (f: InboxFilter) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  totalUnread: number;
  loading: boolean;
  onRefresh: () => void;
  /** How many conversations match the current filter, not how many are loaded. */
  total: number;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
}) {
  const filteredConversations = useMemo(() => {
    return conversations;
  }, [conversations]);

  /*
    Older chats load as you reach the bottom of the list.

    Before this, the list asked for 50 conversations and never asked again, so
    with 189 of them the oldest 139 could not be reached at all — and every new
    chat pushed one more out of sight. Nothing was ever deleted; the screen
    simply had no way to show it, which from the outside looks exactly like a
    chat disappearing.

    200px of slack rather than the exact bottom: a list that only loads once
    the scrollbar is pinned always shows a gap before the next rows arrive.
  */
  const scrollRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef(onLoadMore);
  loadMoreRef.current = onLoadMore;
  const canLoadRef = useRef(false);
  canLoadRef.current = hasMore && !loadingMore && !loading;

  /*
    A native listener, not React's `onScroll`.

    The JSX prop is the obvious way to write this and it did not fire: the
    element scrolled, a listener added by hand saw the event, and React's
    handler never ran. `scroll` does not bubble, which is why it is the one
    event where the synthetic system is worth stepping around rather than
    debugging. Measured in Chromium against a 189-row list — with the prop the
    list stayed at 50 rows through forty wheel events; with this it pages.

    `passive` because the handler never calls preventDefault, and the browser
    can then keep scrolling smooth instead of waiting on it.
  */
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const onScroll = () => {
      if (!canLoadRef.current) return;
      if (el.scrollHeight - el.scrollTop - el.clientHeight < 200) loadMoreRef.current();
    };

    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div className="flex h-full flex-col border-r border-ds-border bg-ds-surface">
      {/*
        The header floats; the list passes under it.

        That is the whole reason it is glass rather than a solid bar: a blur
        over a static background is just a grey panel, but a blur with rows
        sliding beneath it tells you, without a shadow or a line, which layer
        is on top. `sticky` is what puts the rows under it in the first place.
      */}
      <div className="ds-glass sticky top-0 z-20 space-y-2.5 border-b border-ds-glass-hairline p-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold tracking-tight text-ds-text-primary">Chats</h2>
            {totalUnread > 0 && (
              <span className="inline-flex items-center justify-center rounded-full bg-ds-success px-2 py-0.5 text-[11px] font-bold text-white tabular-nums">
                {totalUnread} new
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="ds-pressable ds-focusable inline-flex h-8 w-8 items-center justify-center rounded-full text-ds-text-muted hover:bg-ds-surface-sunken hover:text-ds-text-primary disabled:opacity-50"
            title="Refresh conversations"
            aria-label="Refresh conversations"
          >
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
          </button>
        </div>

        {/*
          A pill, not a box. A full-radius field beside full-radius filter
          chips is one shape repeated; a 8px-radius box above them is two
          shapes arguing, which is most of what made this header look busy.
        */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ds-text-muted" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search name, phone, or text..."
            className="ds-focusable h-9 w-full rounded-full border border-ds-border bg-ds-surface-sunken pl-9 pr-9 text-xs text-ds-text-primary transition-colors duration-ds-fast ease-ds placeholder:text-ds-text-muted focus:border-ds-primary focus:bg-ds-surface focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Clear search"
              className="ds-pressable ds-focusable absolute right-1.5 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-ds-text-muted hover:bg-ds-border hover:text-ds-text-primary"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5 text-[11px]">
          {FILTER_TABS.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onFilterChange(tab.id)}
                aria-pressed={active}
                className={cn(
                  "ds-pressable ds-focusable whitespace-nowrap rounded-full px-3 py-1 font-semibold",
                  active
                    ? "bg-ds-primary text-ds-on-primary shadow-ds-sm"
                    : "border border-ds-border bg-ds-surface text-ds-text-secondary hover:bg-ds-surface-sunken hover:text-ds-text-primary",
                )}
              >
                {tab.label}
                {tab.id === "unread" && totalUnread > 0 && ` (${totalUnread})`}
              </button>
            );
          })}
        </div>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto">
        {loading && conversations.length === 0 ? (
          <div className="space-y-3 p-4">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="flex animate-pulse items-center gap-3">
                <div className="h-10 w-10 rounded-full bg-ds-surface-sunken" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3 w-28 rounded-full bg-ds-surface-sunken" />
                  <div className="h-2.5 w-44 rounded-full bg-ds-surface-sunken" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredConversations.length === 0 ? (
          <div className="p-8 text-center">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-ds-surface-sunken text-ds-text-muted">
              <Filter className="h-5 w-5" />
            </div>
            <p className="mt-2 text-xs font-semibold text-ds-text-primary">No conversations found</p>
            <p className="mt-1 text-[11px] text-ds-text-muted">
              {searchQuery ? "Try a different search query" : "Customer messages will appear here"}
            </p>
          </div>
        ) : (
          filteredConversations.map((conv) => {
            const isSelected = activeId === conv.id;
            const hasUnread = conv.unreadCount > 0;
            const icon = previewIcon(conv.lastMessage);

            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => onSelect(conv)}
                aria-current={isSelected ? "true" : undefined}
                className={cn(
                  // The inset ring is the row divider. A `divide-y` on the
                  // parent draws a line under the selected row too, straight
                  // across its tint, which is the one place a hairline reads
                  // as a crack rather than a separator.
                  "ds-pressable ds-pressable-row ds-focusable relative flex w-full select-none items-center gap-3 px-3 py-2.5 text-left shadow-[inset_0_-1px_0_var(--ds-border)]",
                  isSelected
                    ? "bg-ds-primary-soft"
                    : hasUnread
                      ? "bg-ds-surface-sunken/60 hover:bg-ds-surface-sunken"
                      : "hover:bg-ds-surface-sunken/70",
                )}
              >
                {/*
                  The selected marker is drawn, not inset.

                  It was `border-l-4`, which takes 4px out of the row's width
                  and shifts every child 4px right the moment you tap it —
                  a whole row of text twitching sideways on selection.
                */}
                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-1 left-0 w-1 rounded-r-full bg-ds-primary"
                  />
                )}

                <div
                  className={cn(
                    "flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold",
                    hasUnread
                      ? "bg-ds-success text-white"
                      : "bg-ds-surface-sunken text-ds-text-secondary ring-1 ring-ds-border",
                  )}
                >
                  {conv.customerName
                    ? conv.customerName.slice(0, 2).toUpperCase()
                    : <User className="h-5 w-5" />}
                </div>

                {/*
                  Two lines, the way the phone app has two: who it is and
                  when, then what they said. It was three — the number had a
                  line of its own between them — and four chats filled a phone
                  screen where the real app fits eight.
                */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className={cn(
                        "truncate text-sm text-ds-text-primary",
                        hasUnread ? "font-bold" : "font-semibold",
                      )}
                    >
                      {rowTitle(conv.customerName, conv.phoneNumber)}
                    </span>
                    <span
                      className={cn(
                        "flex-shrink-0 text-[11px] tabular-nums",
                        // Unread turns the time green, as it does in the app:
                        // the whole row says "new" without being read.
                        hasUnread ? "font-bold text-ds-success" : "text-ds-text-muted",
                      )}
                    >
                      {formatTime(conv.lastMessageAt)}
                    </span>
                  </div>

                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <p
                      className={cn(
                        "flex min-w-0 items-center gap-1 truncate text-xs",
                        hasUnread ? "font-medium text-ds-text-secondary" : "text-ds-text-muted",
                      )}
                    >
                      {icon}
                      <span className="truncate">{conv.lastMessage || "No messages yet"}</span>
                    </p>

                    <span className="flex flex-shrink-0 items-center gap-1.5">
                      {conv.adSource && (
                        <span
                          className="truncate rounded-full bg-ds-accent-soft px-1.5 text-[11px] font-semibold text-ds-accent"
                          title={`Ad se aaya: ${conv.adSource.adName}`}
                        >
                          Ad
                        </span>
                      )}
                      {conv.status !== "open" && (
                        <span
                          className={cn(
                            "rounded-full px-1.5 text-[11px] font-semibold uppercase",
                            STATUS_TONE_CLASS[toneFrom(CONVERSATION_STATUS_TONE, conv.status)],
                          )}
                        >
                          {conv.status}
                        </span>
                      )}
                      {hasUnread && (
                        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-ds-success px-1.5 text-[11px] font-bold tabular-nums text-white">
                          {conv.unreadCount}
                        </span>
                      )}
                    </span>
                  </div>
                </div>
              </button>
            );
          })
        )}

        {/*
          The button is the fallback, not the mechanism. Scrolling loads the
          next page on its own; this is here for a short list that cannot be
          scrolled, for a keyboard, and so the count is stated rather than
          left to be inferred from a list that keeps growing.
        */}
        {filteredConversations.length > 0 && (
          <div className="flex flex-col items-center gap-1.5 px-3 py-4 text-[11px] text-ds-text-muted">
            {hasMore ? (
              <button
                type="button"
                onClick={onLoadMore}
                disabled={loadingMore}
                className="ds-pressable ds-focusable inline-flex items-center gap-1.5 rounded-full border border-ds-border bg-ds-surface px-3 py-1 font-semibold text-ds-text-secondary hover:bg-ds-surface-sunken hover:text-ds-text-primary disabled:opacity-60"
              >
                {loadingMore && <Loader2 className="h-3 w-3 animate-spin" />}
                {loadingMore ? "Loading..." : "Load older chats"}
              </button>
            ) : null}
            <span className="tabular-nums">
              {hasMore
                ? `Showing ${filteredConversations.length} of ${total}`
                : `All ${filteredConversations.length} chat${filteredConversations.length === 1 ? "" : "s"}`}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
