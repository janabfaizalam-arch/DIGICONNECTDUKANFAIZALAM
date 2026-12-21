"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

import { isPrivatePath, isStaffPath } from "@/lib/analytics/visit-paths";

/**
 * The few lines that tell the panel somebody is here.
 *
 * Deliberately tiny and deliberately silent: it sets no cookie and sends
 * nothing the page could not already see. A `sendBeacon` hands the browser the
 * payload and returns immediately, so a slow database can never hold up a page
 * a customer is standing at a counter reading.
 *
 * What it keeps in the browser, and why:
 *   • a session id in sessionStorage — one tab, one visit;
 *   • a random device id in localStorage — no name, no number, nothing from
 *     the person; it only lets "people this week" count somebody who came on
 *     Monday and Friday once, and tell a new visitor from a returning one.
 *     The server hashes it before storing it. Clearing site data resets it.
 *
 * State lives at module level and in storage, not in a ref: this component is
 * unmounted and mounted again when the consent banner is answered, and a ref
 * made every one of those a second "arrival" on the same page.
 */

const SESSION_KEY = "dc_visit_session";
const ENTERED_KEY = "dc_visit_entered";
const STAFF_KEY = "dc_visit_staff";
const DEVICE_KEY = "dc_vid";

let lastSent: { path: string; at: number } | null = null;

function randomId(prefix: string): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${prefix}${Date.now()}${Math.random().toString(16).slice(2)}`;
}

function fromStorage(getStorage: () => Storage, key: string, make: () => string): string {
  try {
    const storage = getStorage();
    const existing = storage.getItem(key);
    if (existing) return existing;
    const fresh = make();
    storage.setItem(key, fresh);
    return fresh;
  } catch {
    // Storage blocked (some private windows): still counted, just as new.
    return make();
  }
}

function flag(key: string, set?: boolean): boolean {
  try {
    if (set) window.sessionStorage.setItem(key, "1");
    return window.sessionStorage.getItem(key) === "1";
  } catch {
    return Boolean(set);
  }
}

function send(data: Record<string, unknown>) {
  const payload = JSON.stringify(data);
  try {
    const blob = new Blob([payload], { type: "application/json" });
    if (navigator.sendBeacon?.("/api/track", blob)) return;
  } catch {
    // Falls through to fetch below.
  }

  void fetch("/api/track", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: payload,
    keepalive: true,
  }).catch(() => {
    // Counting a visit is never worth an error in a visitor's console.
  });
}

export function VisitTracker() {
  const pathname = usePathname();

  useEffect(() => {
    if (!pathname) return;

    // A tab that has been in a panel is ours: staff checking the homepage
    // between orders are not visitors.
    if (isStaffPath(pathname)) flag(STAFF_KEY, true);
    if (flag(STAFF_KEY) || isPrivatePath(pathname)) return;

    // The same page twice inside a couple of seconds is one look, not two.
    const now = Date.now();
    if (lastSent && lastSent.path === pathname && now - lastSent.at < 3_000) return;
    lastSent = { path: pathname, at: now };

    // The first page of the tab is the arrival — once, even across reloads.
    const isEntry = !flag(ENTERED_KEY);
    flag(ENTERED_KEY, true);

    const params = new URLSearchParams(window.location.search);
    const clickId = ["fbclid", "gclid", "gbraid", "wbraid"].find((key) => params.has(key));
    const referrer = isEntry ? document.referrer || "" : "";
    const sessionId = fromStorage(() => window.sessionStorage, SESSION_KEY, () => randomId("s"));
    const visitorId = fromStorage(() => window.localStorage, DEVICE_KEY, () => randomId("v"));

    // Next sets the new page's title just after the path changes; reading it
    // straight away recorded the previous page's title against this one.
    // Not cancelled on unmount: answering the consent banner remounts this
    // component, and that must not swallow the page view it just counted.
    window.setTimeout(() => {
      send({
        path: pathname,
        title: document.title,
        // On the first page this is where they came from; afterwards it is
        // our own last page, and the server drops it.
        referrer,
        sessionId,
        visitorId,
        utmSource: params.get("utm_source") ?? undefined,
        campaign: params.get("utm_campaign") ?? undefined,
        clickId,
        isEntry,
      });
    }, 400);
  }, [pathname]);

  return null;
}
