"use client";

import Link from "next/link";
import { Bell, BellRing, CheckCheck, LoaderCircle, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ensureAdminPushSubscription, setupAdminPush } from "@/lib/push/admin-push-client";
import { createClient } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";
import {
  dispatchBrowserNotification,
  getBrowserNotificationPermission,
  isBrowserNotificationSupported,
  isNotificationSoundMuted,
  playNotificationChime,
  requestBrowserNotificationPermission,
  setNotificationSoundMuted,
} from "@/lib/whatsapp/inbox-notifications";

/** Fallback poll so alerts still arrive if realtime is not enabled for the table. */
const POLL_MS = 30_000;

type AdminNotification = {
  id: string;
  type: string;
  title: string;
  message: string;
  related_type: string | null;
  related_id: string | null;
  is_read: boolean;
  created_at: string;
};

function relatedHref(notification: AdminNotification) {
  if (!notification.related_type || !notification.related_id) return "/admin";

  if (notification.related_type === "application") return `/admin/applications/${notification.related_id}`;
  if (notification.related_type === "insurance_quotation") return "/admin/insurance-quotations";
  if (notification.related_type === "payment") return "/admin/applications";
  if (notification.related_type === "document") return `/admin/applications/${notification.related_id}`;

  return "/admin";
}

function timeAgo(value: string) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "—";

  const diff = Date.now() - date.getTime();
  const minutes = Math.max(1, Math.floor(diff / 60000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function AdminNotificationsBell() {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const [muted, setMuted] = useState(false);
  const [testStatus, setTestStatus] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  // IDs already seen in this tab. `null` until the first load, so old items do not ring.
  const seenIdsRef = useRef<Set<string> | null>(null);

  const unreadCount = useMemo(() => notifications.filter((notification) => !notification.is_read).length, [notifications]);

  const alertNew = useCallback((items: AdminNotification[]) => {
    if (!items.length) return;
    if (!isNotificationSoundMuted()) playNotificationChime();

    const latest = items[0];
    dispatchBrowserNotification({
      title: items.length > 1 ? `${items.length} new alerts — ${latest.title}` : latest.title,
      body: latest.message,
      tag: `admin-notif-${latest.id}`,
      url: relatedHref(latest),
    });
  }, []);

  const loadNotifications = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError("");

      try {
        const response = await fetch("/api/admin/notifications", { cache: "no-store" });
        const data = (await response.json()) as { notifications?: AdminNotification[]; message?: string };

        if (!response.ok) throw new Error(data.message || "Notifications could not be loaded.");
        const list = data.notifications ?? [];
        setNotifications(list);

        const seen = seenIdsRef.current;
        if (seen) {
          alertNew(list.filter((item) => !item.is_read && !seen.has(item.id)));
        }
        seenIdsRef.current = new Set([...(seen ?? []), ...list.map((item) => item.id)]);
      } catch {
        if (!silent) setNotifications([]);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [alertNew],
  );

  async function enableAlerts() {
    const result = await requestBrowserNotificationPermission();
    setPermission(result);
    // A click is a user gesture: unlock audio so later chimes can play.
    if (!isNotificationSoundMuted()) playNotificationChime();
    if (result === "granted") {
      // Server push (works with the panel closed) sends its own confirmation.
      if (await ensureAdminPushSubscription({ sendTest: true })) return;
      dispatchBrowserNotification({
        title: "Notifications chalu ho gaye ✅",
        body: "Nayi service application aur WhatsApp message aate hi yahan alert milega.",
        tag: "admin-notif-enabled",
        url: "/admin",
      });
    }
  }

  async function sendTestAlert() {
    setTestStatus("Test bhej rahe hain…");
    const result = await setupAdminPush({ sendTest: true });
    if (result.ok && result.test === "sent") {
      setTestStatus(
        "Server ne test bhej diya. 10 second mein notification na dikhe to computer/phone ki settings mein is browser ke notifications On karein.",
      );
    } else if (result.ok) {
      setTestStatus(`Push service ne mana kiya (${result.test ?? "unknown"}). Page refresh karke dobara try karein.`);
    } else {
      setTestStatus(`Setup nahi hua: ${result.reason ?? "unknown"}`);
    }
  }

  function toggleMuted() {
    const next = !muted;
    setMuted(next);
    setNotificationSoundMuted(next);
  }

  async function markAsRead(id?: string) {
    try {
      const response = await fetch("/api/admin/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(id ? { id } : { markAll: true }),
      });

      if (!response.ok) return;

      setNotifications((current) =>
        current.map((notification) =>
          !id || notification.id === id ? { ...notification, is_read: true } : notification,
        ),
      );
    } catch {
      return;
    }
  }

  useEffect(() => {
    setPermission(isBrowserNotificationSupported() ? getBrowserNotificationPermission() : "unsupported");
    setMuted(isNotificationSoundMuted());
    void loadNotifications();
    // Keep this device registered for closed-panel alerts once permission exists.
    if (isBrowserNotificationSupported() && getBrowserNotificationPermission() === "granted") {
      void ensureAdminPushSubscription();
    }
  }, [loadNotifications]);

  // Live updates: realtime on admin_notifications inserts, plus a poll as a safety net.
  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      ?.channel("admin-notifications-bell")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "admin_notifications" }, () => {
        void loadNotifications(true);
      })
      .subscribe();

    const timer = setInterval(() => void loadNotifications(true), POLL_MS);

    return () => {
      clearInterval(timer);
      if (supabase && channel) void supabase.removeChannel(channel);
    };
  }, [loadNotifications]);

  useEffect(() => {
    function handleClick(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }

    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label="Admin notifications"
        className="relative flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-sm transition hover:border-blue-200 hover:text-blue-700"
        onClick={() => {
          setOpen((value) => !value);
          if (!open) void loadNotifications();
        }}
      >
        {permission === "default" ? <BellRing className="h-4 w-4 text-ds-warning" /> : <Bell className="h-4 w-4" />}
        {unreadCount ? (
          <span className="absolute -right-1 -top-1 flex min-h-5 min-w-5 items-center justify-center rounded-full bg-orange-500 px-1 text-[10px] font-bold text-white">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="absolute right-0 top-12 z-50 w-[min(23rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
            <div>
              <p className="font-bold text-slate-950">Notifications</p>
              <p className="text-xs text-slate-500">{unreadCount ? `${unreadCount} unread` : "All caught up"}</p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label={muted ? "Unmute alert sound" : "Mute alert sound"}
                title={muted ? "Sound off" : "Sound on"}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-ds-text-muted hover:bg-ds-surface-sunken"
                onClick={toggleMuted}
              >
                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-bold text-ds-primary hover:bg-ds-primary-soft"
                onClick={() => markAsRead()}
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark read
              </button>
            </div>
          </div>

          {permission !== "granted" ? (
            <div className="border-b border-ds-warning-border bg-ds-warning-soft px-4 py-3">
              {permission === "default" ? (
                <>
                  <p className="text-xs font-semibold text-ds-text-primary">
                    Nayi application ya WhatsApp message aane par phone/computer par alert paane ke liye notifications chalu karein.
                  </p>
                  <button
                    type="button"
                    className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-ds-primary px-3 py-1.5 text-xs font-bold text-ds-on-primary hover:bg-ds-primary-hover"
                    onClick={enableAlerts}
                  >
                    <BellRing className="h-3.5 w-3.5" />
                    Notifications chalu karein
                  </button>
                </>
              ) : permission === "denied" ? (
                <p className="text-xs font-semibold text-ds-text-primary">
                  Browser ne notifications block kiye hain. Address bar ke 🔒 icon → Site settings → Notifications → Allow karein.
                </p>
              ) : (
                <p className="text-xs font-semibold text-ds-text-primary">
                  Is browser mein notifications support nahi hain — sirf sound alert milega.
                </p>
              )}
            </div>
          ) : (
            <div className="border-b border-ds-border px-4 py-2">
              <button
                type="button"
                className="text-xs font-bold text-ds-primary hover:underline"
                onClick={sendTestAlert}
              >
                Test notification bhejein
              </button>
              {testStatus ? <p className="mt-1 text-xs text-ds-text-muted">{testStatus}</p> : null}
            </div>
          )}

          <div className="max-h-[24rem] overflow-y-auto p-2">
            {loading ? (
              <div className="flex items-center justify-center gap-2 px-4 py-8 text-sm text-slate-500">
                <LoaderCircle className="h-4 w-4 animate-spin" />
                Loading notifications
              </div>
            ) : error ? null : notifications.length ? (
              notifications.slice(0, 10).map((notification) => (
                <Link
                  key={notification.id}
                  href={relatedHref(notification)}
                  onClick={() => {
                    markAsRead(notification.id);
                    setOpen(false);
                  }}
                  className={cn(
                    "block rounded-xl px-3 py-3 transition hover:bg-slate-50",
                    !notification.is_read && "bg-blue-50/70",
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-bold text-slate-950">{notification.title}</p>
                    <span className="shrink-0 text-[11px] font-semibold text-slate-400">{timeAgo(notification.created_at)}</span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-500">{notification.message}</p>
                </Link>
              ))
            ) : (
              <div className="px-4 py-8 text-center">
                <p className="font-bold text-slate-950">No notifications yet</p>
                <p className="mt-1 text-sm text-slate-500">New office activity will appear here.</p>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
