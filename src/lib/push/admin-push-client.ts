"use client";

/**
 * Registers this browser for server Web Push so admin alerts arrive even when
 * the panel is closed. Safe to call repeatedly; it re-sends the existing subscription.
 */

function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padded = `${value}${"=".repeat((4 - (value.length % 4)) % 4)}`.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY)
  );
}

export type PushSetupResult = { ok: boolean; reason?: string; test?: string };

/** admin: office alerts (all admins/staff). customer: updates on the signed-in user's own applications. */
export type PushAudience = "admin" | "customer";

const SUBSCRIBE_ENDPOINT: Record<PushAudience, string> = {
  admin: "/api/admin/push-subscriptions",
  customer: "/api/customer/push-subscriptions",
};

export async function ensureAdminPushSubscription(options: { sendTest?: boolean } = {}): Promise<boolean> {
  return (await setupAdminPush(options)).ok;
}

/** Same as ensureAdminPushSubscription, but says why it failed (for the test button). */
export async function setupAdminPush(options: { sendTest?: boolean } = {}): Promise<PushSetupResult> {
  return setupPush("admin", options);
}

export async function setupPush(audience: PushAudience, options: { sendTest?: boolean } = {}): Promise<PushSetupResult> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    return { ok: false, reason: "unsupported" };
  }
  if (!process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) return { ok: false, reason: "not_configured" };
  if (Notification.permission !== "granted") return { ok: false, reason: `permission_${Notification.permission}` };

  try {
    const registration =
      (await navigator.serviceWorker.getRegistration("/")) ??
      (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
    await navigator.serviceWorker.ready;

    const subscription =
      (await registration.pushManager.getSubscription()) ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY as string),
      }));

    const response = await fetch(`${SUBSCRIBE_ENDPOINT[audience]}${options.sendTest ? "?test=1" : ""}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(subscription.toJSON()),
    });
    const data = (await response.json().catch(() => ({}))) as { test?: string; message?: string };
    if (!response.ok) return { ok: false, reason: data.message || `http_${response.status}` };
    return { ok: true, test: data.test };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : "subscribe_failed" };
  }
}

const ASKED_KEY = "dc_push_permission_asked";

/**
 * Turn notifications on without a separate button: if permission is already
 * granted, register right away; if the browser has not asked yet, ask on the
 * person's first tap/click (browsers only allow the prompt from a user gesture).
 * Returns a cleanup function.
 */
export function autoEnrollPush(audience: PushAudience, onGranted?: () => void): () => void {
  if (!isWebPushSupported() || !("Notification" in window)) return () => undefined;

  if (Notification.permission === "granted") {
    void setupPush(audience);
    return () => undefined;
  }
  if (Notification.permission !== "default") return () => undefined;

  try {
    // Ask once per device; if they dismiss it, do not keep prompting on every tap.
    if (window.localStorage.getItem(ASKED_KEY) === "1") return () => undefined;
  } catch {
    /* storage blocked: still ask once in this tab */
  }

  const handler = () => {
    window.removeEventListener("click", handler, true);
    try {
      window.localStorage.setItem(ASKED_KEY, "1");
    } catch {
      /* ignore */
    }
    void Notification.requestPermission()
      .then(async (permission) => {
        if (permission !== "granted") return;
        const result = await setupPush(audience, { sendTest: true });
        onGranted?.();
        return result;
      })
      .catch(() => undefined);
  };

  window.addEventListener("click", handler, true);
  return () => window.removeEventListener("click", handler, true);
}
