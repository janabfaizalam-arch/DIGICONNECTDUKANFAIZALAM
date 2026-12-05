"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { CornerDownLeft, LoaderCircle, Search, X } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";

import { searchScreens } from "@/lib/admin/screen-search";
import { cn } from "@/lib/utils";

type SearchResult = { id: string; title: string; subtitle: string; href: string };
type SearchGroup = { type: string; label: string; results: SearchResult[] };

/**
 * One box for both questions: which record, and which screen.
 *
 * It used to answer only the first. It searched applications, customers,
 * partners, payments and invoices and knew nothing about the 62 screens, so
 * typing what you wanted to DO returned records that happened to contain the
 * word, or nothing at all. With 97 routes in this panel, finding beats
 * browsing — and there was no way to find a screen.
 *
 * Screens are resolved in the browser from the nav, so they appear on the
 * first keystroke while the record search is still in flight. They are listed
 * first for the same reason: an answer you already have beats one you are
 * waiting for.
 */
export function AdminGlobalSearch({
  className,
  autoFocus,
  placeholder = "Search screens, applications, customers…",
}: {
  className?: string;
  autoFocus?: boolean;
  placeholder?: string;
}) {
  const router = useRouter();
  const inputId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [groups, setGroups] = useState<SearchGroup[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  /* No network call, so this is ready before the first response arrives. */
  const screens = useMemo(() => (query.trim().length >= 2 ? searchScreens(query) : []), [query]);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  useEffect(() => {
    function onDocClick(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  /*
    Ctrl/Cmd+K from anywhere, and Escape to leave. The panel has 97 screens
    and the search sits in a header that scrolls; reaching for it with the
    mouse every time is the difference between a search people use and one
    they forget is there.
  */
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
        return;
      }
      if (event.key === "Escape" && document.activeElement === inputRef.current) {
        setOpen(false);
        inputRef.current?.blur();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setGroups([]);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setOpen(true);
    const handle = window.setTimeout(async () => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const res = await fetch(`/api/admin/search?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
          credentials: "same-origin",
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Search failed");
        setGroups(Array.isArray(data.groups) ? data.groups : []);
        setError(null);
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        setGroups([]);
        setError(err instanceof Error ? err.message : "Search failed");
      } finally {
        setLoading(false);
      }
    }, 280);

    return () => window.clearTimeout(handle);
  }, [query]);

  const close = useCallback(() => setOpen(false), []);
  const records = groups.reduce((n, g) => n + g.results.length, 0);
  const total = records + screens.length;

  return (
    <div ref={rootRef} className={cn("relative w-full max-w-md", className)}>
      <label htmlFor={inputId} className="sr-only">
        Search screens and records
      </label>
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ds-text-muted"
        aria-hidden
      />
      <input
        ref={inputRef}
        id={inputId}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onFocus={() => query.trim().length >= 2 && setOpen(true)}
        placeholder={placeholder}
        className="h-10 w-full truncate rounded-full bg-ds-surface-sunken pl-9 pr-16 text-xs font-medium text-ds-text-secondary outline-none ring-1 ring-ds-border transition placeholder:truncate focus:bg-ds-surface focus:ring-2 focus:ring-ds-primary"
        autoComplete="off"
      />
      {query ? (
        <button
          type="button"
          aria-label="Clear search"
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-ds-text-muted hover:bg-ds-surface-sunken hover:text-ds-text-primary"
          onClick={() => {
            setQuery("");
            setGroups([]);
            setOpen(false);
          }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : (
        // Only when the box is empty, so it never covers what is being typed.
        <kbd
          aria-hidden
          className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded bg-ds-surface px-1.5 py-0.5 text-[10px] font-bold text-ds-text-muted ring-1 ring-ds-border sm:block"
        >
          ⌘K
        </kbd>
      )}

      {open && query.trim().length >= 2 ? (
        <div className="absolute left-0 right-0 top-[calc(100%+0.4rem)] z-50 max-h-[min(28rem,70vh)] overflow-y-auto rounded-2xl bg-ds-surface p-2 ring-1 ring-ds-border shadow-ds-lg">
          <div className="space-y-2">
            {screens.length ? (
              <div>
                <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-ds-text-muted">
                  Screens
                </p>
                <ul className="space-y-0.5">
                  {screens.map((screen) => (
                    <li key={screen.href}>
                      <Link
                        href={screen.href}
                        className="group flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-ds-surface-sunken"
                        onClick={() => {
                          close();
                          startTransition(() => router.push(screen.href));
                        }}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-bold text-ds-text-primary">
                            {screen.label}
                          </span>
                          <span className="block truncate text-[11px] text-ds-text-muted">
                            {screen.description}
                          </span>
                        </span>
                        <CornerDownLeft
                          className="h-3 w-3 shrink-0 text-ds-text-muted opacity-0 transition group-hover:opacity-100"
                          aria-hidden
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {loading ? (
              <div className="flex items-center gap-2 px-3 py-4 text-xs font-semibold text-ds-text-muted">
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> Searching records…
              </div>
            ) : error ? (
              <p className="px-3 py-4 text-xs font-semibold text-ds-danger">{error}</p>
            ) : total === 0 ? (
              <p className="px-3 py-4 text-xs font-semibold text-ds-text-muted">
                No matches for “{query.trim()}”.
              </p>
            ) : (
              groups.map((group) => (
                <div key={group.type}>
                  <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-ds-text-muted">
                    {group.label}
                  </p>
                  <ul className="space-y-0.5">
                    {group.results.map((item) => (
                      <li key={`${group.type}-${item.id}`}>
                        <Link
                          href={item.href}
                          className="block rounded-xl px-3 py-2 hover:bg-ds-surface-sunken"
                          onClick={() => {
                            close();
                            startTransition(() => router.push(item.href));
                          }}
                        >
                          <p className="truncate text-xs font-bold text-ds-text-primary">{item.title}</p>
                          <p className="truncate text-[11px] text-ds-text-muted">{item.subtitle}</p>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
