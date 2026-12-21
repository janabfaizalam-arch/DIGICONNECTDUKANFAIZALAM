"use client";

import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The same tab-wide browser client as `createClient()` in ./browser, loaded on
 * demand.
 *
 * The root layout's chrome — the session provider, the site header and its
 * logout button — needs Supabase only after the page is on screen. Importing
 * ./browser statically put @supabase/ssr and supabase-js into the JavaScript
 * every public page has to download and hydrate before it becomes usable.
 * Going through this dynamic import keeps them in their own chunk, fetched
 * once hydration is done.
 *
 * Code outside the root layout can keep importing ./browser directly; both
 * paths return the same singleton.
 */
let pending: Promise<SupabaseClient | null> | null = null;

export function loadBrowserClient(): Promise<SupabaseClient | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  pending ??= import("./browser").then((mod) => mod.createClient()).catch(() => {
    pending = null;
    return null;
  });
  return pending;
}
