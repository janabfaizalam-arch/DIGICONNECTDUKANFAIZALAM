"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";

/**
 * Keeps the visitor panel live without a reload: every minute the server
 * component is re-read in place, and only while the tab is actually visible.
 */
export function AnalyticsAutoRefresh({ generatedAt }: { generatedAt: string }) {
  const router = useRouter();
  const [spinning, setSpinning] = useState(false);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = window.setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [router]);

  useEffect(() => setSpinning(false), [generatedAt]);

  const time = new Date(generatedAt).toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });

  return (
    <button
      type="button"
      onClick={() => {
        setSpinning(true);
        router.refresh();
      }}
      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-[12px] font-bold text-slate-600 shadow-xs transition hover:border-slate-300 hover:text-slate-900"
      title="Refreshes by itself every minute"
    >
      <RefreshCw className={`h-3.5 w-3.5 ${spinning ? "animate-spin" : ""}`} aria-hidden="true" />
      Updated {time}
    </button>
  );
}
