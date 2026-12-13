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

export async function ensureAdminPushSubscription(options: { sendTest?: boolean } = {}): Promise<boolean> {
  return (await setupAdminPush(options)).ok;
}

/** Same as ensureAdminPushSubscription, but says why it failed (for the test button). */
export async function setupAdminPush(options: { sendTest?: boolean } = {}): Promise<PushSetupResult> {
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

    const response = await fetch(`/api/admin/push-subscriptions${options.sendTest ? "?test=1" : ""}`, {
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
