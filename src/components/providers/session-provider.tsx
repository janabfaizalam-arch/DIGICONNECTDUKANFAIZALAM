"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";

import { loadBrowserClient } from "@/lib/supabase/browser-lazy";
import { AUTH_LOGOUT_EVENT } from "@/lib/auth/logout-destinations";

/**
 * Who is signed in, resolved once for the whole app.
 *
 * The site header and the bottom navigation are both mounted by the root
 * layout, and each of them used to answer this question on its own: a
 * `getUser()` call against the auth server, then — because the role is not in
 * the JWT — a `profiles` read and possibly a `users` read to find it. Two
 * components, the same four network round trips, on every page of the site,
 * with the chrome sitting in its signed-out state until they came back.
 *
 * They share this now, so it happens once.
 *
 * The role is also cached in `sessionStorage`, keyed by user id. A role does
 * not change between two page views, and re-reading it on every navigation
 * was the part a customer actually felt: the header and the tab bar would
 * flip from their guest shape to their signed-in shape a moment after the
 * page appeared. On a fresh tab the cache is cold and it is looked up once.
 */

export type AppRole = "admin" | "agent" | "customer" | "agency_partner";

const ROLE_VALUES = ["admin", "agent", "customer", "agency_partner"];
const ADMIN_ALIASES = new Set(["super_admin", "staff", "team", "employee", "processor"]);
const PARTNER_ALIASES = new Set(["agent", "agency_partner"]);

function isAppRole(role: string): role is AppRole {
  return ROLE_VALUES.includes(role);
}

function normalise(value: unknown): AppRole | null {
  const role = String(value ?? "").toLowerCase();
  if (ADMIN_ALIASES.has(role)) return "admin";
  if (PARTNER_ALIASES.has(role)) return "agency_partner";
  return isAppRole(role) ? role : null;
}

const CACHE_PREFIX = "dc:role:";

function readCachedRole(userId: string): AppRole | null {
  try {
    return normalise(window.sessionStorage.getItem(CACHE_PREFIX + userId));
  } catch {
    // Private browsing, or storage disabled. Falling through to a lookup is
    // the correct behaviour, not an error.
    return null;
  }
}

function cacheRole(userId: string, role: AppRole) {
  try {
    window.sessionStorage.setItem(CACHE_PREFIX + userId, role);
  } catch {
    // Not being able to cache is not worth telling anyone about.
  }
}

async function resolveRole(user: User): Promise<AppRole> {
  const cached = readCachedRole(user.id);
  if (cached) return cached;

  const fromMetadata = normalise(user.user_metadata.role);
  if (fromMetadata) {
    cacheRole(user.id, fromMetadata);
    return fromMetadata;
  }

  const email = (user.email ?? "").toLowerCase();
  const adminEmails = (process.env.NEXT_PUBLIC_ADMIN_EMAILS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  if (email && adminEmails.includes(email)) {
    cacheRole(user.id, "admin");
    return "admin";
  }

  const supabase = await loadBrowserClient();
  if (!supabase) return "customer";

  try {
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
    const fromProfile = normalise(profile?.role);
    if (fromProfile) {
      cacheRole(user.id, fromProfile);
      return fromProfile;
    }

    const { data: portalUser } = await supabase.from("users").select("role").eq("id", user.id).maybeSingle();
    const fromUsers = normalise(portalUser?.role) ?? "customer";
    cacheRole(user.id, fromUsers);
    return fromUsers;
  } catch {
    return "customer";
  }
}

export interface AppSession {
  user: User | null;
  role: AppRole | null;
  /** False until the first answer arrives, so chrome can avoid flashing. */
  ready: boolean;
}

const SessionContext = createContext<AppSession>({ user: null, role: null, ready: false });

export function useAppSession() {
  return useContext(SessionContext);
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppSession>({ user: null, role: null, ready: false });

  useEffect(() => {
    if (typeof window === "undefined") return;

    let mounted = true;
    let unsubscribe: (() => void) | null = null;

    const signOut = () => {
      if (mounted) setState({ user: null, role: null, ready: true });
    };

    const adopt = async (next: User | null) => {
      if (!mounted) return;
      if (!next) {
        signOut();
        return;
      }
      // The user lands first so the chrome can switch out of its guest shape
      // straight away; the role follows, usually from cache and instantly.
      setState({ user: next, role: readCachedRole(next.id), ready: true });
      const role = await resolveRole(next);
      if (mounted) setState({ user: next, role, ready: true });
    };

    window.addEventListener(AUTH_LOGOUT_EVENT, signOut);

    // `loggedOut=1` means a sign-out just happened: treat the visitor as a
    // guest even if a stale session briefly reads back.
    const loggedOut = new URLSearchParams(window.location.search).get("loggedOut") === "1";
    if (loggedOut) signOut();

    /*
      Two steps, and the order matters.

      `getSession()` reads the session already in local storage: no network,
      an answer in the same tick. `getUser()` validates that session against
      the auth server, which is a round trip and can be slow — and while it
      was the only source, the chrome sat in its signed-out shape until it
      came back. On the bottom tab bar that is not a cosmetic delay: signed
      out, it shows an entirely different set of tabs, so a customer watched
      their bar say Services / Track / Sign in and then change under them.
      Worse, when the auth call was slow enough it never changed at all.

      So the local session paints first, and the server has the final word: if
      it comes back with no user, the session was stale and `adopt(null)`
      signs the chrome out.
    */
    // Supabase is loaded on demand (see browser-lazy.ts) so it stays out of
    // the JavaScript every page hydrates with.
    void loadBrowserClient().then((supabase) => {
      if (!mounted) return;
      if (!supabase) {
        setState({ user: null, role: null, ready: true });
        return;
      }

      void supabase.auth.getSession().then(({ data }) => {
        if (loggedOut || !data.session?.user) return;
        void adopt(data.session.user);
      });

      void supabase.auth.getUser().then(({ data }) => {
        if (loggedOut) {
          signOut();
          return;
        }
        void adopt(data.user ?? null);
      });

      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT" || !session?.user) {
          signOut();
          return;
        }
        if (new URLSearchParams(window.location.search).get("loggedOut") === "1") {
          signOut();
          return;
        }
        void adopt(session.user);
      });
      unsubscribe = () => subscription.unsubscribe();
    });

    return () => {
      mounted = false;
      unsubscribe?.();
      window.removeEventListener(AUTH_LOGOUT_EVENT, signOut);
    };
  }, []);

  const value = useMemo(() => state, [state]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
